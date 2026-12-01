/**
 * News and filings feed.
 *
 * Reads PR Newswire's biotechnology, pharmaceutical and clinical-trial feeds
 * and SEC EDGAR full-text search (8-K and 6-K exhibits, the last 3 days) for
 * IND clearances, first-patient-dosed announcements, trial initiations and
 * clinical trial application approvals. Each item is classified into a PFM
 * modality with the registry classifier and tagged U.S., outside the U.S. or
 * region not stated. Items outside the nine modalities are dropped.
 *
 * link_news_signals() then links an item to its ClinicalTrials.gov record
 * when the release quotes an NCT number, or when the sponsor posts exactly one
 * new registration in that modality within 120 days.
 *
 * POST {}            run once, EDGAR filings from the last 3 days (scheduled every 3 hours)
 * POST { days: n }   EDGAR look-back of n days (max 31), for backfill
 */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { classifyStudy, PFM_MODALITIES } from "../capture-trial-market-snapshot/classify.ts";

const UA = "PrecisionTrialTracker/1.0 (clinical trial research; automated)";
const FEEDS = [
  "https://www.prnewswire.com/rss/health-latest-news/biotechnology-list.rss",
  "https://www.prnewswire.com/rss/health-latest-news/pharmaceuticals-list.rss",
  "https://www.prnewswire.com/rss/health-latest-news/clinical-trials-medical-discoveries-list.rss",
];
const EDGAR_PHRASES = [
  '"IND clearance"', '"clearance of its IND"', '"cleared the IND"', '"Investigational New Drug application"',
  '"first patient dosed"', '"first participant dosed"', '"first patient has been dosed"', '"first patient was dosed"',
  '"initiated a Phase"', '"initiation of the Phase"', '"Clinical Trial Application"',
];

const EVENTS: [string, RegExp][] = [
  ["ind_clearance", /(FDA|Food and Drug Administration)[^.]{0,80}\b(clear|accept|allow)\w*[^.]{0,60}\b(IND|Investigational New Drug)|\b(IND|Investigational New Drug)( application)?[^.]{0,40}\b(clear|clearance|accept|allow)|clearance (of|for) (its|the|an|our) (IND|Investigational New Drug)/i],
  ["first_patient_dosed", /first (patient|participant|subject)s? (in [^.]{0,60})?(has been |have been |was |were |is )?(dosed|treated|randomi[sz]ed|infused)|\b(dosed|doses|dosing of|treated|infused) (the |its |our )?first (patient|participant|subject)/i],
  ["cta_approval", /\bCTA\b[^.]{0,40}(approv|authori[sz]|clear)|clinical trial application[^.]{0,60}(approv|authori[sz]|clear)/i],
  ["trial_initiated", /\b(initiat|launch|commenc|start|begin|began|begun)\w*\s+(of\s+)?(a |the |its |our )?(pivotal |registrational |global |randomi[sz]ed )?(phase\s*(1|2|3|i{1,3}|1\/2|2\/3|i\/ii|ii\/iii)\b|first-in-human)/i],
];
const US_SIGNAL = /\bIND\b|\bFDA\b|\bU\.S\.|United States/;
const OUS_SIGNAL = /\b(in|across) (Australia|China|mainland China|Europe|the (UK|United Kingdom)|Canada|Korea|South Korea|Japan|Taiwan|Spain|France|Germany|Italy|Israel|New Zealand|India|Hong Kong|Singapore)\b|\bNMPA\b|\bHREC\b|\bCTA\b|\bMHRA\b|\bEMA\b|\bTGA\b|\bPMDA\b|\bCDE\b/;
const US_SITE = /\b(in|across) the (U\.S\.|United States)\b|\bU\.S\. (sites?|patients|trial|study|clinical)/;

type Item = { source: string; source_id: string; url: string; published_at: string; title: string; company: string | null; text: string };

const strip = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "'").replace(/&#8220;|&#8221;|&ldquo;|&rdquo;|&quot;/g, '"')
  .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();

async function get(url: string, accept = "text/html") {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: accept }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`${new URL(url).host} HTTP ${r.status}`);
  return r.text();
}

function classify(item: Item) {
  const text = item.text.slice(0, 6000);
  const head = `${item.title} ${text.slice(0, 1500)}`;
  const event = EVENTS.find(([, re]) => re.test(head))?.[0];
  if (!event) return null;
  const c = classifyStudy({
    protocolSection: {
      identificationModule: { briefTitle: `${item.title} | ${text.slice(0, 2500)}` },
      conditionsModule: { conditions: [] },
      sponsorCollaboratorsModule: { leadSponsor: { class: "INDUSTRY" } },
    },
  });
  if (!(PFM_MODALITIES as readonly string[]).includes(c.modality)) return null;
  let region: "US" | "OUS" | "unknown", basis: string;
  if (event === "ind_clearance") { region = "US"; basis = "FDA IND clearance"; }
  else if (event === "cta_approval" && !US_SITE.test(text)) { region = "OUS"; basis = "Clinical trial application outside the U.S."; }
  else if (OUS_SIGNAL.test(head) && !US_SITE.test(head)) { region = "OUS"; basis = `Names ${head.match(OUS_SIGNAL)![0]}`; }
  else if (US_SIGNAL.test(head) || US_SITE.test(text)) { region = "US"; basis = `Names ${(head.match(US_SIGNAL) ?? text.match(US_SITE))![0]}`; }
  else { region = "unknown"; basis = "Release does not say where the trial runs"; }
  const ncts = [...new Set(text.match(/NCT\d{8}/g) ?? [])];
  const sentence = text.split(/(?<=\.)\s+/).find((s) => EVENTS.some(([, re]) => re.test(s))) ?? text.slice(0, 240);
  return { event_type: event, modality: c.modality, region, region_basis: basis, nct_ids: ncts, excerpt: sentence.slice(0, 240) };
}

async function prNewswire(errors: string[]): Promise<Item[]> {
  const items: Item[] = [];
  for (const feed of FEEDS) {
    try {
      const xml = await get(feed, "application/rss+xml");
      for (const raw of xml.match(/<item>[\s\S]*?<\/item>/g) ?? []) {
        const tag = (t: string) => (raw.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`))?.[1] ?? "").trim();
        const link = tag("link"), title = strip(tag("title")), desc = strip(tag("description"));
        if (!link || items.some((i) => i.source_id === link)) continue;
        const company = desc.match(/\/PRNewswire\/\s*--\s*([^,(]+?)(?:\s*\(|,|\s+today\b|\s+announced\b|\s+a\s)/)?.[1]?.trim() ?? null;
        items.push({ source: "PR Newswire", source_id: link, url: link, published_at: new Date(tag("pubDate")).toISOString(), title, company, text: desc });
      }
    } catch (e) { errors.push(`PR Newswire feed: ${e instanceof Error ? e.message : e}`); }
  }
  return items;
}

async function edgar(errors: string[], days: number): Promise<Item[]> {
  const end = new Date(), start = new Date(end.getTime() - days * 86400000);
  const d = (x: Date) => x.toISOString().slice(0, 10);
  const hits = new Map<string, any>();
  for (const q of EDGAR_PHRASES) {
    try {
      const body = JSON.parse(await get(`https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent(q)}&dateRange=custom&startdt=${d(start)}&enddt=${d(end)}&forms=8-K,6-K`, "application/json"));
      for (const h of body.hits?.hits ?? []) if (/ex-?99|ex99/i.test(h._id)) hits.set(h._id, h);
    } catch (e) { errors.push(`EDGAR ${q}: ${e instanceof Error ? e.message : e}`); }
    await new Promise((r) => setTimeout(r, 150));
  }
  const items: Item[] = [];
  for (const [id, h] of hits) {
    const [adsh, file] = id.split(":");
    const cik = String(Number(h._source.ciks?.[0] ?? 0));
    const url = `https://www.sec.gov/Archives/edgar/data/${cik}/${adsh.replace(/-/g, "")}/${file}`;
    try {
      const text = strip(await get(url)).replace(/^(\s*(EX-?99[.\d]*|Exhibit\s*99[.\d]*|\d+|\S+\.htm)\s*)+/i, "");
      if (/corporate presentation|investor presentation/i.test(text.slice(0, 160))) continue;
      const title = (text.match(/^(.{30,220}?)(?=\s+[A-Z][A-Za-z .,]+,\s+[A-Z][a-z]+\.?\s+\d{1,2},\s+\d{4}|\s+-\s)/)?.[1] ?? text.slice(0, 160)).trim();
      const company = String(h._source.display_names?.[0] ?? "").replace(/\s*\([^)]*\)\s*/g, " ").replace(/\\new|\/[A-Z]{2}\b/g, "").replace(/\s+/g, " ").replace(/,$/, "").trim() || null;
      items.push({ source: "SEC EDGAR", source_id: id, url, published_at: new Date(`${h._source.file_date}T12:00:00Z`).toISOString(), title, company, text });
    } catch (e) { errors.push(`EDGAR document ${id}: ${e instanceof Error ? e.message : e}`); }
    await new Promise((r) => setTimeout(r, 150));
  }
  return items;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));
  const days = Math.max(1, Math.min(31, Number(body.days) || 3));
  const errors: string[] = [];
  const candidates = [...await prNewswire(errors), ...await edgar(errors, days)];
  const { data: existing } = await supabase.from("cgt_news_signals").select("source_id").in("source_id", candidates.map((c) => c.source_id));
  const have = new Set((existing ?? []).map((e: any) => e.source_id));
  const rows: any[] = [];
  let screened = 0;
  for (const item of candidates) {
    if (have.has(item.source_id)) continue;
    // Wire items only carry a teaser; read the release when the headline looks like an event.
    if (item.source === "PR Newswire" && EVENTS.some(([, re]) => re.test(`${item.title} ${item.text}`))) {
      try { item.text = strip((await get(item.url)).replace(/^[\s\S]*?<section class="release-body[^>]*>/, "")).slice(0, 12000); } catch { /* keep the teaser */ }
    }
    screened++;
    const c = classify(item);
    if (!c) continue;
    const kind = /quarter|financial results|business (update|highlights)|corporate update|annual results|half.year/i.test(item.title) ? "quarterly update" : "announcement";
    rows.push({ source: item.source, source_id: item.source_id, url: item.url, published_at: item.published_at, title: item.title.slice(0, 300), company: item.company, kind, ...c });
  }
  if (rows.length) {
    const { error } = await supabase.from("cgt_news_signals").upsert(rows, { onConflict: "source_id", ignoreDuplicates: true });
    if (error) return json({ error: error.message, errors }, 500);
  }
  const { data: linked } = await supabase.rpc("link_news_signals");
  return json({ candidates: candidates.length, new_screened: screened, saved: rows.length, linked, errors: errors.slice(0, 10) });
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
}
