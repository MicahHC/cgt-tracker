import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, ExternalLink, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { SourceTag } from './ui/Badge';
import { TrialStartsChart } from './charts/TrialStartsChart';
import { RingStat } from './charts/RingStat';
import { chartTheme, rgba } from './charts/chartTheme';
import { PipelineGrid, type PipelineCell, type PipelineSelection } from './charts/PipelineGrid';
import { ACTIVE, ACTIVE_STATUSES, ALL_PFM, PFM_MODALITY_ORDER, PHASE_GROUPS, phasesFor, readTrialLinkParams, clearTrialLinkParams } from '../lib/trialFilters';

type Trial = { nct_id: string; study_title: string; sponsor_name: string; asset_name: string; modality: string; modality_detail: string | null; therapeutic_area: string; therapeutic_area_group: string | null; oncology_type: string | null; rare_disease: boolean; phase: string; overall_status: string; study_start_date: string | null; source_url: string };
type Run = { snapshot_week: string; status: 'running' | 'succeeded' | 'partial' | 'failed'; coverage_status: 'complete' | 'partial' | 'unknown'; studies_stored: number; error: string; completed_at: string | null };

const PAGE_SIZE = 50;
// The nine PFM modality records, then studies outside them.
const MODALITIES = ['Cell therapy', 'AAV & viral vector gene therapy', 'Radiopharmaceutical', 'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'mAb & large-molecule biologic', 'Small molecule targeted therapy', 'Biosimilar', 'Peptide & oligonucleotide', 'Other drug (outside PFM modalities)', 'Non-drug intervention (outside PFM)', 'Unclassified - review required'];
const OUTSIDE = ['Other drug (outside PFM modalities)', 'Non-drug intervention (outside PFM)', 'Unclassified - review required'];
const AREAS = ['Oncology', 'Autoimmune, inflammation & respiratory', 'Neurology & muscle', 'Cardiovascular', 'Obesity & diabetes', 'Infectious disease', 'Other'];
// Phase filter uses the same groups as the pipeline grid.
const PHASES = PHASE_GROUPS.map((g) => g.label);
const STATUSES = [ACTIVE, 'RECRUITING', 'NOT_YET_RECRUITING', 'ENROLLING_BY_INVITATION', 'ACTIVE_NOT_RECRUITING', 'COMPLETED'];
// Sortable columns map to database columns, so sorting covers every study, not just the page on screen.
type SortKey = 'study_title' | 'sponsor_name' | 'modality' | 'phase' | 'overall_status' | 'study_start_date';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const startLabel = (d: string | null) => { if (!d) return 'Not reported'; const [y, m] = d.split('-'); return `${MONTHS[Number(m) - 1]} ${y}`; };
const label = (value: string) => value ? value.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : 'Not reported';

export function TrialsPage() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [rows, setRows] = useState<Trial[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  // A selection from the Market Intelligence grid arrives in the address bar.
  const [link] = useState(readTrialLinkParams);
  const [modality, setModality] = useState(link.modality);
  const [phase, setPhase] = useState(link.phase);
  const [status, setStatus] = useState(link.status);
  const [pipeline, setPipeline] = useState<{ cells: PipelineCell[]; total: number } | null>(null);
  const [area, setArea] = useState('');
  const [rareOnly, setRareOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mix, setMix] = useState<{ modality: string; count: number }[]>([]);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'study_start_date', asc: false });
  const toggleSort = (key: SortKey) => setSort((cur) => cur.key === key ? { key, asc: !cur.asc } : { key, asc: key !== 'study_start_date' });

  useEffect(() => {
    supabase.from('cgt_market_snapshot_runs').select('snapshot_week, status, coverage_status, studies_stored, error, completed_at')
      .order('snapshot_week', { ascending: false }).limit(10)
      .then(({ data, error: runError }) => { if (runError) setError(runError.message); setRuns((data ?? []) as Run[]); });
  }, []);

  useEffect(() => {
    supabase.rpc('trial_market_summary').then(({ data }) => {
      const d = data as { pipeline: PipelineCell[]; active_total: number } | null;
      if (d) setPipeline({ cells: d.pipeline, total: d.active_total });
    });
  }, []);

  useEffect(() => {
    clearTrialLinkParams();
    if (link.modality || link.phase || link.status) setTimeout(() => document.getElementById('trial-list')?.scrollIntoView({ behavior: 'smooth' }), 600);
  }, [link]);

  // A grid cell selects active studies of one modality and phase group.
  const gridSelection: PipelineSelection | undefined = status === ACTIVE && (modality === ALL_PFM || PFM_MODALITY_ORDER.includes(modality)) ? { modality: modality === ALL_PFM ? null : modality, phase: phase || null } : undefined;
  const selectFromGrid = (sel: PipelineSelection) => {
    const cleared = !sel.modality && !sel.phase;
    setModality(cleared ? '' : sel.modality ?? ALL_PFM);
    setPhase(sel.phase ?? '');
    setStatus(cleared ? '' : ACTIVE);
    if (!cleared) setTimeout(() => document.getElementById('trial-list')?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const shown = runs.find((run) => run.status === 'succeeded' || run.status === 'partial');
  const latest = runs[0];

  useEffect(() => { setPage(0); }, [query, modality, phase, status, area, rareOnly, sort]);

  // Modality mix for the snapshot (respecting area and rare filters), from
  // count-only queries so no rows are transferred.
  useEffect(() => {
    if (!shown) return;
    let cancelled = false;
    Promise.all(MODALITIES.map(async (m) => {
      let q = supabase.from('cgt_trial_market_snapshots').select('nct_id', { count: 'exact', head: true }).eq('snapshot_week', shown.snapshot_week).eq('modality', m);
      if (area) q = q.contains('therapeutic_area_groups', [area]);
      if (rareOnly) q = q.eq('rare_disease', true);
      const { count } = await q;
      return { modality: m, count: count ?? 0 };
    })).then((result) => { if (!cancelled) setMix(result); });
    return () => { cancelled = true; };
  }, [shown, area, rareOnly]);

  useEffect(() => {
    if (!shown) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      let request = supabase.from('cgt_trial_market_snapshots')
        .select('nct_id, study_title, sponsor_name, asset_name, modality, modality_detail, therapeutic_area, therapeutic_area_group, oncology_type, rare_disease, phase, overall_status, study_start_date, source_url', { count: 'exact' })
        .eq('snapshot_week', shown.snapshot_week);
      if (modality === ALL_PFM) request = request.in('modality', PFM_MODALITY_ORDER);
      else if (modality) request = request.eq('modality', modality);
      if (phase) request = request.in('phase', phasesFor(phase));
      if (status === ACTIVE) request = request.in('overall_status', ACTIVE_STATUSES);
      else if (status) request = request.eq('overall_status', status);
      if (area) request = request.contains('therapeutic_area_groups', [area]);
      if (rareOnly) request = request.eq('rare_disease', true);
      const term = query.trim().replace(/[,()%]/g, ' ');
      if (term) request = request.or(`study_title.ilike.%${term}%,sponsor_name.ilike.%${term}%,therapeutic_area.ilike.%${term}%,nct_id.ilike.%${term}%`);
      const { data, count, error: rowError } = await request.order(sort.key, { ascending: sort.asc, nullsFirst: false }).order('nct_id').range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (cancelled) return;
      if (rowError) setError(rowError.message);
      setRows((data ?? []) as Trial[]);
      setTotal(count ?? 0);
      setLoading(false);
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [shown, page, query, modality, phase, status, area, rareOnly, sort]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const inScope = mix.filter((m) => !OUTSIDE.includes(m.modality));
  const outside = mix.filter((m) => OUTSIDE.includes(m.modality));
  const mixMax = Math.max(...inScope.map((m) => m.count), 1);
  const inScopeTotal = inScope.reduce((n, m) => n + m.count, 0);

  return <div className="space-y-8">
    <header>
      {shown && <div className="font-mono text-xs text-slate-500">ClinicalTrials.gov · {shown.snapshot_week}{shown.completed_at ? ` · captured ${new Date(shown.completed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}</div>}
      <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Trials</h1>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">U.S. registry studies, classified against the PFM modality and therapeutic-area brief. A registry record is an observed study, not a commercialization forecast or a buyer-demand signal</p>
      {shown && <a href="#trial-list" className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-teal-800 px-4 text-sm font-medium text-white transition-colors hover:bg-teal-900">Browse all {shown.studies_stored.toLocaleString()} studies <ArrowDown className="h-4 w-4" strokeWidth={1.5} /></a>}
    </header>

    {error && <div role="alert" className="rounded-lg border border-red-700/20 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
    {!shown && !error && <div className="rounded-2xl border border-slate-900/[0.08] bg-white p-6 text-sm text-slate-600">No completed registry snapshot yet</div>}

    {shown && pipeline && <section className="chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6 sm:p-8">
      <PipelineGrid cells={pipeline.cells} total={pipeline.total} selected={gridSelection} onSelect={selectFromGrid} actionHint="Select a number to list those studies" />
    </section>}

    {shown && <section className="chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6 sm:p-8">
      <TrialStartsChart />
    </section>}

    {shown && <section className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-slate-900">PFM modality mix</h2>
            <p className="mt-1 text-sm text-slate-500">{inScopeTotal.toLocaleString()} studies in the nine PFM modalities{area ? ` · ${area}` : ''}{rareOnly ? ' · rare / genetic' : ''}. Select a bar to filter the table</p>
          </div>
          {modality && <button onClick={() => setModality('')} className="text-sm text-slate-600 transition-colors hover:text-teal-800">Clear selection</button>}
        </div>
        <div className="mt-6 space-y-1">
          {[...inScope].sort((x, y) => y.count - x.count).map((m) => {
            const selected = modality === m.modality;
            return (
              <button key={m.modality} onClick={() => { setModality(selected ? '' : m.modality); if (!selected) document.getElementById('trial-list')?.scrollIntoView({ behavior: 'smooth' }); }} aria-pressed={selected}
                className={`grid h-9 w-full grid-cols-[132px_minmax(0,1fr)_52px] sm:grid-cols-[220px_minmax(0,1fr)_64px] items-center gap-4 rounded-lg px-2 text-left transition-colors hover:bg-slate-50 ${selected ? 'bg-slate-100' : ''}`}>
                <span className={`truncate text-sm ${selected ? 'font-medium text-slate-900' : 'text-slate-700'}`}>{m.modality}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max((m.count / mixMax) * 100, m.count ? 1 : 0)}%`, ...barFill(selected || !modality, m.modality) }} />
                </span>
                <span className="text-right font-mono text-sm tabular-nums text-slate-900">{m.count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
        {outside.length > 0 && <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-900/[0.06] px-2 pt-4 text-xs text-slate-500">
          {outside.map((m) => <button key={m.modality} onClick={() => setModality(modality === m.modality ? '' : m.modality)} className={`transition-colors hover:text-slate-900 ${modality === m.modality ? 'text-slate-900' : ''}`}>{m.modality} <span className="font-mono tabular-nums">{m.count.toLocaleString()}</span></button>)}
        </div>}
      </div>

      <div className="chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6">
        <h2 className="text-base font-medium text-slate-900">Snapshot</h2>
        <div className="mt-5 flex items-center gap-6">
          <RingStat value={inScopeTotal} total={mix.reduce((n, m) => n + m.count, 0)} label="in PFM modalities" />
          <div>
            <div className="kpi-figure font-mono text-4xl tabular-nums tracking-[-0.02em] text-slate-900">{shown.studies_stored.toLocaleString()}</div>
            <div className="mt-1 text-sm text-slate-600">studies captured, {shown.snapshot_week}</div>
          </div>
        </div>
        <dl className="mt-5 divide-y divide-slate-900/[0.06] border-t border-slate-900/[0.06]">
          <div className="flex items-baseline justify-between gap-4 py-3"><dt className="text-sm text-slate-600">Coverage</dt><dd className={`text-right text-sm ${shown.coverage_status === 'complete' ? 'text-slate-900' : 'text-amber-800'}`}>{shown.coverage_status === 'complete' ? 'Complete, every query fully paged' : 'Partial, counts are a floor'}</dd></div>
          <div className="flex items-baseline justify-between gap-4 py-3"><dt className="text-sm text-slate-600">Source</dt><dd><SourceTag href="https://clinicaltrials.gov">ClinicalTrials.gov</SourceTag></dd></div>
        </dl>
      </div>
    </section>}

    {shown && (shown.coverage_status !== 'complete' || (latest && latest.snapshot_week !== shown.snapshot_week)) && <div role="status" className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        {shown.coverage_status !== 'complete' && <p>This snapshot is partial{shown.error ? `: ${shown.error}` : ''}. Counts below are a floor, not the full market.</p>}
        {latest && latest.snapshot_week !== shown.snapshot_week && <p>The latest run ({latest.snapshot_week}) is {latest.status}; showing {shown.snapshot_week} instead.</p>}
      </div>
    </div>}

    {shown && <section id="trial-list" className="scroll-mt-6 rounded-2xl border border-slate-900/[0.08] bg-white">
      <div className="flex flex-wrap gap-3 border-b border-slate-900/[0.08] p-4">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Search trials</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, sponsor, condition or NCT ID" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500" />
        </label>
        <Filter label="Modality" value={modality} onChange={setModality} options={[ALL_PFM, ...MODALITIES]} />
        <Filter label="Phase" value={phase} onChange={setPhase} options={PHASES} />
        <Filter label="Status" value={status} onChange={setStatus} options={STATUSES} />
        <Filter label="Area" value={area} onChange={setArea} options={AREAS} />
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={rareOnly} onChange={(e) => setRareOnly(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-teal-800" />Rare / genetic only</label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/[0.08] px-4 py-3 text-sm">
        <span className="text-slate-600"><span className="font-mono tabular-nums text-slate-900">{total.toLocaleString()}</span> {total === 1 ? 'study' : 'studies'}{status === ACTIVE && (modality || phase) ? ` · active ${[modality === ALL_PFM ? 'PFM modalities' : modality, phase].filter(Boolean).join(', ')}` : ''}</span>
        {(modality || phase || status || area || rareOnly || query) && <button onClick={() => { setModality(''); setPhase(''); setStatus(''); setArea(''); setRareOnly(false); setQuery(''); }} className="text-sm text-slate-600 transition-colors hover:text-teal-800">Clear filters</button>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="border-b border-slate-900/[0.08] text-left text-xs font-medium text-slate-500">
            <tr>
              <SortHeader label="Study" col="study_title" sort={sort} onSort={toggleSort} />
              <SortHeader label="Sponsor" col="sponsor_name" sort={sort} onSort={toggleSort} />
              <SortHeader label="Modality" col="modality" sort={sort} onSort={toggleSort} />
              <SortHeader label="Phase" col="phase" sort={sort} onSort={toggleSort} />
              <SortHeader label="Status" col="overall_status" sort={sort} onSort={toggleSort} />
              <SortHeader label="Start" col="study_start_date" sort={sort} onSort={toggleSort} />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900/[0.06]">
            {loading ? <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">Loading…</td></tr>
              : rows.length === 0 ? <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No studies match these filters.</td></tr>
              : rows.map((trial) => <tr key={trial.nct_id} className="align-top">
                <td className="max-w-md px-4 py-3">
                  <a className="font-medium text-teal-700 hover:underline" href={trial.source_url} target="_blank" rel="noreferrer">{trial.study_title || trial.nct_id} <ExternalLink className="inline h-3 w-3" /></a>
                  <div className="mt-1 text-xs text-slate-500"><span className="font-mono">{trial.nct_id}</span> · {trial.therapeutic_area_group ?? 'Area not classified'}{trial.oncology_type ? ` (${trial.oncology_type.toLowerCase()})` : ''}{trial.rare_disease ? ' · rare / genetic' : ''} · {trial.therapeutic_area || 'Condition not reported'}</div>
                </td>
                <td className="px-4 py-3 text-slate-700">{trial.sponsor_name || 'Not reported'}</td>
                <td className="px-4 py-3">{trial.modality?.startsWith('Unclassified') ? <span className="inline-flex items-center gap-1.5 text-xs text-slate-600"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-amber-500" />Needs review</span> : <span className="text-slate-700">{trial.modality || 'Not reported'}{trial.modality_detail && <span className="block text-xs text-slate-500">{trial.modality_detail}</span>}</span>}</td>
                <td className="px-4 py-3 text-slate-700">{trial.phase ? trial.phase.replace(/_/g, ' ').replace(/PHASE/g, 'Phase ').replace(/\s+/g, ' ').trim() : 'Not reported'}</td>
                <td className="px-4 py-3 text-slate-700">{label(trial.overall_status)}</td>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-slate-600">{startLabel(trial.study_start_date)}</td>
              </tr>)}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-slate-900/[0.08] px-4 py-3 text-sm text-slate-600">
        <span>{total.toLocaleString()} {total === 1 ? 'study' : 'studies'}</span>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded-md border border-slate-300 p-1.5 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
          <span>Page {page + 1} of {pages}</span>
          <button type="button" aria-label="Next page" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="rounded-md border border-slate-300 p-1.5 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
    </section>}
  </div>;
}


// Bars take their family color from the trial starts chart (gold cell & gene,
// blue biologics, ice targeted chemistry), as a gradient with a soft glow.
const FAMILY_OF: Record<string, 'gold' | 'blue' | 'ice'> = {
  'Cell therapy': 'gold', 'AAV & viral vector gene therapy': 'gold',
  'mAb & large-molecule biologic': 'blue', 'Checkpoint inhibitor / IO': 'blue', 'Antibody-drug conjugate': 'blue', 'Biosimilar': 'blue',
  'Small molecule targeted therapy': 'ice', 'Radiopharmaceutical': 'ice', 'Peptide & oligonucleotide': 'ice',
};
function barFill(active: boolean, modality: string) {
  const t = chartTheme();
  if (!active) return { background: t.neutral[1] };
  const c = t[FAMILY_OF[modality] ?? 'gold'][0];
  return { background: `linear-gradient(90deg, ${rgba(c, 0.55)}, ${c})`, boxShadow: t.dark ? `0 0 12px ${rgba(c, 0.4)}` : 'none' };
}

function SortHeader({ label: name, col, sort, onSort }: { label: string; col: SortKey; sort: { key: SortKey; asc: boolean }; onSort: (key: SortKey) => void }) {
  const active = sort.key === col;
  const Icon = !active ? ChevronsUpDown : sort.asc ? ArrowUp : ArrowDown;
  return <th className="px-4 py-3" aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
    <button type="button" onClick={() => onSort(col)} className={`inline-flex items-center gap-1 transition-colors hover:text-slate-900 ${active ? 'text-slate-900' : ''}`}>
      {name}<Icon className={`h-3.5 w-3.5 ${active ? 'text-teal-800' : 'text-slate-400'}`} strokeWidth={1.5} />
    </button>
  </th>;
}

function Filter({ label: name, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[] }) {
  return <label className="text-sm">
    <span className="sr-only">{name}</span>
    <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-8 text-sm text-slate-700 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500">
      <option value="">{{ Modality: 'All modalities', Phase: 'All phases', Status: 'All statuses', Area: 'All therapeutic areas' }[name] ?? `All ${name.toLowerCase()}`}</option>
      {options.map((option) => <option key={option} value={option}>{option === ALL_PFM ? 'All nine PFM modalities' : name === 'Modality' || name === 'Area' || name === 'Phase' ? option : option === ACTIVE ? 'Active (recruiting or ongoing)' : label(option)}</option>)}
    </select>
  </label>;
}
