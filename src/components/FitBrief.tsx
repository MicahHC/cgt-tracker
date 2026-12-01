import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { PageKey } from './Layout';
import { AreaTrend, Donut, Ranked, Scorecard } from './charts/Viz';

// Weekly fit brief: every interventional study first posted on
// ClinicalTrials.gov in the week, placed against the nine PFM modality records
// and screened by capture-fit-brief against the fit and caution signals in the
// PFM "Target Therapeutic Areas and Modalities" document. Every count on this
// page is computed from the stored trials.

type Trial = {
  nct_id: string; first_posted: string | null; study_title: string; sponsor_name: string; sponsor_class: string | null;
  phase: string | null; enrollment: number | null; countries: string[]; site_count: number; conditions: string[];
  modality: string; modality_detail: string | null; therapeutic_area_group: string | null; oncology_type: string | null; rare_disease: boolean;
  disposition: 'lead' | 'caution' | 'aside'; reason: string | null; grade: string | null; rule: string | null; checks: string[]; source_url: string | null;
};
type Run = { week_start: string; week_end: string; pulled_at: string; registrations_total: number; in_scope: number; complete: boolean; through_date: string | null };
type Week = { week_start: string; complete: boolean; through: string };
type Extras = { status_changes: number; announced: number; ous_registrations: number };
const WEEKLY_TRENDS = ['New registrations', 'Announcements'];
type Weekly = {
  news: { id: number; url: string; published_at: string; company: string | null; event_type: string; modality: string; link_status: string; kind: string }[];
  readouts: { nct_id: string; date: string; sponsor_name: string; modality: string; phase: string | null; source_url: string | null }[];
};
type TrendLine = { trend_key: string; category: string; statement: string; direction: string; change_pct: number | null; weeks: number };
type Brief = { run: Run | null; weeks: Week[]; trials: Trial[]; history: { week_start: string; modality: string; n: number; leads: number }[]; week_extras: Extras | null };

const GOLD = '#a27c08';
const MODS: [string, string][] = [
  ['Cell therapy', 'Cell therapy'], ['AAV & viral vector gene therapy', 'AAV and viral vector gene therapy'], ['Radiopharmaceutical', 'Radiopharmaceuticals'],
  ['Checkpoint inhibitor / IO', 'Checkpoint inhibitors and IO'], ['Antibody-drug conjugate', 'Antibody-drug conjugates'],
  ['mAb & large-molecule biologic', 'Monoclonal antibodies and biologics'], ['Small molecule targeted therapy', 'Small molecule targeted therapies'],
  ['Biosimilar', 'Biosimilars and comparator studies'], ['Peptide & oligonucleotide', 'Peptides and oligonucleotides'],
];
// The capability each modality record names, used for the content angles.
const CAPABILITY: Record<string, string> = {
  'Cell therapy': 'The cell therapy record covers 137 projects across oncology, autoimmune disease and hematologic malignancies, with a validated 17-color CAR-T flow panel and ddPCR for persistence.',
  'AAV & viral vector gene therapy': 'The gene therapy record is a perfect fit across bioanalytical, CDx, molecular and regulatory services, with rare genetic disorders named.',
  'Radiopharmaceutical': 'The radiopharmaceutical record is an emerging modality for PFM, with best fit in solid tumors that select on tissue-based IHC target expression.',
  'Checkpoint inhibitor / IO': 'The IO record describes biomarker-driven design, basket and adaptive trials, and CLIA-validated PD-L1 IHC with rapid turnaround.',
  'Antibody-drug conjugate': 'The ADC record names solid tumor Phase I/III studies with tissue-based target expression and PD markers at multiple timepoints.',
  'mAb & large-molecule biologic': 'The biologics record treats antibody programs in any therapeutic area as a perfect fit for bioanalysis.',
  'Small molecule targeted therapy': 'The small molecule record names solid tumor and biomarker-specific oncology as perfect fits.',
  'Biosimilar': 'The biosimilar record names PK/immunogenicity protocols and large-molecule comparability studies as perfect fits.',
  'Peptide & oligonucleotide': 'The peptide and oligonucleotide record calls out anti-PEG immunogenicity as a technically demanding area.',
};
const WORD = { lead: 'Fits the profile', caution: 'Held for caution', aside: 'Set aside' };
const RANK = { lead: 0, caution: 1, aside: 2 };
const PHASE: Record<string, string> = { EARLY_PHASE1: 'Early Phase 1', PHASE1: 'Phase 1', 'PHASE1, PHASE2': 'Phase 1/2', PHASE2: 'Phase 2', 'PHASE2, PHASE3': 'Phase 2/3', PHASE3: 'Phase 3', PHASE4: 'Phase 4' };
const phase = (p: string | null) => PHASE[p ?? ''] ?? 'Not phased';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${d} ${MON[m - 1]} ${y}`; };
const n0 = (v: number) => v.toLocaleString('en-US');
const url = (t: Trial) => t.source_url ?? `https://clinicaltrials.gov/study/${t.nct_id}`;
const card = 'mt-4 rounded-2xl border border-slate-900/[0.08] bg-white p-5 sm:p-6';
const corner = 'inline-block h-2 w-2 shrink-0 [clip-path:polygon(0_0,100%_0,0_100%)]';

export function FitBrief({ onNavigate }: { onNavigate?: (p: PageKey) => void }) {
  const [week, setWeek] = useState<string | null>(null);
  const [data, setData] = useState<Brief | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trends, setTrends] = useState<TrendLine[]>([]);
  const [weekly, setWeekly] = useState<Weekly>({ news: [], readouts: [] });

  useEffect(() => {
    supabase.rpc('trends').then(({ data: d }) => setTrends((d?.trends ?? []) as TrendLine[]));
    Promise.all([supabase.rpc('us_signals'), supabase.rpc('trial_catalysts')]).then(([a, b]) => {
      const today = b.data?.today ?? '';
      const in30 = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86400000).toISOString().slice(0, 10);
      setWeekly({
        news: a.data?.news ?? [],
        readouts: (b.data?.events ?? []).filter((e: { kind: string; sponsor_class: string; phase: string; date: string }) => e.kind === 'completion' && e.sponsor_class === 'INDUSTRY'
          && ['PHASE2', 'PHASE2, PHASE3', 'PHASE3'].includes(e.phase) && e.date <= in30),
      });
    });
  }, []);

  useEffect(() => {
    setData(null);
    supabase.rpc('fit_brief', week ? { p_week: week } : {}).then(({ data: d, error: e }) => { if (e) setError(e.message); else setData(d as Brief); });
  }, [week]);

  if (error) return <p className="text-sm text-red-800">The fit brief could not load: {error}</p>;
  if (!data) return <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading the fit brief</div>;
  if (!data.run) return <p className="rounded-2xl border border-slate-900/[0.08] bg-white p-6 text-sm text-slate-600">No fit brief has been captured yet. The first issue appears after the Monday capture runs.</p>;
  return <Issue data={data} trends={trends} weekly={weekly} onWeek={setWeek} onNavigate={onNavigate} />;
}

function Issue({ data, trends, weekly, onWeek, onNavigate }: { data: Brief; trends: TrendLine[]; weekly: Weekly; onWeek: (w: string) => void; onNavigate?: (p: PageKey) => void }) {
  const { run, trials } = data as Brief & { run: Run };
  const leads = trials.filter((t) => t.disposition === 'lead');
  const caution = trials.filter((t) => t.disposition === 'caution');
  const aside = trials.filter((t) => t.disposition === 'aside');
  const p3 = leads.filter((t) => /PHASE3/.test(t.phase ?? '')).length;
  const pts = leads.reduce((a, t) => a + (t.enrollment ?? 0), 0);
  const asideReasons = Object.entries(aside.reduce<Record<string, number>>((a, t) => ({ ...a, [t.reason ?? 'acad']: (a[t.reason ?? 'acad'] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const leadOrder = [...leads].sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || (b.enrollment ?? 0) - (a.enrollment ?? 0));

  return (
    <div>
      <Summary data={data} run={run} leads={leads} caution={caution} aside={aside} p3={p3} pts={pts} trends={trends} readouts30={weekly.readouts.length} onWeek={onWeek} onNavigate={onNavigate} />
      <ThisWeek run={run} trends={trends} weekly={weekly} />
      <TrendAndMix data={data} run={run} leads={leads} aside={aside} asideReasons={asideReasons} />

      <Section title="By modality" sub="Every U.S. registration in the nine modalities this week">
        <Matrix trials={trials} history={data.history} week={run.week_start} />
      </Section>

      <Section title={`The ${leads.length} that fit`} sub="Industry-sponsored, matched to a fit signal from the modality records. Hover a grade for the signal.">
        <div className={`${card} overflow-x-auto !p-0`}>
          {leadOrder.length ? (
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b border-slate-900/[0.08] text-left text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-normal">Sponsor and study</th><th className="px-3 py-3 font-normal">Modality</th><th className="px-3 py-3 font-normal">Phase</th>
                  <th className="px-3 py-3 text-right font-normal">Patients</th><th className="px-3 py-3 font-normal">Fit</th><th className="px-5 py-3 font-normal">Check first</th>
                </tr>
              </thead>
              <tbody>
                {leadOrder.map((t) => (
                  <tr key={t.nct_id} className="border-b border-slate-900/[0.05] align-top last:border-0 hover:bg-slate-50">
                    <td className="max-w-[420px] px-5 py-3">
                      <div className="font-medium text-slate-900">{t.sponsor_name}</div>
                      <div className="line-clamp-2 text-xs text-slate-600">{t.study_title}</div>
                      <a href={url(t)} target="_blank" rel="noreferrer" className="font-mono text-xs text-slate-400 hover:text-slate-900">{t.nct_id}</a>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-700">{SHORT_MOD[t.modality]}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-700">{phase(t.phase)}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">{t.enrollment !== null ? n0(t.enrollment) : '—'}</td>
                    <td className="whitespace-nowrap px-3 py-3" title={t.rule ?? ''}>
                      <span className="inline-flex cursor-help items-center gap-2 text-slate-900"><i className={corner} style={{ background: /Partial|Fair/.test(t.grade ?? '') ? '#94a3b8' : GOLD }} />{t.grade}</span>
                    </td>
                    <td className="max-w-[320px] px-5 py-3 text-xs leading-5 text-slate-600">{t.checks[0]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="p-5 text-sm text-slate-500">No registration this week met the fit signals.</p>}
        </div>
      </Section>

      <div>
        <Section title={`${caution.length} held for caution`} sub="Modality fits, but a caution signal applies">
          <div className={`${card} overflow-x-auto`}>
            {caution.length ? (
              <table className="w-full min-w-[460px] text-sm">
                <thead><tr className="border-b border-slate-900/[0.08] text-left text-xs text-slate-500"><th className="w-[300px] py-2 pr-3 font-normal">Sponsor and program</th><th className="py-2 font-normal">Why it is held</th></tr></thead>
                <tbody>{caution.map((t) => (
                  <tr key={t.nct_id} className="border-b border-slate-900/[0.05] align-top last:border-0">
                    <td className="py-3 pr-3 text-slate-900">{t.sponsor_name}<br /><span className="font-mono text-xs text-slate-500">{phase(t.phase)}{t.enrollment !== null ? ` · n=${t.enrollment}` : ''} · </span>
                      <a href={url(t)} target="_blank" rel="noreferrer" className="font-mono text-xs text-slate-500 underline decoration-slate-300 underline-offset-2">{t.nct_id}</a></td>
                    <td className="py-3 text-slate-600">{t.study_title}. {t.reason}</td>
                  </tr>))}</tbody>
              </table>
            ) : <p className="text-sm text-slate-500">None this week.</p>}
          </div>
        </Section>
      </div>

      <Section title="Content angles" sub="From this week's leads">
        <Angles leads={leads} />
      </Section>

      <div>
        <Section title="Check before outreach" sub="What the registry cannot tell us">
          <ul className={`${card} list-disc space-y-2 pl-9 text-sm leading-6 text-slate-600`}>
            <li><b className="font-medium text-slate-900">Whether a CRO or lab partner is already in place.</b> A registration often follows vendor selection. These are signals of program activity, not open bids.</li>
            <li><b className="font-medium text-slate-900">Country mix.</b> Site countries come from the registry and many new entries list few or no sites yet, so the footprint can change.</li>
            <li><b className="font-medium text-slate-900">Patient-selection marker.</b> The screen looks for a named marker in the title and conditions only. The protocol is the real test.</li>
            <li><b className="font-medium text-slate-900">Modality where the registry is silent.</b> Leads marked "confirm the modality" were classified from the intervention type because the entry gives a compound code without its class.</li>
          </ul>
        </Section>
      </div>

      <details className="mt-12 border-t border-slate-900/[0.08] pt-5 text-xs leading-5 text-slate-500">
        <summary className="cursor-pointer text-slate-600">Notes and sources</summary>
        <ul className="mt-2 max-w-[110ch] list-disc space-y-1 pl-4">
          <li>Trial data: ClinicalTrials.gov API, every interventional study first posted from {day(run.week_start)} to {day(run.week_end)} with at least one U.S. site, or FDA-regulated with no sites listed yet; pulled {day(run.pulled_at)}. {n0(run.registrations_total)} U.S. studies were read, so this is a complete census of the week, not a keyword sample. Refreshed every morning and closed out on Monday. Registrations with no U.S. site are on the Outside the U.S. tab.</li>
          <li>Modality is assigned by the same classifier as the Trials page: intervention type and MeSH terms first, drug names and descriptions second. Studies outside the nine modalities are counted but not listed.</li>
          <li>Fit and caution signals: "Precision for Medicine: Target Therapeutic Areas and Modalities", compiled from the Precision for Medicine Knowledge Lake (Processed by V2). That document states the records show focus and fit signals and are not a formally approved targeting list. Figures quoted from it (137 cell therapy projects, 68% rare) are internal.</li>
          <li>The screen is rule-based, not hand-reviewed. Non-industry and investigator-initiated sponsors are set aside across all modalities; the document names that caution for large molecules specifically, so this is a stricter filter than the source. Trials with half or more of their listed sites in APAC, Eastern Europe or LATAM are held for caution.</li>
          <li>Enrollment is planned enrollment as registered. Program descriptions are the registry's brief titles.</li>
        </ul>
      </details>
    </div>
  );
}

function gradeRank(g: string | null) {
  return /^Perfect/.test(g ?? '') ? 0 : /On profile|Good/.test(g ?? '') ? 1 : 2;
}

function Section({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return <section className="mt-12 flex flex-col [&>*:last-child]:flex-1"><h3 className="text-lg font-medium text-slate-900">{title}</h3><p className="mt-1 max-w-[76ch] text-sm text-slate-600">{sub}</p>{children}</section>;
}

const SHORT_MOD: Record<string, string> = {
  'Cell therapy': 'Cell therapy', 'AAV & viral vector gene therapy': 'Gene therapy', Radiopharmaceutical: 'Radiopharmaceuticals',
  'Checkpoint inhibitor / IO': 'Immuno-oncology', 'Antibody-drug conjugate': 'ADCs', 'mAb & large-molecule biologic': 'mAbs & biologics',
  'Small molecule targeted therapy': 'Small molecules', Biosimilar: 'Biosimilars', 'Peptide & oligonucleotide': 'Peptides & oligos',
};

// One row per modality. The bar is one segment per trial, scaled so the
// busiest modality spans the panel; counts and the trailing 4-week average
// sit in fixed columns on the right.
function Matrix({ trials, history, week }: { trials: Trial[]; history: Brief['history']; week: string }) {
  const [tip, setTip] = useState<{ t: Trial; x: number; y: number } | null>(null);
  const trailing = useMemo(() => {
    const earlier = [...new Set(history.map((h) => h.week_start))].filter((w) => w < week).sort().slice(-4);
    if (!earlier.length) return null;
    return Object.fromEntries(MODS.map(([k]) => [k, history.filter((h) => h.modality === k && earlier.includes(h.week_start)).reduce((a, h) => a + h.n, 0) / earlier.length]));
  }, [history, week]);
  const max = Math.max(1, ...MODS.map(([k]) => trials.filter((t) => t.modality === k).length));
  const seg = { lead: 'bg-teal-600', caution: 'ring-1 ring-inset ring-teal-600', aside: 'bg-slate-300' };
  const grid = 'grid grid-cols-[120px_minmax(0,1fr)_36px_36px_36px] items-center gap-3 sm:grid-cols-[170px_minmax(0,1fr)_48px_48px_48px_64px] sm:gap-4';

  return (
    <div className="chart-stage relative mt-4 rounded-2xl border border-slate-900/[0.08] bg-white p-6">
      <div className={`${grid} pb-2 text-xs text-slate-500`}>
        <span /><span>One segment per trial</span><span className="text-right">Fit</span><span className="text-right">Held</span><span className="text-right">Aside</span><span className="hidden text-right sm:block">4-wk avg</span>
      </div>
      {MODS.map(([k]) => {
        const rows = trials.filter((t) => t.modality === k).sort((a, b) => RANK[a.disposition] - RANK[b.disposition]);
        const c = (d: Trial['disposition']) => rows.filter((t) => t.disposition === d).length;
        return (
          <div key={k} className={`${grid} border-t border-slate-900/[0.06] py-2.5`}>
            <span className="truncate text-sm text-slate-800">{SHORT_MOD[k]}</span>
            <div className="flex h-5 gap-[2px]" style={{ width: `${(rows.length / max) * 100}%` }}>
              {rows.map((t) => (
                <a key={t.nct_id} href={url(t)} target="_blank" rel="noreferrer" aria-label={`${t.sponsor_name}, ${phase(t.phase)}, ${WORD[t.disposition]}`}
                  onPointerEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTip({ t, x: r.left + r.width / 2, y: r.top }); }}
                  onFocus={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTip({ t, x: r.left + r.width / 2, y: r.top }); }}
                  onPointerLeave={() => setTip(null)} onBlur={() => setTip(null)}
                  className={`block h-full min-w-[4px] flex-1 rounded-[3px] hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600 ${seg[t.disposition]}`} />
              ))}
            </div>
            {(['lead', 'caution', 'aside'] as const).map((d) => <span key={d} className={`text-right font-mono text-sm tabular-nums ${c(d) === 0 ? 'text-slate-400' : d === 'lead' ? 'text-slate-900' : 'text-slate-600'}`}>{c(d)}</span>)}
            <span className="hidden text-right font-mono text-sm tabular-nums text-slate-500 sm:block">{trailing ? trailing[k].toFixed(1) : '—'}</span>
          </div>
        );
      })}
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-teal-600" />Fits the profile</span>
        <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm ring-1 ring-inset ring-teal-600" />Held for caution</span>
        <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-slate-300" />Set aside</span>
      </div>
      {tip && (
        <div className="pointer-events-none fixed z-50 max-w-[300px] -translate-x-1/2 -translate-y-full rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-lg" style={{ left: tip.x, top: tip.y - 8 }}>
          <b className="block text-[13px] font-medium">{tip.t.sponsor_name}</b>
          <span className="opacity-90">{tip.t.study_title}</span><br />
          <span className="font-mono opacity-70">{tip.t.nct_id} · {phase(tip.t.phase)}{tip.t.enrollment !== null ? ` · n=${tip.t.enrollment}` : ''} · {WORD[tip.t.disposition]}</span>
        </div>
      )}
    </div>
  );
}

// Angles: the three modalities with the most leads this week, each tied to
// its trials and the capability the modality record names.
function Angles({ leads }: { leads: Trial[] }) {
  const groups = MODS.map(([k]) => ({ k, t: leads.filter((l) => l.modality === k) })).filter((g) => g.t.length).sort((a, b) => b.t.length - a.t.length).slice(0, 3);
  if (!groups.length) return <p className={`${card} text-sm text-slate-500`}>No leads this week to build angles from.</p>;
  return (
    <div className="mt-4 grid gap-6 lg:grid-cols-3">
      {groups.map(({ k, t }) => {
        const sponsors = [...new Set(t.map((x) => x.sponsor_name))];
        const late = t.filter((x) => /PHASE3/.test(x.phase ?? '')).length;
        return (
          <div key={k} className="stat-card flex flex-col rounded-2xl border border-slate-900/[0.08] bg-white p-5">
            <div className="text-[13px] text-slate-600">{SHORT_MOD[k]}</div>
            <div className="my-2 flex items-baseline gap-2"><span className="text-[28px] font-medium leading-none tabular-nums text-slate-900">{t.length}</span><span className="text-xs text-slate-500">new program{t.length === 1 ? '' : 's'}{late ? ` · ${late} Phase 3` : ''}</span></div>
            <p className="text-sm leading-6 text-slate-700">{CAPABILITY[k]}</p>
            <p className="mt-auto pt-3 text-xs text-slate-500">{sponsors.slice(0, 3).join(', ')}{sponsors.length > 3 ? ` +${sponsors.length - 3}` : ''}</p>
          </div>
        );
      })}
    </div>
  );
}

// Headline and executive summary, written from the week's numbers every
// issue: volume against the trailing average, what fit, the biggest mover,
// the largest program, and the top running trend.
function Summary({ data, run, leads, caution, aside, p3, pts, trends, readouts30, onWeek, onNavigate }: {
  data: Brief; run: Run; leads: Trial[]; caution: Trial[]; aside: Trial[]; p3: number; pts: number; trends: TrendLine[]; readouts30: number;
  onWeek: (w: string) => void; onNavigate?: (p: PageKey) => void;
}) {
  const earlier = [...new Set(data.history.map((h) => h.week_start))].filter((w) => w < run.week_start).sort().slice(-4);
  const avg = (f: (h: Brief['history'][number]) => number, mod?: string) => earlier.length
    ? data.history.filter((h) => earlier.includes(h.week_start) && (!mod || h.modality === mod)).reduce((a, h) => a + f(h), 0) / earlier.length : null;
  const avgScope = avg((h) => h.n), avgLeads = avg((h) => h.leads);
  const byMod = MODS.map(([k]) => ({ k, n: data.trials.filter((t) => t.modality === k).length, fit: leads.filter((t) => t.modality === k).length, avg: avg((h) => h.n, k) ?? 0 }));
  const topFit = [...byMod].sort((a, b) => b.fit - a.fit)[0];
  const mover = [...byMod].filter((m) => m.n + m.avg >= 3).sort((a, b) => Math.abs(b.n - b.avg) - Math.abs(a.n - a.avg))[0];
  const biggest = [...leads].sort((a, b) => (b.enrollment ?? 0) - (a.enrollment ?? 0))[0];
  const vs = (now: number, prior: number | null) => prior === null ? '' : now > prior * 1.1 ? `, above the 4-week average of ${prior.toFixed(1)}` : now < prior * 0.9 ? `, below the 4-week average of ${prior.toFixed(1)}` : `, in line with the 4-week average of ${prior.toFixed(1)}`;
  const trend = [...trends].filter((t) => t.change_pct !== null && WEEKLY_TRENDS.includes(t.category)).sort((x, y) => Math.abs(y.change_pct ?? 0) - Math.abs(x.change_pct ?? 0))[0];
  const sofar = run.complete ? '' : ' so far';

  const headline = `${leads.length} new U.S. trial${leads.length === 1 ? '' : 's'} fit Precision's profile${run.complete ? ' this week' : ' so far this week'}${topFit?.fit ? `, led by ${SHORT_MOD[topFit.k]} (${topFit.fit})` : ''}`;
  const bullets = [
    `${n0(run.registrations_total)} interventional trials with a U.S. site were first posted${sofar}; ${run.in_scope} fall in the nine modalities${vs(run.in_scope, avgScope)}.`,
    `${leads.length} fit the profile${vs(leads.length, avgLeads)}: ${p3} in Phase 3, ${n0(pts)} planned patients${caution.length ? `, and ${caution.length} more held for caution` : ''}. ${aside.length} were set aside, mostly non-industry sponsors.`,
    mover && Math.abs(mover.n - mover.avg) >= 2 ? `${SHORT_MOD[mover.k]} moved most: ${mover.n} registrations against a 4-week average of ${mover.avg.toFixed(1)}.` : null,
    biggest ? `Largest program that fits: ${biggest.sponsor_name}, ${phase(biggest.phase)} in ${SHORT_MOD[biggest.modality].toLowerCase()}${biggest.enrollment ? `, ${n0(biggest.enrollment)} planned patients` : ''}.` : null,
    readouts30 ? `${readouts30} industry Phase 2 and 3 readouts are due in the next 30 days.` : null,
    trend ? `Trend to watch: ${trend.statement.replace(/\.$/, '')}.` : null,
  ].filter(Boolean) as string[];
  // Weekly series for the scorecards, oldest first, ending with this week.
  const weeksUpTo = [...new Set(data.history.map((h) => h.week_start))].filter((w) => w <= run.week_start).sort().slice(-12);
  const series = (f: (h: Brief['history'][number]) => number) => weeksUpTo.map((w) => data.history.filter((h) => h.week_start === w).reduce((a, h) => a + f(h), 0));
  const scopeSeries = series((h) => h.n), fitSeries = series((h) => h.leads);
  const rateSeries = scopeSeries.map((n, k) => (n ? fitSeries[k] / n : 0));
  const avgRate = avgScope && avgLeads ? avgLeads / avgScope : null, rate = run.in_scope ? leads.length / run.in_scope : 0;
  const rel = (now: number, prior: number | null) => (prior ? (now - prior) / prior : null);

  return (
    <header>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs text-slate-500">Weekly brief · U.S. · {day(run.week_start)} to {day(run.week_end)}{run.complete ? '' : ' (in progress)'}</p>
        {data.weeks.length > 1 && (
          <select aria-label="Choose a week" value={run.week_start} onChange={(e) => onWeek(e.target.value)} className="rounded-md border border-slate-900/10 bg-white px-2 py-1 text-xs text-slate-700">
            {data.weeks.map((w) => <option key={w.week_start} value={w.week_start}>Week of {day(w.week_start)}{w.complete ? '' : ' (in progress)'}</option>)}
          </select>
        )}
      </div>
      <h1 className="mt-3 max-w-5xl text-[32px] font-medium leading-tight tracking-[-0.02em] text-slate-900">{headline}</h1>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Scorecard label="In the nine modalities" value={n0(run.in_scope)} delta={rel(run.in_scope, avgScope)} vs="vs 4-week average" spark={scopeSeries} />
        <Scorecard label="Fit the profile" value={n0(leads.length)} delta={rel(leads.length, avgLeads)} vs="vs 4-week average" spark={fitSeries} hero />
        <Scorecard label="Fit rate" value={`${Math.round(rate * 100)}%`} delta={avgRate !== null ? rel(rate, avgRate) : null} vs="vs 4-week average" spark={rateSeries} />
        <Scorecard label="Phase 3 among fits" value={n0(p3)} vs={`of ${leads.length} that fit`} />
        <Scorecard label="Planned patients" value={n0(pts)} vs={`in the ${leads.length} that fit`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="rounded-2xl border border-slate-900/[0.08] bg-white p-6">
          <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-slate-500">Executive summary</h2>
          <ul className="mt-3 space-y-2.5">
            {bullets.map((b) => (
              <li key={b} className="grid grid-cols-[12px_minmax(0,1fr)] gap-3 text-[15px] leading-6 text-slate-700">
                <i className="mt-[9px] h-1.5 w-1.5 rounded-full" style={{ background: GOLD }} />{b}
              </li>
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-900/[0.08] pt-4 text-sm">
            {data.week_extras && <>
              <button onClick={() => onNavigate?.('ous')} className="text-slate-700 hover:text-teal-800"><b className="font-mono font-medium">{n0(data.week_extras.ous_registrations)}</b> outside the U.S. →</button>
              <button onClick={() => onNavigate?.('overview')} className="text-slate-700 hover:text-teal-800"><b className="font-mono font-medium">{data.week_extras.announced}</b> announced, not registered →</button>
              <button onClick={() => onNavigate?.('overview')} className="text-slate-700 hover:text-teal-800"><b className="font-mono font-medium">{data.week_extras.status_changes}</b> status changes →</button>
            </>}
            <button onClick={() => onNavigate?.('overview')} className="font-medium text-teal-800 hover:text-teal-900">Year-to-date trends →</button>
          </div>
        </div>
        <div className="chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6">
          <h2 className="mb-2 text-sm font-medium text-slate-900">How this week's {run.in_scope} screened</h2>
          <Donut center={n0(run.in_scope)} sub="in scope" items={[
            { name: 'Fit the profile', value: leads.length },
            { name: 'Held for caution', value: caution.length },
            { name: 'Set aside', value: aside.length },
          ]} />
        </div>
      </div>
    </header>
  );
}


// Weekly items: the week's registration and announcement trends, Phase 2 and
// 3 readouts due in the next 30 days, and announcements made during the week.
function ThisWeek({ run, trends, weekly }: { run: Run; trends: TrendLine[]; weekly: Weekly }) {
  const wt = trends.filter((t) => WEEKLY_TRENDS.includes(t.category));
  const news = weekly.news.filter((n) => n.published_at.slice(0, 10) >= run.week_start && n.published_at.slice(0, 10) <= run.week_end);
  const box = 'flex flex-col rounded-2xl border border-slate-900/[0.08] bg-white p-5';
  const head = (l: string, n: number) => <div className="mb-3 flex items-baseline justify-between"><span className="text-[13px] text-slate-600">{l}</span><span className="font-mono text-xl tabular-nums text-slate-900">{n}</span></div>;
  const empty = (t: string) => <p className="mt-auto pb-2 text-center text-sm text-slate-400">{t}</p>;
  return (
    <section className="mt-12">
      <h3 className="text-lg font-medium text-slate-900">This week</h3>
      <div className="mt-4 grid gap-6 lg:grid-cols-3">
        <div className={box}>
          {head('Weekly trends', wt.length)}
          <ul className="space-y-2.5 text-sm">
            {wt.map((t) => <li key={t.trend_key} className="text-slate-700"><span style={{ color: GOLD }}>{t.direction === 'down' ? '▼' : '▲'}</span> {t.statement}</li>)}
          </ul>
          {!wt.length && empty('No weekly registration or announcement trends.')}
        </div>
        <div className={box}>
          {head('Readouts in the next 30 days', weekly.readouts.length)}
          <ul className="space-y-2.5 text-sm">
            {weekly.readouts.slice(0, 6).map((r) => (
              <li key={r.nct_id} className="grid grid-cols-[48px_minmax(0,1fr)] gap-2">
                <span className="font-mono text-xs text-slate-500">{day(r.date).replace(/ \d{4}$/, '')}</span>
                <span className="min-w-0"><span className="block truncate text-slate-900">{r.sponsor_name}</span><span className="block truncate text-xs text-slate-500">{SHORT_MOD[r.modality]} · {phase(r.phase)} · <a href={r.source_url ?? `https://clinicaltrials.gov/study/${r.nct_id}`} target="_blank" rel="noreferrer" className="font-mono hover:text-slate-900">{r.nct_id}</a></span></span>
              </li>
            ))}
          </ul>
          {!weekly.readouts.length && empty('None due in the next 30 days.')}
        </div>
        <div className={box}>
          {head('Announced this week', news.length)}
          <ul className="space-y-2.5 text-sm">
            {news.slice(0, 6).map((n) => (
              <li key={n.id}>
                <a href={n.url} target="_blank" rel="noreferrer" className="text-slate-900 hover:text-teal-800">{n.company ?? 'Company not named'}</a>
                <span className="block text-xs text-slate-500">{({ ind_clearance: 'IND cleared', first_patient_dosed: 'First patient dosed', trial_initiated: 'Trial started', cta_approval: 'Trial application approved' } as Record<string, string>)[n.event_type]} · {SHORT_MOD[n.modality]}{n.link_status === 'registered' ? ' · now registered' : ''}{n.kind === 'quarterly update' ? ' · in quarterly results' : ''}</span>
              </li>
            ))}
          </ul>
          {!news.length && empty('No U.S. IND clearances, first dosings or trial starts announced this week.')}
        </div>
      </div>
    </section>
  );
}

// Precision's therapeutic areas (Translational Taxonomy), from the registry
// classification. Rare genetic and non-genetic are combined.
function precisionTa(t: Trial): string {
  const text = `${t.conditions.join(' ')} ${t.study_title}`.toLowerCase();
  if (t.oncology_type === 'Solid tumor') return 'Solid tumor oncology';
  if (t.oncology_type === 'Hematologic') return 'Hematologic malignancies';
  if (t.rare_disease) return 'Rare disease';
  if (t.therapeutic_area_group === 'Autoimmune, inflammation & respiratory') {
    if (/asthma|copd|chronic obstructive|respirat|pulmonary|bronch/.test(text)) return 'Respiratory';
    if (/crohn|colitis|bowel|psoria|dermatitis|eczema|hidradenitis|urticaria|alopecia|vitiligo|skin/.test(text)) return 'IBD and dermatology';
    return 'Systemic autoimmune';
  }
  if (t.therapeutic_area_group === 'Neurology & muscle') return 'Neurology';
  if (t.therapeutic_area_group === 'Infectious disease') return 'Infectious disease';
  return 'Other areas';
}

// The weekly trend over the stored weeks, then what this week's fits are made of.
function TrendAndMix({ data, run, leads, aside, asideReasons }: { data: Brief; run: Run; leads: Trial[]; aside: Trial[]; asideReasons: [string, number][] }) {
  const weeks = [...new Set(data.history.map((h) => h.week_start))].filter((w) => w <= run.week_start).sort().slice(-16);
  const sum = (w: string, f: (h: Brief['history'][number]) => number) => data.history.filter((h) => h.week_start === w).reduce((a, h) => a + f(h), 0);
  const phases: [string, RegExp][] = [['Phase 1 and 1/2', /^(EARLY_PHASE1|PHASE1|PHASE1, PHASE2)$/], ['Phase 2', /^PHASE2$/], ['Phase 2/3 and 3', /^(PHASE2, PHASE3|PHASE3)$/], ['Phase 4', /^PHASE4$/]];
  const phaseItems = phases.map(([name, re]) => ({ name, value: leads.filter((t) => re.test(t.phase ?? '')).length }));
  const taRows = Object.entries(leads.reduce<Record<string, number>>((a, t) => { const k = precisionTa(t); a[k] = (a[k] ?? 0) + 1; return a; }, {})).map(([label, value]) => ({ label, value }));
  const asideItems = asideReasons.slice(0, 4).map(([k, v]) => ({ name: ({ acad: 'Non-industry sponsor', inv: 'Investigator-initiated', diag: 'Diagnostic or screening', nondrug: 'Supportive or unphased' } as Record<string, string>)[k] ?? k, value: v }));
  const stage = 'chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6';
  const lbl = (w: string) => day(w).replace(/ \d{4}$/, '');
  return (
    <>
      <Section title="The last 16 weeks" sub="U.S. registrations in the nine modalities each week, and how many fit">
        <div className={`${stage} mt-4`}>
          <AreaTrend x={weeks.map(lbl)} series={[{ name: 'Fit the profile', data: weeks.map((w) => sum(w, (h) => h.leads)) }, { name: 'In the nine modalities', data: weeks.map((w) => sum(w, (h) => h.n)) }]} />
        </div>
      </Section>
      <Section title="What fit this week" sub={`The ${leads.length} trials that fit, by phase and therapeutic area, and why ${aside.length} were set aside`}>
        <div className="mt-4 grid gap-6 lg:grid-cols-3">
          <div className={stage}><h4 className="mb-2 text-sm font-medium text-slate-900">By phase</h4><Donut center={n0(leads.length)} sub="fit" items={phaseItems.filter((p) => p.value)} height="h-44" stack /></div>
          <div className={stage}><h4 className="mb-4 text-sm font-medium text-slate-900">By therapeutic area</h4>{taRows.length ? <Ranked rows={taRows} /> : <p className="text-sm text-slate-500">None this week.</p>}</div>
          <div className={stage}><h4 className="mb-2 text-sm font-medium text-slate-900">Set aside, by reason</h4>{asideItems.length ? <Donut center={n0(aside.length)} sub="set aside" items={asideItems} height="h-44" stack /> : <p className="text-sm text-slate-500">None this week.</p>}</div>
        </div>
      </Section>
    </>
  );
}
