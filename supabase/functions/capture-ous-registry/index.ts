/**
 * Outside-U.S. registry pull: EU Clinical Trials Information System (CTIS).
 *
 * Reads trials by most recent authorisation decision, classifies each into a
 * PFM modality with the registry classifier (title + product + conditions),
 * and keeps the nine modalities. Non-U.S. ClinicalTrials.gov registrations are
 * captured by capture-fit-brief and tagged OUS there.
 *
 * POST {}            decisions in the last 7 days
 * POST { days: n }   decisions in the last n days (max 90)
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { classifyStudy, PFM_MODALITIES } from "../capture-trial-market-snapshot/classify.ts";

const CTIS = "https://euclinicaltrials.eu/ctis-public-api/search";
const toIso = (dmy: string) => { const [d, m, y] = (dmy || "").split("/"); return y && m && d ? `${y}-${m}-${d}` : null; };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));
  const days = Math.max(1, Math.min(90, Number(body.days) || 7));
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const rows: any[] = [];
  let read = 0, done = false;
  for (let page = 1; page <= 40 && !done; page++) {
    const r = await fetch(CTIS, {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({ pagination: { page, size: 100 }, sort: { property: "decisionDate", direction: "DESC" }, searchCriteria: {} }),
    });
    if (!r.ok) return json({ error: `CTIS HTTP ${r.status}`, read, saved: rows.length }, 502);
    const data = await r.json();
    for (const t of data.data ?? []) {
      read++;
      const decided = toIso(t.decisionDateOverall);
      if (!decided) continue;
      if (decided < since) { done = true; break; }
      const c = classifyStudy({
        protocolSection: {
          identificationModule: { briefTitle: `${t.ctTitle ?? ""} | ${t.shortTitle ?? ""}` },
          armsInterventionsModule: { interventions: String(t.product ?? "").split(/[,;]/).map((name: string) => ({ name: name.trim(), type: "DRUG" })).filter((i: any) => i.name) },
          conditionsModule: { conditions: [t.conditions ?? ""] },
          sponsorCollaboratorsModule: { leadSponsor: { class: /pharmaceutical company/i.test(t.sponsorType ?? "") ? "INDUSTRY" : "OTHER" } },
        },
      });
      if (!(PFM_MODALITIES as readonly string[]).includes(c.modality)) continue;
      rows.push({
        source: "EU CTIS", trial_id: t.ctNumber, registered_on: decided, title: t.ctTitle ?? "", sponsor_name: t.sponsor ?? "",
        sponsor_type: t.sponsorType ?? null, industry: /pharmaceutical company/i.test(t.sponsorType ?? ""), phase: t.trialPhase ?? null,
        product: t.product ?? null, conditions: t.conditions ?? null,
        countries: (t.trialCountries ?? []).map((x: string) => x.split(":")[0]).filter(Boolean),
        modality: c.modality, modality_detail: c.modality_detail, therapeutic_area_group: c.therapeutic_area_group, rare_disease: c.rare_disease,
        url: `https://euclinicaltrials.eu/search-for-clinical-trials/?lang=en&EUCT=${encodeURIComponent(t.ctNumber)}`, pulled_at: new Date().toISOString(),
      });
    }
    if (!data.pagination?.nextPage) done = true;
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("cgt_ous_registrations").upsert(rows.slice(i, i + 500), { onConflict: "source,trial_id" });
    if (error) return json({ error: error.message }, 500);
  }
  return json({ since, read, saved: rows.length, industry: rows.filter((r) => r.industry).length });
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
}
