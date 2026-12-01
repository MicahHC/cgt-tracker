import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, Loader2, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { ACTIVE_STATUSES as ACTIVE, PFM_MODALITIES, monthYear, phaseLabel, statusLabel } from '../lib/trials';

// Companies, built from ClinicalTrials.gov: every industry sponsor with a study
// in the nine PFM modalities in the latest complete snapshot, merged with the
// companies tracked in this tool. Sponsor names are matched on a normalized
// key, so "Novartis" and "Novartis Pharmaceuticals" are one company.

interface Props {
  onOpenAsset: (id: string) => void;
  canEdit?: boolean;
}

type Company = {
  k: string; name: string; company_id: string | null; tracked_assets: number; sponsor_names: string[];
  studies: number; active: number; recruiting: number; not_yet: number; p1: number; p2: number; p3: number;
  starts12: number; due12: number; next_completion: string | null; rare: number; top_modality: string | null; modalities: string[];
};
type Study = {
  nct_id: string; study_title: string; sponsor_name: string; modality: string; phase: string | null; overall_status: string;
  study_start_date: string | null; primary_completion_date: string | null; therapeutic_area_group: string | null; source_url: string | null;
};
type SortKey = 'name' | 'active' | 'recruiting' | 'p1' | 'p2' | 'p3' | 'due12' | 'next_completion' | 'starts12';

const PAGE = 50;

export function Companies({ onOpenAsset }: Props) {
  const [rows, setRows] = useState<Company[] | null>(null);
  const [week, setWeek] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [modality, setModality] = useState('all');
  const [activeOnly, setActiveOnly] = useState(true);
  const [trackedOnly, setTrackedOnly] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'active', dir: -1 });
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc('pfm_companies').then(({ data, error: e }) => {
      if (e) { setError(e.message); return; }
      setRows(data.companies as Company[]);
      setWeek(data.snapshot_week);
    });
  }, []);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (activeOnly && r.active === 0) return false;
      if (trackedOnly && !r.company_id) return false;
      if (modality !== 'all' && !r.modalities.includes(modality)) return false;
      if (q && !`${r.name} ${r.sponsor_names.join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => {
      const { key, dir } = sort;
      if (key === 'name') return dir * a.name.localeCompare(b.name);
      if (key === 'next_completion') return dir * ((a.next_completion ?? '9999') < (b.next_completion ?? '9999') ? -1 : a.next_completion === b.next_completion ? 0 : 1);
      return dir * ((a[key] as number) - (b[key] as number)) || a.name.localeCompare(b.name);
    });
  }, [rows, search, modality, activeOnly, trackedOnly, sort]);

  useEffect(() => setLimit(PAGE), [search, modality, activeOnly, trackedOnly, sort]);

  if (error) return <p className="text-sm text-red-800">Companies could not load: {error}</p>;
  if (!rows) return <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading companies</div>;

  const withActive = rows.filter((r) => r.active > 0).length;
  const sortBy = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'name' || key === 'next_completion' ? 1 : -1 }));
  const th = (key: SortKey, label: string, right = true) => (
    <th className={`px-3 py-3 font-normal ${right ? 'text-right' : 'text-left'}`}>
      <button onClick={() => sortBy(key)} className={`hover:text-slate-900 ${sort.key === key ? 'text-slate-900' : ''}`}>
        {label}{sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );

  return (
    <div className="space-y-6">
      <header>
        <p className="font-mono text-xs text-slate-500">Registry snapshot {week} · industry sponsors in the nine PFM modalities</p>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Companies</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          {withActive.toLocaleString()} companies sponsor active studies with a U.S. site in the nine modalities. Each row counts that company's studies by status and phase, and when their primary completions fall. Select a company to see its studies.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-900/[0.08] bg-white p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input id="company-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search companies"
            className="w-full rounded-lg border border-slate-900/10 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none" />
        </div>
        <select id="company-modality" aria-label="Modality" value={modality} onChange={(e) => setModality(e.target.value)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="all">All nine modalities</option>
          {PFM_MODALITIES.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} />With active studies</label>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={trackedOnly} onChange={(e) => setTrackedOnly(e.target.checked)} />Has tracked assets</label>
        <span className="ml-auto font-mono text-xs text-slate-500">{filtered.length.toLocaleString()} companies</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-900/[0.08] bg-white">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="border-b border-slate-900/[0.08] text-xs text-slate-500">
            <tr>
              {th('name', 'Company', false)}
              {th('active', 'Active')}
              {th('recruiting', 'Recruiting')}
              {th('p1', 'Phase 1')}
              {th('p2', 'Phase 2')}
              {th('p3', 'Phase 3')}
              {th('due12', 'Completing, 12 mo')}
              {th('next_completion', 'Next completion')}
              {th('starts12', 'Starts, 12 mo')}
              <th className="px-3 py-3 text-left font-normal">Main modality</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, limit).map((r) => (
              <Fragment key={r.k}>
                <tr onClick={() => setOpen(open === r.k ? null : r.k)} className="cursor-pointer border-b border-slate-900/[0.05] hover:bg-slate-50">
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2 text-slate-900">
                      {open === r.k ? <ChevronDown className="h-3.5 w-3.5 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                      <span className="font-medium">{r.name}</span>
                    </div>
                    {r.tracked_assets > 0 && <div className="pl-[22px] font-mono text-xs text-slate-500">{r.tracked_assets} tracked asset{r.tracked_assets === 1 ? '' : 's'}</div>}
                  </td>
                  <Num v={r.active} strong />
                  <Num v={r.recruiting} />
                  <Num v={r.p1} />
                  <Num v={r.p2} />
                  <Num v={r.p3} />
                  <Num v={r.due12} />
                  <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-600">{monthYear(r.next_completion)}</td>
                  <Num v={r.starts12} />
                  <td className="px-3 py-2.5 text-xs text-slate-600">{r.top_modality ?? '—'}</td>
                </tr>
                {open === r.k && (
                  <tr className="border-b border-slate-900/[0.05] bg-slate-50/60">
                    <td colSpan={10} className="px-3 py-4"><CompanyDetail company={r} week={week} onOpenAsset={onOpenAsset} /></td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        {filtered.length > limit && (
          <div className="border-t border-slate-900/[0.06] p-3 text-center">
            <button onClick={() => setLimit((l) => l + PAGE)} className="text-sm text-teal-800 hover:text-teal-900">Show {Math.min(PAGE, filtered.length - limit)} more</button>
          </div>
        )}
        {filtered.length === 0 && <p className="p-6 text-sm text-slate-500">No companies match these filters.</p>}
      </div>

      <p className="text-xs leading-5 text-slate-500">
        Source: ClinicalTrials.gov, registry snapshot {week}, industry-sponsored studies with at least one U.S. site, classed into the nine PFM modalities. Active means recruiting, not yet recruiting, enrolling by invitation, or active but not recruiting. Phase counts are active studies; Phase 1 includes Phase 1/2 and Phase 2 includes Phase 2/3. Completion dates are as registered and are often sponsor estimates.
      </p>
    </div>
  );
}

function Num({ v, strong }: { v: number; strong?: boolean }) {
  return <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${v === 0 ? 'text-slate-300' : strong ? 'text-slate-900' : 'text-slate-600'}`}>{v}</td>;
}

function CompanyDetail({ company, week, onOpenAsset }: { company: Company; week: string; onOpenAsset: (id: string) => void }) {
  const [studies, setStudies] = useState<Study[] | null>(null);
  const [assets, setAssets] = useState<{ id: string; asset_name: string; modality: string; phase_regulatory_status: string }[]>([]);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!company.sponsor_names.length) { setStudies([]); }
    else {
      supabase.from('cgt_trial_market_snapshots')
        .select('nct_id, study_title, sponsor_name, modality, phase, overall_status, study_start_date, primary_completion_date, therapeutic_area_group, source_url')
        .eq('snapshot_week', week).eq('sponsor_class', 'INDUSTRY').in('sponsor_name', company.sponsor_names).in('modality', PFM_MODALITIES)
        .order('primary_completion_date', { ascending: true, nullsFirst: false }).limit(500)
        .then(({ data }) => setStudies((data as Study[]) || []));
    }
    if (company.company_id) {
      supabase.from('cgt_assets').select('id, asset_name, modality, phase_regulatory_status').eq('company_id', company.company_id).order('asset_name')
        .then(({ data }) => setAssets(data || []));
    }
  }, [company, week]);

  if (!studies) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading studies</div>;
  const active = studies.filter((s) => ACTIVE.includes(s.overall_status));
  const shown = showAll ? studies : active;

  return (
    <div className="space-y-4">
      {company.sponsor_names.length > 1 && <p className="text-xs text-slate-500">Registered as {company.sponsor_names.join(', ')}</p>}
      {assets.length > 0 && (
        <div>
          <div className="mb-1 text-xs text-slate-500">Tracked assets</div>
          <div className="flex flex-wrap gap-2">
            {assets.map((a) => (
              <button key={a.id} onClick={() => onOpenAsset(a.id)} className="rounded-md border border-slate-900/10 bg-white px-2 py-1 text-left text-xs text-slate-700 hover:border-teal-600 hover:text-teal-800">
                {a.asset_name}{a.modality ? <span className="text-slate-400"> · {a.modality}</span> : null}
              </button>
            ))}
          </div>
        </div>
      )}
      {studies.length === 0 ? (
        <p className="text-sm text-slate-500">No industry-sponsored studies with a U.S. site in the nine modalities in snapshot {week}.</p>
      ) : (
        <div>
          <div className="mb-2 flex items-center gap-3 text-xs text-slate-500">
            <span>{showAll ? `${studies.length} studies` : `${active.length} active studies`}, by primary completion</span>
            {studies.length > active.length && (
              <button onClick={() => setShowAll((v) => !v)} className="text-teal-800 hover:text-teal-900">{showAll ? 'Active only' : `Include ${studies.length - active.length} completed`}</button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-slate-500">
                <tr><th className="py-1 pr-3 font-normal">Study</th><th className="py-1 pr-3 font-normal">Modality</th><th className="py-1 pr-3 font-normal">Phase</th><th className="py-1 pr-3 font-normal">Status</th><th className="py-1 pr-3 font-normal">Start</th><th className="py-1 font-normal">Primary completion</th></tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.nct_id} className="border-t border-slate-900/[0.05] align-top">
                    <td className="py-1.5 pr-3 text-slate-800">
                      <a href={s.source_url ?? `https://clinicaltrials.gov/study/${s.nct_id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-slate-500 hover:text-teal-800">{s.nct_id}<ExternalLink className="h-3 w-3" /></a>
                      <div className="max-w-[460px]">{s.study_title}</div>
                    </td>
                    <td className="py-1.5 pr-3 text-slate-600">{s.modality}</td>
                    <td className="py-1.5 pr-3 text-slate-600">{phaseLabel(s.phase)}</td>
                    <td className="py-1.5 pr-3 text-slate-600">{statusLabel(s.overall_status)}</td>
                    <td className="py-1.5 pr-3 font-mono text-slate-600">{monthYear(s.study_start_date)}</td>
                    <td className="py-1.5 font-mono text-slate-600">{monthYear(s.primary_completion_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
