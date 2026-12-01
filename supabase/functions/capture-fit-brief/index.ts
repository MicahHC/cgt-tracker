/**
 * Weekly fit brief capture.
 *
 * Pulls every interventional study first posted on ClinicalTrials.gov in a
 * Monday-to-Sunday week, classifies it into the nine PFM modality records
 * (shared classifier with the registry snapshot), and screens each in-scope
 * study against the fit and caution signals in "Precision for Medicine: Target
 * Therapeutic Areas and Modalities" (Knowledge Lake, processed by V2).
 *
 * The screen is deterministic and every result carries the rule that matched,
 * so a reviewer can disagree with it. It is a first screen, not a
 * qualification.
 *
 * POST {}                                   the week that ended last Sunday (Eastern)
 * POST { week_start: "YYYY-MM-DD" }         that Monday's week
 * POST { week_start?: ..., weeks: n }       n weeks ending with that week (max 12)
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { classifyStudy, PFM_MODALITIES } from "../capture-trial-market-snapshot/classify.ts";

const FIELDS = [
  "protocolSection.identificationModule.nctId", "protocolSection.identificationModule.briefTitle",
  "protocolSection.statusModule.studyFirstPostDateStruct", "protocolSection.statusModule.overallStatus",
  "protocolSection.sponsorCollaboratorsModule.leadSponsor", "protocolSection.sponsorCollaboratorsModule.responsibleParty",
  "protocolSection.designModule.phases", "protocolSection.designModule.enrollmentInfo", "protocolSection.designModule.designInfo",
  "protocolSection.conditionsModule", "protocolSection.armsInterventionsModule.interventions",
  "protocolSection.contactsLocationsModule.locations.country",
  "derivedSection.conditionBrowseModule.meshes", "derivedSection.conditionBrowseModule.ancestors",
  "derivedSection.interventionBrowseModule.meshes", "derivedSection.interventionBrowseModule.ancestors",
].join(",");

// "APAC, Eastern Europe and LATAM-heavy trials" are a caution signal in several modality records.
const APAC = new Set(["China", "Hong Kong", "Taiwan", "Japan", "Korea, Republic of", "South Korea", "India", "Singapore", "Malaysia", "Thailand", "Vietnam", "Philippines", "Indonesia", "Pakistan", "Bangladesh", "Australia", "New Zealand"]);
const EASTERN_EUROPE = new Set(["Russian Federation", "Russia", "Ukraine", "Belarus", "Poland", "Romania", "Bulgaria", "Hungary", "Serbia", "Georgia", "Moldova, Republic of", "Czechia", "Czech Republic", "Slovakia", "Croatia", "Bosnia and Herzegovina", "North Macedonia", "Lithuania", "Latvia", "Estonia", "Armenia", "Kazakhstan", "Turkey", "Türkiye"]);
const LATAM = new Set(["Brazil", "Mexico", "Argentina", "Chile", "Colombia", "Peru", "Guatemala", "Panama", "Puerto Rico", "Costa Rica", "Ecuador", "Uruguay", "Dominican Republic", "Venezuela"]);
function regionOf(country: string) {
  if (APAC.has(country)) return "APAC";
  if (EASTERN_EUROPE.has(country)) return "Eastern Europe";
  if (LATAM.has(country)) return "LATAM";
  return null;
}

// A named patient-selection marker in the title or conditions.
const MARKER = /positive|negative|mutat|mutant|express|amplif|fusion|rearrang|deficien|\bpd-?l1\b|\bher2\b|\bkras\b|\begfr\b|\bbraf\b|\balk\b|\bros1\b|\bmet\b|\bret\b|\bntrk\b|\bfgfr|\bidh|\bbrca|\bhrd\b|\bmsi\b|dmmr|\bpsma\b|\bsstr|\bcldn|\btrop-?2\b|\bnectin|\bb7-h|\bcd\d{1,3}\b|\bbcma\b|\bgpc3\b|\bfolr|\bdll3\b|\bcea\b/i;
const CODE_ONLY = /^intervention types?:/;

type Screen = { disposition: "lead" | "caution" | "aside"; reason: string | null; grade: string | null; rule: string | null; checks: string[] };

function screen(study: any, c: ReturnType<typeof classifyStudy>, countries: string[], enrollment: number | null): Screen {
  const p = study.protocolSection ?? {};
  const title = String(p.identificationModule?.briefTitle ?? "");
  const conditions: string[] = p.conditionsModule?.conditions ?? [];
  const text = `${title} | ${conditions.join(" | ")}`;
  const purpose = String(p.designModule?.designInfo?.primaryPurpose ?? "");
  const phases: string[] = p.designModule?.phases ?? [];
  const party = String(p.sponsorCollaboratorsModule?.responsibleParty?.type ?? "");
  const types = c.intervention_types;

  // --- Set aside ----------------------------------------------------------
  if (purpose === "DIAGNOSTIC" || purpose === "SCREENING" || (types.length && types.every((t) => t === "DIAGNOSTIC_TEST"))) return aside("diag");
  if (["SUPPORTIVE_CARE", "HEALTH_SERVICES_RESEARCH"].includes(purpose) || !phases.length || phases.every((x) => x === "NA")) return aside("nondrug");
  if (c.sponsor_class !== "INDUSTRY") return aside(c.sponsor_class === "INDIV" || party === "SPONSOR_INVESTIGATOR" ? "inv" : "acad");

  // --- Held for caution (industry, modality fits) -------------------------
  const cautions: string[] = [];
  const flagged = countries.map(regionOf).filter(Boolean) as string[];
  if (countries.length && flagged.length / countries.length >= 0.5) {
    const regions = [...new Set(flagged)].join(", ");
    cautions.push(`${flagged.length} of ${countries.length} listed sites are in ${regions}, which several records flag as a caution.`);
  }
  if (c.pfm_flags.some((f) => f.startsWith("Heme malignancy"))) cautions.push(`Hematologic malignancy, a named poor fit for ${c.modality === "Radiopharmaceutical" ? "radiopharmaceuticals" : "ADCs"}.`);
  if (c.modality === "Small molecule targeted therapy" && /topical|cream|ointment|\bgel\b|lotion/i.test(title)) cautions.push("Topical formulation, a named poor fit for small molecules.");
  if (c.modality === "Small molecule targeted therapy" && /healthy/i.test(text) && /pharmacokinetic|bioequivalen|food effect|drug-drug|\bddi\b/i.test(title)) cautions.push("PK-only study in healthy volunteers, a named poor fit for small molecules.");
  if (cautions.length) return { disposition: "caution", reason: cautions.join(" "), grade: null, rule: null, checks: [] };

  // --- Lead: grade and the fit signal that matched ------------------------
  const onc = c.therapeutic_area_groups.includes("Oncology"), solid = c.oncology_type === "Solid tumor", heme = c.oncology_type === "Hematologic";
  const auto = c.therapeutic_area_groups.includes("Autoimmune, inflammation & respiratory");
  let grade = "On profile", rule = "";
  switch (c.modality) {
    case "Cell therapy":
      rule = "Cell therapy record: 137 projects across oncology, autoimmune disease and hematologic malignancies, with a validated 17-color CAR-T flow panel and ddPCR for vector copy number and persistence.";
      if (!onc && !auto) grade = "Partial fit";
      break;
    case "AAV & viral vector gene therapy":
      grade = "Perfect fit";
      rule = "Gene therapy record: AAV and viral vector programs are a perfect fit across bioanalytical, CDx, molecular and regulatory services. Named areas: rare genetic disorders, oncology, neurology, muscle disease.";
      if (/vaccin/i.test(c.modality_detail ?? "")) { grade = "Good fit"; rule = "Gene therapy record: CRISPR drugs, other viral vectors and tumor vaccines are a good fit."; }
      break;
    case "Radiopharmaceutical":
      grade = solid ? "Perfect fit" : "Partial fit";
      rule = "Radiopharmaceutical record: oncology, all phases. Best fit is solid tumors with tissue-based IHC target expression.";
      break;
    case "Checkpoint inhibitor / IO":
      rule = "IO record: biomarker-driven program design including basket and adaptive designs, CLIA-validated PD-L1 IHC and peripheral immune monitoring.";
      break;
    case "Antibody-drug conjugate":
      grade = solid ? "Perfect fit" : "On profile";
      rule = "ADC record: ADC and bispecific programs are a perfect fit, as are solid tumor Phase I/III studies and PD markers at multiple timepoints.";
      break;
    case "mAb & large-molecule biologic":
      grade = /vaccin|protein/i.test(c.modality_detail ?? "") ? "Fair fit" : "Perfect fit for bioanalysis";
      rule = auto
        ? "Biologics record: antibody programs are a perfect fit for bioanalysis in any therapeutic area, and autoimmune trials are a good fit."
        : "Biologics record: therapeutic-area agnostic bispecific and mAb programs are a perfect fit for bioanalysis. Protein therapies broadly are a fair fit.";
      break;
    case "Small molecule targeted therapy":
      if (onc && solid) { grade = "Perfect fit"; rule = "Small molecule record: solid tumor small molecule oncology and biomarker-specific oncology are perfect fits."; }
      else if (onc) { grade = "Partial fit"; rule = "Small molecule record names oncology as a target area, but its perfect-fit language is about solid tumors. This is a hematologic indication."; }
      else if (auto) { rule = "Small molecule record: target areas are oncology and autoimmune disease."; }
      else if (c.therapeutic_area_groups.includes("Cardiovascular")) { grade = "Good fit"; rule = "Small molecule record: cardiovascular with a genetic component is a good fit."; }
      else if (c.therapeutic_area_groups.includes("Obesity & diabetes")) { grade = "Fair fit"; rule = "Small molecule record: obesity panels and diabetes are fair fits."; }
      else { grade = "Partial fit"; rule = "Small molecule record names oncology and autoimmune disease. This indication is outside both."; }
      break;
    case "Biosimilar":
      grade = /pharmacokinetic|immunogenicity|\bpk\b|comparab/i.test(title) ? "Perfect fit" : "On profile";
      rule = "Biosimilar record: perfect fit for protocols citing immunogenicity or PK/immunogenicity, and large-molecule comparability studies, across all phases.";
      break;
    case "Peptide & oligonucleotide":
      rule = "Peptide and oligonucleotide record: all phases and therapeutic areas. Anti-PEG immunogenicity is a technically demanding area; PEGylated products are a fair fit.";
      break;
  }

  const checks: string[] = [];
  if (!countries.length) checks.push("No sites listed yet, so the footprint is still open.");
  else if (countries.length >= 15) checks.push(`${countries.length} sites already listed. Vendor selection is likely done.`);
  if (onc && ["Radiopharmaceutical", "Antibody-drug conjugate", "Checkpoint inhibitor / IO", "Small molecule targeted therapy"].includes(c.modality) && !MARKER.test(text)) {
    checks.push("No selection marker in the title or conditions. Several records treat that as a poor-fit signal; it needs the protocol.");
  }
  if (CODE_ONLY.test(c.classification_basis)) checks.push("The registry entry does not name the compound class. Confirm the modality before using this rule.");
  if (enrollment !== null && enrollment >= 600) checks.push(`${enrollment.toLocaleString("en-US")} planned patients. Scale may sit above the mid-size programs the records describe.`);
  if (!checks.length) checks.push("Confirm whether a CRO or lab partner is already in place.");
  return { disposition: "lead", reason: null, grade, rule, checks: checks.slice(0, 3) };

  function aside(key: string): Screen { return { disposition: "aside", reason: key, grade: null, rule: null, checks: [] }; }
}

async function fetchWeek(from: string, to: string) {
  const studies: any[] = [];
  let token: string | null = null;
  do {
    const url = new URL("https://clinicaltrials.gov/api/v2/studies");
    url.searchParams.set("filter.advanced", `AREA[StudyFirstPostDate]RANGE[${from},${to}] AND AREA[StudyType]INTERVENTIONAL`);
    url.searchParams.set("pageSize", "1000");
    url.searchParams.set("fields", FIELDS);
    if (token) url.searchParams.set("pageToken", token);
    let body: any = null, last = "";
    for (let attempt = 1; attempt <= 3 && !body; attempt++) {
      const r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(30_000) }).catch((e) => { last = String(e); return null; });
      if (r?.ok) body = await r.json();
      else { last = r ? `HTTP ${r.status}` : last; await new Promise((res) => setTimeout(res, 1000 * attempt)); }
    }
    if (!body) throw new Error(`ClinicalTrials.gov ${from} to ${to}: ${last}`);
    studies.push(...(body.studies ?? []));
    token = body.nextPageToken ?? null;
  } while (token);
  return studies;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
function lastFullWeekStart(): string {
  // Today in Eastern time, then back to the Monday before last Sunday.
  const et = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day = et.getDay() || 7;                 // Mon=1 .. Sun=7
  const monday = new Date(Date.UTC(et.getFullYear(), et.getMonth(), et.getDate() - day + 1 - 7));
  return iso(monday);
}

async function captureWeek(supabase: any, weekStart: string) {
  const start = new Date(`${weekStart}T00:00:00Z`);
  const weekEnd = iso(new Date(start.getTime() + 6 * 86400000));
  const studies = await fetchWeek(weekStart, weekEnd);
  const rows: any[] = [];
  for (const s of studies) {
    const c = classifyStudy(s);
    if (!(PFM_MODALITIES as readonly string[]).includes(c.modality)) continue;
    const p = s.protocolSection ?? {};
    const countries: string[] = (p.contactsLocationsModule?.locations ?? []).map((l: any) => l.country).filter(Boolean);
    const enrollment = typeof p.designModule?.enrollmentInfo?.count === "number" ? p.designModule.enrollmentInfo.count : null;
    const sc = screen(s, c, countries, enrollment);
    const nct = p.identificationModule?.nctId;
    rows.push({
      week_start: weekStart, nct_id: nct, first_posted: p.statusModule?.studyFirstPostDateStruct?.date ?? null,
      study_title: p.identificationModule?.briefTitle ?? "", sponsor_name: p.sponsorCollaboratorsModule?.leadSponsor?.name ?? "",
      sponsor_class: c.sponsor_class, phase: (p.designModule?.phases ?? []).join(", "), enrollment,
      countries: [...new Set(countries)], site_count: countries.length,
      conditions: p.conditionsModule?.conditions ?? [], interventions: (p.armsInterventionsModule?.interventions ?? []).map((i: any) => i.name).filter(Boolean),
      modality: c.modality, modality_detail: c.modality_detail, therapeutic_area_group: c.therapeutic_area_group,
      oncology_type: c.oncology_type, rare_disease: c.rare_disease, classification_basis: c.classification_basis,
      source_url: `https://clinicaltrials.gov/study/${nct}`, ...sc,
    });
  }
  const { error: runErr } = await supabase.from("cgt_fit_brief_runs").upsert({
    week_start: weekStart, week_end: weekEnd, pulled_at: new Date().toISOString(),
    registrations_total: studies.length, in_scope: rows.length, status: "succeeded", error: null,
  });
  if (runErr) throw runErr;
  await supabase.from("cgt_fit_brief_trials").delete().eq("week_start", weekStart);
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("cgt_fit_brief_trials").insert(rows.slice(i, i + 500));
    if (error) throw error;
  }
  const count = (d: string) => rows.filter((r) => r.disposition === d).length;
  return { week_start: weekStart, week_end: weekEnd, registrations: studies.length, in_scope: rows.length, leads: count("lead"), caution: count("caution"), aside: count("aside") };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));
  const last = /^\d{4}-\d{2}-\d{2}$/.test(body.week_start ?? "") ? body.week_start : lastFullWeekStart();
  if (new Date(`${last}T00:00:00Z`).getUTCDay() !== 1) return json({ error: "week_start must be a Monday" }, 400);
  const weeks = Math.max(1, Math.min(12, Number(body.weeks) || 1));
  const results = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const ws = iso(new Date(new Date(`${last}T00:00:00Z`).getTime() - i * 7 * 86400000));
    try { results.push(await captureWeek(supabase, ws)); }
    catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await supabase.from("cgt_fit_brief_runs").upsert({ week_start: ws, week_end: iso(new Date(new Date(`${ws}T00:00:00Z`).getTime() + 6 * 86400000)), status: "failed", error: message });
      results.push({ week_start: ws, error: message });
    }
  }
  return json({ results });
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
}
