/**
 * Captures a source-level ClinicalTrials.gov snapshot for market-intelligence
 * reporting. This function never derives buyer demand from trial activity.
 *
 * Collection is resumable and uncapped. Progress lives in
 * cgt_market_snapshot_cursors (one row per week and registry query), so no
 * single request has to page through the whole registry.
 *
 * POST { mode: "start", snapshot_week?: "YYYY-Www", restart?: boolean }
 *   Creates the week's run and cursors, then returns. The every-minute
 *   cgt-trial-snapshot-tick cron wakes workers until every query is done.
 * POST { mode: "step" }   (sent by the cron)
 *   Leases one query, fetches pages for up to STEP_BUDGET_MS, saves rows and
 *   the page token after every page, then releases the query.
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { classifyStudy } from "./classify.ts";

// Registry intervention searches, grouped by the nine PFM modality records.
// Broad terms ("cell therapy", "monoclonal antibody") give recall; named
// agents and mechanisms catch trials that never use the generic phrase.
// Precision comes from classifyStudy(), not from the search terms.
const QUERIES = [
  // Cell therapy (CAR-T, TCR-T, CAR-NK)
  "cell therapy", "CAR T-cell", "CAR-NK", "T-cell receptor therapy", "NK cell therapy",
  "tumor infiltrating lymphocyte", "induced pluripotent stem cell", "regenerative medicine",
  // AAV and viral vector gene therapy, gene editing, oncolytic viruses, tumor vaccines
  "gene therapy", "genetic therapy", "adeno-associated virus", "lentiviral", "CRISPR",
  "oncolytic virus", "cancer vaccine",
  // Radiopharmaceuticals
  "radiopharmaceutical", "radioligand therapy", "lutetium", "actinium",
  // Checkpoint inhibitors and IO
  "checkpoint inhibitor", "pembrolizumab", "nivolumab", "atezolizumab", "durvalumab",
  "ipilimumab", "cemiplimab",
  // Antibody-drug conjugates
  "antibody drug conjugate", "vedotin", "deruxtecan", "govitecan",
  // Monoclonal antibodies and large-molecule biologics
  "bispecific antibody", "monoclonal antibody",
  // Small molecule targeted therapy
  "small molecule targeted therapy", "kinase inhibitor", "PARP inhibitor", "KRAS",
  // Biosimilars
  "biosimilar",
  // Peptides and oligonucleotides
  "antisense oligonucleotide", "small interfering RNA", "mRNA", "therapeutic peptide",
];
const ACTIVE_STATUSES = "RECRUITING,ACTIVE_NOT_RECRUITING,ENROLLING_BY_INVITATION,NOT_YET_RECRUITING,COMPLETED";
const FIELDS = [
  "protocolSection.identificationModule.nctId", "protocolSection.identificationModule.briefTitle",
  "protocolSection.statusModule", "protocolSection.sponsorCollaboratorsModule.leadSponsor",
  "protocolSection.designModule.phases", "protocolSection.conditionsModule",
  "protocolSection.armsInterventionsModule.interventions",
  "derivedSection.conditionBrowseModule.meshes", "derivedSection.conditionBrowseModule.ancestors",
  "derivedSection.interventionBrowseModule.meshes", "derivedSection.interventionBrowseModule.ancestors",
].join(",");
const PAGE_SIZE = 500;
const STEP_BUDGET_MS = 45_000;   // well inside the edge worker wall-clock limit
// Parsing and classifying a page is CPU-heavy; edge workers are killed (HTTP
// 546) past their CPU limit, so each request handles at most this many pages.
const MAX_PAGES_PER_REQUEST = 2;
const LEASE_SECONDS = 120;       // tick treats a lease older than this as a dead worker
const MAX_FAILURES = 3;

type Study = Record<string, any>;
type Cursor = { id: string; snapshot_week: string; query: string; page_token: string | null; pages_done: number; studies_seen: number; registry_total: number | null; consecutive_failures: number };

class StaleTokenError extends Error {}

Deno.serve(async (request) => {
  if (request.method !== "POST") return response({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return response({ error: "Supabase server configuration missing" }, 500);
  const supabase = createClient(url, key);
  const body = await request.json().catch(() => ({}));

  if (body.mode === "step") {
    // Keep claiming queries until the time budget is spent; most queries finish
    // in one or two pages, so one worker can complete several per wake-up.
    const started = Date.now();
    const results = [];
    let pagesLeft = MAX_PAGES_PER_REQUEST;
    while (pagesLeft > 0 && Date.now() - started < STEP_BUDGET_MS) {
      const result = await step(supabase, STEP_BUDGET_MS - (Date.now() - started), pagesLeft);
      results.push(result);
      pagesLeft -= ("pages" in result ? result.pages : 0) || 1;
      if ("idle" in result || "error" in result || result.status === "continuing") break;
    }
    return response({ results });
  }

  // Default and "start": create the week's cursors and return immediately.
  const snapshotWeek = typeof body.snapshot_week === "string" && /^\d{4}-W\d{2}$/.test(body.snapshot_week)
    ? body.snapshot_week : isoWeek(new Date());
  // The anon key ships in the public site, so anon callers may only start the
  // current or previous reporting week. Restarting a week deletes its rows and
  // requires the service-role key.
  const isServiceRole = hasServiceRole(request.headers.get("Authorization"), key);
  const allowedWeeks = [isoWeek(new Date()), isoWeek(new Date(Date.now() - 7 * 86_400_000))];
  if (!isServiceRole && (body.restart === true || !allowedWeeks.includes(snapshotWeek))) {
    return response({ error: "Restarting a week or starting a week other than the current or previous one requires the service-role key" }, 403);
  }
  const { data, error } = await supabase.rpc("start_trial_snapshot", {
    p_week: snapshotWeek, p_queries: QUERIES, p_restart: body.restart === true,
  });
  if (error) return response({ error: error.message }, 500);
  return response({ snapshot_week: snapshotWeek, status: data, queries: QUERIES.length });
});

async function step(supabase: SupabaseClient, budgetMs = STEP_BUDGET_MS, maxPages = MAX_PAGES_PER_REQUEST) {
  const { data, error } = await supabase.rpc("claim_snapshot_cursor", { p_lease_seconds: LEASE_SECONDS });
  if (error) return { error: error.message };
  const cursor = (data as Cursor[] | null)?.[0];
  if (!cursor) return { idle: true };

  const started = Date.now();
  let pageToken = cursor.page_token;
  let pages = 0;
  let seen = cursor.studies_seen;
  try {
    do {
      const page = await fetchPage(cursor.query, pageToken, cursor.registry_total === null && !pageToken);
      const rows = page.studies.filter((study) => study.protocolSection?.identificationModule?.nctId)
        .map((study) => normalizeStudy(study, cursor.snapshot_week, cursor.query));
      for (let offset = 0; offset < rows.length; offset += 500) {
        const { error: upsertError } = await supabase.from("cgt_trial_market_snapshots")
          .upsert(rows.slice(offset, offset + 500), { onConflict: "snapshot_week,nct_id", ignoreDuplicates: true });
        if (upsertError) throw new Error(`Snapshot upsert failed: ${upsertError.message}`);
      }
      pageToken = page.nextPageToken;
      pages += 1;
      seen += rows.length;
      const done = !pageToken;
      const now = new Date().toISOString();
      const { error: saveError } = await supabase.from("cgt_market_snapshot_cursors").update({
        page_token: pageToken, pages_done: cursor.pages_done + pages, studies_seen: seen,
        ...(page.totalCount !== null ? { registry_total: page.totalCount } : {}),
        consecutive_failures: 0, last_error: null, updated_at: now,
        lease_until: done ? null : new Date(Date.now() + LEASE_SECONDS * 1000).toISOString(),
        ...(done ? { status: "done", completed_at: now } : {}),
      }).eq("id", cursor.id);
      if (saveError) throw new Error(`Cursor save failed: ${saveError.message}`);
      await supabase.from("cgt_market_snapshot_runs").update({ last_progress_at: now }).eq("snapshot_week", cursor.snapshot_week);
      if (done) return { query: cursor.query, pages, status: "done" };
    } while (pages < maxPages && Date.now() - started < budgetMs);

    // Out of time budget: hand the query back for the next worker.
    await supabase.from("cgt_market_snapshot_cursors").update({ status: "pending", lease_until: null, updated_at: new Date().toISOString() }).eq("id", cursor.id);
    return { query: cursor.query, pages, status: "continuing" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failures = cursor.consecutive_failures + 1;
    await supabase.from("cgt_market_snapshot_cursors").update({
      status: failures >= MAX_FAILURES ? "failed" : "pending",
      consecutive_failures: failures,
      last_error: message,
      lease_until: null,
      updated_at: new Date().toISOString(),
      // An expired page token cannot be resumed; restart this query from page 1.
      // Rows already saved are kept (upserts ignore duplicates).
      ...(error instanceof StaleTokenError ? { page_token: null, pages_done: 0, studies_seen: 0 } : {}),
    }).eq("id", cursor.id);
    return { query: cursor.query, pages, status: failures >= MAX_FAILURES ? "failed" : "retrying", error: message };
  }
}

async function fetchPage(query: string, pageToken: string | null, countTotal: boolean) {
  const endpoint = new URL("https://clinicaltrials.gov/api/v2/studies");
  endpoint.searchParams.set("query.intr", query);
  endpoint.searchParams.set("query.locn", "United States");
  endpoint.searchParams.set("filter.overallStatus", ACTIVE_STATUSES);
  endpoint.searchParams.set("pageSize", String(PAGE_SIZE));
  endpoint.searchParams.set("fields", FIELDS);
  if (countTotal) endpoint.searchParams.set("countTotal", "true");
  if (pageToken) endpoint.searchParams.set("pageToken", pageToken);

  let lastError = "";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const result = await fetch(endpoint, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
      if (result.status === 400 && pageToken) throw new StaleTokenError(`ClinicalTrials.gov rejected the saved page token for "${query}"`);
      if (result.status === 429 || result.status >= 500) { lastError = `HTTP ${result.status}`; await sleep(1000 * attempt); continue; }
      if (!result.ok) throw new Error(`ClinicalTrials.gov "${query}": HTTP ${result.status}`);
      const body = await result.json();
      return {
        studies: (body.studies ?? []) as Study[],
        nextPageToken: (body.nextPageToken as string | undefined) ?? null,
        totalCount: typeof body.totalCount === "number" ? body.totalCount : null,
      };
    } catch (error) {
      if (error instanceof StaleTokenError) throw error;
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt < 3) await sleep(1000 * attempt);
    }
  }
  throw new Error(`ClinicalTrials.gov "${query}": ${lastError}`);
}

// The Supabase gateway verifies the JWT signature before this function runs
// (verify_jwt), so the role claim of a JWT bearer token can be trusted here.
function hasServiceRole(authorization: string | null, serviceKey: string): boolean {
  const token = authorization?.replace(/^Bearer\s+/i, "") ?? "";
  if (!token) return false;
  if (token === serviceKey) return true;
  const payload = token.split(".")[1];
  if (!payload) return false;
  try {
    const claims = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "=")));
    return claims.role === "service_role";
  } catch {
    return false;
  }
}

function sleep(ms: number) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function normalizeStudy(study: Study, snapshotWeek: string, sourceQuery: string) {
  const protocol = study.protocolSection ?? {};
  const id = protocol.identificationModule ?? {};
  const status = protocol.statusModule ?? {};
  const sponsor = protocol.sponsorCollaboratorsModule?.leadSponsor ?? {};
  const design = protocol.designModule ?? {};
  const interventions = (protocol.armsInterventionsModule?.interventions ?? []).map((item: any) => item.name).filter(Boolean);
  const conditions = (protocol.conditionsModule?.conditions ?? []).filter(Boolean);
  const title = id.briefTitle ?? "";
  return {
    snapshot_week: snapshotWeek, nct_id: id.nctId, sponsor_name: sponsor.name ?? "", asset_name: interventions[0] ?? "",
    ...classifyStudy(study), therapeutic_area: conditions[0] ?? "",
    phase: (design.phases ?? []).join(", "), overall_status: status.overallStatus ?? "",
    // ClinicalTrials.gov may publish only a month or year. Preserve the study,
    // but do not invent a day for date-typed fields.
    study_start_date: fullDateOrNull(status.startDateStruct?.date),
    primary_completion_date: fullDateOrNull(status.primaryCompletionDateStruct?.date),
    last_update_date: fullDateOrNull(status.lastUpdatePostDateStruct?.date), source_url: `https://clinicaltrials.gov/study/${id.nctId}`,
    study_title: title, conditions, interventions, source_query: sourceQuery,
  };
}

function fullDateOrNull(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function isoWeek(date: Date): string {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function response(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
}
