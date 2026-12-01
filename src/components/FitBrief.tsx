import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { PageKey } from './Layout';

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
type Brief = { run: Run | null; weeks: Week[]; trials: Trial[]; history: { week_start: string; modality: string; n: number; leads: number }[]; week_extras: Extras | null };

const GOLD = '#a27c08';
const MODS: [string, string][] = [
  ['Cell therapy', 'Cell therapy'], ['AAV & viral vector gene therapy', 'AAV and viral vector gene therapy'], ['Radiopharmaceutical', 'Radiopharmaceuticals'],
  ['Checkpoint inhibitor / IO', 'Checkpoint inhibitors and IO'], ['Antibody-drug conjugate', 'Antibody-drug conjugates'],
  ['mAb & large-molecule biologic', 'Monoclonal antibodies and biologics'], ['Small molecule targeted therapy', 'Small molecule targeted therapies'],
  ['Biosimilar', 'Biosimilars and comparator studies'], ['Peptide & oligonucleotide', 'Peptides and oligonucleotides'],
];
const MOD_NAME = Object.fromEntries(MODS);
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
const ASIDE: Record<string, string> = {
  acad: 'Academic, hospital, government or other non-industry sponsor', inv: 'Investigator-initiated',
  diag: 'Diagnostic or screening study, not a therapy', nondrug: 'Supportive care, unphased or descriptive study',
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

  useEffect(() => {
    setData(null);
    supabase.rpc('fit_brief', week ? { p_week: week } : {}).then(({ data: d, error: e }) => { if (e) setError(e.message); else setData(d as Brief); });
  }, [week]);

  if (error) return <p className="text-sm text-red-800">The fit brief could not load: {error}</p>;
  if (!data) return <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading the fit brief</div>;
  if (!data.run) return <p className="rounded-2xl border border-slate-900/[0.08] bg-white p-6 text-sm text-slate-600">No fit brief has been captured yet. The first issue appears after the Monday capture runs.</p>;
  return <Issue data={data} onWeek={setWeek} onNavigate={onNavigate} />;
}

function Issue({ data, onWeek, onNavigate }: { data: Brief; onWeek: (w: string) => void; onNavigate?: (p: PageKey) => void }) {
  const { run, trials } = data as Brief & { run: Run };
  const leads = trials.filter((t) => t.disposition === 'lead');
  const caution = trials.filter((t) => t.disposition === 'caution');
  const aside = trials.filter((t) => t.disposition === 'aside');
  const p3 = leads.filter((t) => /PHASE3/.test(t.phase ?? '')).length;
  const pts = leads.reduce((a, t) => a + (t.enrollment ?? 0), 0);
  const asideReasons = Object.entries(aside.reduce<Record<string, number>>((a, t) => ({ ...a, [t.reason ?? 'acad']: (a[t.reason ?? 'acad'] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const topAside = asideReasons[0] ? ASIDE[asideReasons[0][0]]?.toLowerCase() : '';
  const leadOrder = [...leads].sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || (b.enrollment ?? 0) - (a.enrollment ?? 0));

  return (
    <div>
      <header className="grid gap-8">
        <div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-slate-500">
            <span>U.S. only · week of {day(run.week_start)} to {day(run.week_end)}{run.complete ? '' : `, in progress through ${day(run.through_date ?? run.week_end)}`} · ClinicalTrials.gov pulled {day(run.pulled_at)}</span>
            {data.weeks.length > 1 && (
              <select aria-label="Choose a week" value={run.week_start} onChange={(e) => onWeek(e.target.value)} className="rounded-md border border-slate-900/10 bg-white px-2 py-1 text-xs text-slate-700">
                {data.weeks.map((w) => <option key={w.week_start} value={w.week_start}>Week of {day(w.week_start)}{w.complete ? '' : ' (in progress)'}</option>)}
              </select>
            )}
          </div>
          <h2 className="mt-3 max-w-[26ch] text-3xl font-medium leading-tight tracking-[-0.02em] text-slate-900">
            <span style={{ color: GOLD }}>{leads.length} of {trials.length}</span> new U.S. registrations in the nine modalities fit Precision's profile {run.complete ? 'this week' : 'so far this week'}
          </h2>
          <p className="mt-3 max-w-[66ch] text-[15px] leading-6 text-slate-600">
            {p3} of the {leads.length} are Phase 3. {caution.length} more match on modality but carry a caution signal, and {aside.length} were set aside{topAside ? `, mostly ${topAside}` : ''}.
            {' '}{n0(run.registrations_total)} interventional trials with a U.S. site were first posted in the week; {n0(run.registrations_total - run.in_scope)} fall outside the nine modalities.
          </p>
        </div>
        <div className="grid grid-cols-2 border-t border-slate-900/[0.08] sm:grid-cols-4">
          <Fig l="Trials reviewed" v={n0(trials.length)} d={`of ${n0(run.registrations_total)} first posted`} />
          <Fig l="Fit the profile" v={n0(leads.length)} d={`${p3} in Phase 3`} gold />
          <Fig l="Held for caution" v={n0(caution.length)} d="modality fits" />
          <Fig l="Planned patients" v={n0(pts)} d={`in the ${leads.length} that fit`} />
        </div>
      </header>

      {data.week_extras && <AlsoThisWeek x={data.week_extras} onNavigate={onNavigate} />}

      <Section title="Every registration, sorted by modality" sub="One square per trial first posted in the week, placed against the nine modality records. Hover or tab to a square for the trial; select it to open the registry entry.">
        <Matrix trials={trials} history={data.history} week={run.week_start} />
      </Section>

      <Section title={`The ${leads.length} that fit`} sub="Company-sponsored programs whose modality and indication line up with a fit signal in the PFM document. The signal is quoted so a reviewer can disagree with it.">
        <div className={card}>
          {leadOrder.length ? leadOrder.map((t) => (
            <div key={t.nct_id} className="grid gap-x-6 gap-y-3 border-t border-slate-900/[0.08] py-5 first:border-t-0 first:pt-1 last:pb-1 lg:grid-cols-[240px_minmax(0,3fr)_minmax(0,2fr)]">
              <div>
                <div className="text-[15px] font-medium text-slate-900">{t.sponsor_name}</div>
                <div className="mt-1 font-mono text-xs leading-5 text-slate-500">
                  {phase(t.phase)}{t.enrollment !== null ? ` · n=${n0(t.enrollment)}` : ''} · {t.site_count} site{t.site_count === 1 ? '' : 's'}<br />{MOD_NAME[t.modality]}<br />
                  <a href={url(t)} target="_blank" rel="noreferrer" className="underline decoration-slate-300 underline-offset-2 hover:text-slate-900">{t.nct_id}</a>
                </div>
                <div className="mt-2 inline-flex items-center gap-2 text-[13px] text-slate-900"><i className={corner} style={{ background: /Partial|Fair/.test(t.grade ?? '') ? '#94a3b8' : GOLD }} />{t.grade}</div>
              </div>
              <div><div className="mb-1 text-xs text-slate-500">Program and signal matched</div><p className="text-sm leading-6 text-slate-600"><span className="font-medium text-slate-900">{t.study_title}.</span> {t.rule}</p></div>
              <div><div className="mb-1 text-xs text-slate-500">Check first</div>
                <ul className="space-y-1 text-sm leading-6 text-slate-600">{t.checks.map((c) => <li key={c}>{c}</li>)}</ul></div>
            </div>
          )) : <p className="text-sm text-slate-500">No registration this week met the fit signals.</p>}
        </div>
      </Section>

      <div className="grid gap-12">
        <Section title={`${caution.length} held for caution`} sub="The modality fits, but a caution signal named in the records is present">
          <div className={`${card} overflow-x-auto`}>
            {caution.length ? (
              <table className="w-full min-w-[640px] text-sm">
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
        <Section title={`${aside.length} set aside`} sub="Not shown as leads, grouped by the reason">
          <ul className={card}>
            {asideReasons.map(([k, v]) => (
              <li key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-t border-slate-900/[0.05] py-3 text-sm text-slate-600 first:border-0 first:pt-0">
                <span>{ASIDE[k] ?? k}</span><span className="font-mono text-slate-900">{v}</span>
                <span className="col-span-2 h-1 rounded bg-slate-100"><i className="block h-full rounded bg-slate-400" style={{ width: `${(v / asideReasons[0][1]) * 100}%` }} /></span>
              </li>))}
            {!asideReasons.length && <li className="text-sm text-slate-500">None this week.</li>}
          </ul>
        </Section>
      </div>

      <Section title="Three angles this week's leads support" sub="Starting points for content, built from the leads above and the capability each modality record names. A person should edit them before use.">
        <div className={card}><Angles leads={leads} /></div>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Check before anyone reaches out" sub="What the registry cannot tell us">
          <ul className={`${card} list-disc space-y-2 pl-9 text-sm leading-6 text-slate-600`}>
            <li><b className="font-medium text-slate-900">Whether a CRO or lab partner is already in place.</b> A registration often follows vendor selection. These are signals of program activity, not open bids.</li>
            <li><b className="font-medium text-slate-900">Country mix.</b> Site countries come from the registry and many new entries list few or no sites yet, so the footprint can change.</li>
            <li><b className="font-medium text-slate-900">Patient-selection marker.</b> The screen looks for a named marker in the title and conditions only. The protocol is the real test.</li>
            <li><b className="font-medium text-slate-900">Modality where the registry is silent.</b> Leads marked "confirm the modality" were classified from the intervention type because the entry gives a compound code without its class.</li>
          </ul>
        </Section>
        <Section title="Not in this issue yet" sub="Needs sources or history not connected here">
          <ul className={`${card} list-disc space-y-2 pl-9 text-sm leading-6 text-slate-600`}>
            <li><b className="font-medium text-slate-900">Status changes on watched programs.</b> Earlier leads that started recruiting, added sites or stopped.</li>
            <li><b className="font-medium text-slate-900">Company signals.</b> Financings, partnerships and leadership changes at sponsors on the lead list.</li>
            <li><b className="font-medium text-slate-900">Calendar.</b> Congress deadlines and regulatory dates in oncology, rare disease and cell and gene therapy.</li>
            <li><b className="font-medium text-slate-900">Outcome tracking.</b> Which leads were contacted and what happened, so the fit rules can be tested against results.</li>
          </ul>
        </Section>
      </div>

      <section className="mt-12 border-t border-slate-900/[0.08] pt-5 text-xs leading-5 text-slate-500">
        <p className="font-mono text-slate-600">Notes and sources</p>
        <ul className="mt-2 max-w-[110ch] list-disc space-y-1 pl-4">
          <li>Trial data: ClinicalTrials.gov API, every interventional study first posted from {day(run.week_start)} to {day(run.week_end)} with at least one U.S. site, or FDA-regulated with no sites listed yet; pulled {day(run.pulled_at)}. {n0(run.registrations_total)} U.S. studies were read, so this is a complete census of the week, not a keyword sample. Refreshed every morning and closed out on Monday. Registrations with no U.S. site are on the Outside the U.S. tab.</li>
          <li>Modality is assigned by the same classifier as the Trials page: intervention type and MeSH terms first, drug names and descriptions second. Studies outside the nine modalities are counted but not listed.</li>
          <li>Fit and caution signals: "Precision for Medicine: Target Therapeutic Areas and Modalities", compiled from the Precision for Medicine Knowledge Lake (Processed by V2). That document states the records show focus and fit signals and are not a formally approved targeting list. Figures quoted from it (137 cell therapy projects, 68% rare) are internal.</li>
          <li>The screen is rule-based, not hand-reviewed. Non-industry and investigator-initiated sponsors are set aside across all modalities; the document names that caution for large molecules specifically, so this is a stricter filter than the source. Trials with half or more of their listed sites in APAC, Eastern Europe or LATAM are held for caution.</li>
          <li>Enrollment is planned enrollment as registered. Program descriptions are the registry's brief titles.</li>
        </ul>
      </section>
    </div>
  );
}

function gradeRank(g: string | null) {
  return /^Perfect/.test(g ?? '') ? 0 : /On profile|Good/.test(g ?? '') ? 1 : 2;
}

function Fig({ l, v, d, gold }: { l: string; v: string; d: string; gold?: boolean }) {
  return (
    <div className="border-slate-900/[0.08] py-4 pr-4 [&:nth-child(n+2)]:sm:border-l [&:nth-child(n+2)]:sm:pl-4">
      <div className="truncate text-[13px] text-slate-600">{l}</div>
      <div className="my-2 text-[32px] font-medium leading-none tracking-[-0.02em] tabular-nums" style={{ color: gold ? GOLD : undefined }}>{v}</div>
      <div className="truncate font-mono text-xs text-slate-500">{d}</div>
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return <section className="mt-12"><h3 className="text-lg font-medium text-slate-900">{title}</h3><p className="mt-1 max-w-[76ch] text-sm text-slate-600">{sub}</p>{children}</section>;
}

function Matrix({ trials, history, week }: { trials: Trial[]; history: Brief['history']; week: string }) {
  const [tip, setTip] = useState<{ t: Trial; x: number; y: number } | null>(null);
  // Trailing average of earlier stored weeks, shown once there is history.
  const trailing = useMemo(() => {
    const earlier = [...new Set(history.map((h) => h.week_start))].filter((w) => w < week).sort().slice(-4);
    if (!earlier.length) return null;
    return Object.fromEntries(MODS.map(([k]) => [k, history.filter((h) => h.modality === k && earlier.includes(h.week_start)).reduce((a, h) => a + h.n, 0) / earlier.length]));
  }, [history, week]);
  const cls = { lead: '', caution: 'shadow-[inset_0_0_0_2px_#a27c08]', aside: 'bg-slate-300' };

  return (
    <div className={`${card} relative`}>
      <div className="hidden grid-cols-[240px_minmax(0,1fr)_44px_44px_44px] gap-4 pb-2 text-xs text-slate-500 md:grid">
        <span>Modality record</span><span>Trials first posted in the week{trailing ? ' · trailing 4-week average in brackets' : ''}</span><span className="text-right">Fit</span><span className="text-right">Held</span><span className="text-right">Aside</span>
      </div>
      {MODS.map(([k, name]) => {
        const rows = trials.filter((t) => t.modality === k).sort((a, b) => RANK[a.disposition] - RANK[b.disposition]);
        const c = (d: Trial['disposition']) => rows.filter((t) => t.disposition === d).length;
        return (
          <div key={k} className="grid grid-cols-[minmax(0,1fr)_32px_32px_32px] items-center gap-x-2 gap-y-2 border-t border-slate-900/[0.05] py-3 md:grid-cols-[240px_minmax(0,1fr)_44px_44px_44px] md:gap-x-4">
            <div className="truncate text-sm text-slate-900">{name}{trailing && <span className="ml-2 font-mono text-xs text-slate-400">[{trailing[k].toFixed(1)}]</span>}</div>
            <div className="col-span-4 row-start-2 flex flex-wrap gap-1 md:col-span-1 md:row-start-auto">
              {rows.length ? rows.map((t) => (
                <a key={t.nct_id} href={url(t)} target="_blank" rel="noreferrer" aria-label={`${t.sponsor_name}, ${phase(t.phase)}, ${WORD[t.disposition]}`}
                  onPointerEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTip({ t, x: r.left + r.width / 2, y: r.top }); }}
                  onFocus={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTip({ t, x: r.left + r.width / 2, y: r.top }); }}
                  onPointerLeave={() => setTip(null)} onBlur={() => setTip(null)}
                  className={`block h-4 w-4 rounded-[3px] hover:outline hover:outline-2 hover:outline-offset-1 hover:outline-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700 ${cls[t.disposition]}`}
                  style={t.disposition === 'lead' ? { background: GOLD } : undefined} />
              )) : <span className="font-mono text-xs text-slate-400">None this week</span>}
            </div>
            {(['lead', 'caution', 'aside'] as const).map((d) => <div key={d} className={`text-right font-mono text-[13px] ${c(d) === 0 ? 'text-slate-300' : d === 'lead' ? 'text-slate-900' : 'text-slate-500'}`}>{c(d)}</div>)}
          </div>
        );
      })}
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-slate-600">
        <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm" style={{ background: GOLD }} />Fits the profile</span>
        <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm shadow-[inset_0_0_0_2px_#a27c08]" />Held for caution</span>
        <span className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-sm bg-slate-300" />Set aside</span>
        <span>One square is one trial</span>
      </div>
      {tip && (
        <div className="pointer-events-none fixed z-50 max-w-[300px] -translate-x-1/2 -translate-y-full rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-xs shadow-lg" style={{ left: tip.x, top: tip.y - 8 }}>
          <b className="block text-[13px] font-medium text-slate-900">{tip.t.sponsor_name}</b>
          <span className="text-slate-700">{tip.t.study_title}</span><br />
          <span className="font-mono text-slate-500">{tip.t.nct_id} · {phase(tip.t.phase)}{tip.t.enrollment !== null ? ` · n=${tip.t.enrollment}` : ''} · {WORD[tip.t.disposition]}</span>
        </div>
      )}
    </div>
  );
}

// Angles: the three modalities with the most leads this week, each tied to
// its trials and the capability the modality record names.
function Angles({ leads }: { leads: Trial[] }) {
  const groups = MODS.map(([k]) => ({ k, t: leads.filter((l) => l.modality === k) })).filter((g) => g.t.length).sort((a, b) => b.t.length - a.t.length).slice(0, 3);
  if (!groups.length) return <p className="text-sm text-slate-500">No leads this week to build angles from.</p>;
  return (
    <>
      {groups.map(({ k, t }) => {
        const sponsors = [...new Set(t.map((x) => x.sponsor_name))];
        const late = t.filter((x) => /PHASE3/.test(x.phase ?? '')).length, rare = t.filter((x) => x.rare_disease).length;
        const named = sponsors.slice(0, 3).join(', ') + (sponsors.length > 3 ? ` and ${sponsors.length - 3} more` : '');
        return (
          <div key={k} className="border-t border-slate-900/[0.05] py-4 first:border-0 first:pt-0 last:pb-0">
            <b className="block text-[15px] font-medium text-slate-900">{MOD_NAME[k]}: {t.length} new program{t.length === 1 ? '' : 's'} this week</b>
            <p className="mt-1 max-w-[80ch] text-sm leading-6 text-slate-600">
              {named} posted {t.length === 1 ? 'a trial' : 'trials'} here{late ? `, ${late} of them Phase 3` : ''}{rare ? `, ${rare} in a rare indication` : ''}. {CAPABILITY[k]} A short piece on that capability, using these programs as unnamed examples, speaks directly to this week's sponsors.
            </p>
          </div>
        );
      })}
    </>
  );
}

function AlsoThisWeek({ x, onNavigate }: { x: Extras; onNavigate?: (p: PageKey) => void }) {
  const items: [string, number, string, PageKey][] = [
    ['Status changes on U.S. studies', x.status_changes, 'Recruitment opened or closed, completion dates moved, U.S. sites added', 'signals'],
    ['Announced, not yet registered', x.announced, 'U.S. IND clearances, first dosings and trial starts from releases and filings', 'signals'],
    ['Outside the U.S.', x.ous_registrations, 'New registrations in the nine modalities with no U.S. site, kept separate', 'ous'],
  ];
  return (
    <section className="mt-12">
      <h3 className="text-lg font-medium text-slate-900">Also this week</h3>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {items.map(([label, n, sub, page]) => (
          <button key={label} onClick={() => onNavigate?.(page)} className="rounded-2xl border border-slate-900/[0.08] bg-white p-5 text-left hover:border-slate-900/20">
            <div className="text-[13px] text-slate-600">{label}</div>
            <div className="my-2 text-[28px] font-medium leading-none tabular-nums text-slate-900">{n0(n)}</div>
            <div className="text-xs leading-5 text-slate-500">{sub}</div>
          </button>
        ))}
      </div>
    </section>
  );
}
