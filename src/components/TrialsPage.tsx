import { useEffect, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, ExternalLink, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Trial = { nct_id: string; study_title: string; sponsor_name: string; asset_name: string; modality: string; modality_detail: string | null; therapeutic_area: string; therapeutic_area_group: string | null; oncology_type: string | null; rare_disease: boolean; phase: string; overall_status: string; source_url: string };
type Run = { snapshot_week: string; status: 'running' | 'succeeded' | 'partial' | 'failed'; coverage_status: 'complete' | 'partial' | 'unknown'; studies_stored: number; error: string; completed_at: string | null };

const PAGE_SIZE = 50;
// The nine PFM modality records, then studies outside them.
const MODALITIES = ['Cell therapy', 'AAV & viral vector gene therapy', 'Radiopharmaceutical', 'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'mAb & large-molecule biologic', 'Small molecule targeted therapy', 'Biosimilar', 'Peptide & oligonucleotide', 'Other drug (outside PFM modalities)', 'Non-drug intervention (outside PFM)', 'Unclassified - review required'];
const AREAS = ['Oncology', 'Autoimmune, inflammation & respiratory', 'Neurology & muscle', 'Cardiovascular', 'Obesity & diabetes', 'Infectious disease', 'Other'];
const PHASES = ['EARLY_PHASE1', 'PHASE1', 'PHASE1, PHASE2', 'PHASE2', 'PHASE2, PHASE3', 'PHASE3', 'PHASE4', 'NA'];
const STATUSES = ['RECRUITING', 'NOT_YET_RECRUITING', 'ENROLLING_BY_INVITATION', 'ACTIVE_NOT_RECRUITING', 'COMPLETED'];
const label = (value: string) => value ? value.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : 'Not reported';

export function TrialsPage() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [rows, setRows] = useState<Trial[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const [modality, setModality] = useState('');
  const [phase, setPhase] = useState('');
  const [status, setStatus] = useState('');
  const [area, setArea] = useState('');
  const [rareOnly, setRareOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase.from('cgt_market_snapshot_runs').select('snapshot_week, status, coverage_status, studies_stored, error, completed_at')
      .order('snapshot_week', { ascending: false }).limit(10)
      .then(({ data, error: runError }) => { if (runError) setError(runError.message); setRuns((data ?? []) as Run[]); });
  }, []);

  const shown = runs.find((run) => run.status === 'succeeded' || run.status === 'partial');
  const latest = runs[0];

  useEffect(() => { setPage(0); }, [query, modality, phase, status, area, rareOnly]);

  useEffect(() => {
    if (!shown) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      let request = supabase.from('cgt_trial_market_snapshots')
        .select('nct_id, study_title, sponsor_name, asset_name, modality, modality_detail, therapeutic_area, therapeutic_area_group, oncology_type, rare_disease, phase, overall_status, source_url', { count: 'exact' })
        .eq('snapshot_week', shown.snapshot_week);
      if (modality) request = request.eq('modality', modality);
      if (phase) request = request.eq('phase', phase);
      if (status) request = request.eq('overall_status', status);
      if (area) request = request.contains('therapeutic_area_groups', [area]);
      if (rareOnly) request = request.eq('rare_disease', true);
      const term = query.trim().replace(/[,()%]/g, ' ');
      if (term) request = request.or(`study_title.ilike.%${term}%,sponsor_name.ilike.%${term}%,therapeutic_area.ilike.%${term}%,nct_id.ilike.%${term}%`);
      const { data, count, error: rowError } = await request.order('nct_id').range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (cancelled) return;
      if (rowError) setError(rowError.message);
      setRows((data ?? []) as Trial[]);
      setTotal(count ?? 0);
      setLoading(false);
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [shown, page, query, modality, phase, status, area, rareOnly]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return <div className="space-y-6">
    <header>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Trials</h1>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">U.S. ClinicalTrials.gov studies captured by the weekly registry snapshot. A registry record is an observed study, not a commercialization forecast or a buyer-demand signal.</p>
    </header>

    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}

    {shown ? <section className="grid gap-4 sm:grid-cols-3">
      <Stat title="Snapshot week" value={shown.snapshot_week} note={shown.completed_at ? `Completed ${new Date(shown.completed_at).toLocaleDateString()}` : ''} />
      <Stat title="Studies captured" value={shown.studies_stored.toLocaleString()} note="Unique NCT IDs" />
      <Stat title="Coverage" value={shown.coverage_status === 'complete' ? 'Complete' : 'Partial'} note={shown.coverage_status === 'complete' ? 'Every registry query fully paged' : 'Not every matching study was captured'} warn={shown.coverage_status !== 'complete'} />
    </section> : !error && <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-600">No completed registry snapshot yet.</div>}

    {shown && (shown.coverage_status !== 'complete' || (latest && latest.snapshot_week !== shown.snapshot_week)) && <div role="status" className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        {shown.coverage_status !== 'complete' && <p>This snapshot is partial{shown.error ? `: ${shown.error}` : ''}. Counts below are a floor, not the full market.</p>}
        {latest && latest.snapshot_week !== shown.snapshot_week && <p>The latest run ({latest.snapshot_week}) is {latest.status}; showing {shown.snapshot_week} instead.</p>}
      </div>
    </div>}

    {shown && <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap gap-3 border-b border-slate-200 p-4">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Search trials</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, sponsor, condition or NCT ID" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500" />
        </label>
        <Filter label="Modality" value={modality} onChange={setModality} options={MODALITIES} />
        <Filter label="Phase" value={phase} onChange={setPhase} options={PHASES} />
        <Filter label="Status" value={status} onChange={setStatus} options={STATUSES} />
        <Filter label="Area" value={area} onChange={setArea} options={AREAS} />
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={rareOnly} onChange={(e) => setRareOnly(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-teal-600" />Rare / genetic only</label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr><th className="px-4 py-3">Study</th><th className="px-4 py-3">Sponsor</th><th className="px-4 py-3">Modality</th><th className="px-4 py-3">Phase</th><th className="px-4 py-3">Status</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">Loading…</td></tr>
              : rows.length === 0 ? <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">No studies match these filters.</td></tr>
              : rows.map((trial) => <tr key={trial.nct_id} className="align-top">
                <td className="max-w-md px-4 py-3">
                  <a className="font-medium text-teal-700 hover:underline" href={trial.source_url} target="_blank" rel="noreferrer">{trial.study_title || trial.nct_id} <ExternalLink className="inline h-3 w-3" /></a>
                  <div className="mt-1 text-xs text-slate-500">{trial.nct_id} · {trial.therapeutic_area_group ?? 'Area not classified'}{trial.oncology_type ? ` (${trial.oncology_type.toLowerCase()})` : ''}{trial.rare_disease ? ' · rare / genetic' : ''} · {trial.therapeutic_area || 'Condition not reported'}</div>
                </td>
                <td className="px-4 py-3 text-slate-700">{trial.sponsor_name || 'Not reported'}</td>
                <td className="px-4 py-3">{trial.modality?.startsWith('Unclassified') ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">Needs review</span> : <span className="text-slate-700">{trial.modality || 'Not reported'}{trial.modality_detail && <span className="block text-xs text-slate-500">{trial.modality_detail}</span>}</span>}</td>
                <td className="px-4 py-3 text-slate-700">{trial.phase ? trial.phase.replace(/_/g, ' ').replace(/PHASE/g, 'Phase ').replace(/\s+/g, ' ').trim() : 'Not reported'}</td>
                <td className="px-4 py-3 text-slate-700">{label(trial.overall_status)}</td>
              </tr>)}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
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

function Stat({ title, value, note, warn }: { title: string; value: string; note: string; warn?: boolean }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">{title}</div>
    <div className={`mt-2 text-2xl font-semibold tracking-tight ${warn ? 'text-amber-700' : 'text-slate-950'}`}>{value}</div>
    {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
  </div>;
}

function Filter({ label: name, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[] }) {
  return <label className="text-sm">
    <span className="sr-only">{name}</span>
    <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-8 text-sm text-slate-700 focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500">
      <option value="">{{ Modality: 'All modalities', Phase: 'All phases', Status: 'All statuses', Area: 'All therapeutic areas' }[name] ?? `All ${name.toLowerCase()}`}</option>
      {options.map((option) => <option key={option} value={option}>{name === 'Modality' || name === 'Area' ? option : label(option)}</option>)}
    </select>
  </label>;
}
