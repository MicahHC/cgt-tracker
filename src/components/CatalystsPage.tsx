import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PFM_MODALITIES, phaseLabel, statusLabel } from '../lib/trials';

// Upcoming catalysts, from ClinicalTrials.gov: primary completions of active
// studies (the readout that comes before the next study) and planned starts of
// studies not yet recruiting, in the next 12 months. Latest complete snapshot,
// nine PFM modalities, studies with a U.S. site. Dates are as registered.

type Event = {
  kind: 'completion' | 'start'; date: string; nct_id: string; study_title: string; sponsor_name: string; sponsor_class: string | null;
  modality: string; phase: string | null; status: string; area: string | null; rare: boolean; source_url: string | null;
};

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KIND = { completion: 'Primary completion', start: 'Planned start' };
const PHASES: [string, string[]][] = [
  ['Phase 1', ['EARLY_PHASE1', 'PHASE1', 'PHASE1, PHASE2']], ['Phase 2', ['PHASE2', 'PHASE2, PHASE3']], ['Phase 3', ['PHASE3']], ['Phase 4', ['PHASE4']],
];

export function CatalystsPage() {
  const [events, setEvents] = useState<Event[] | null>(null);
  const [week, setWeek] = useState('');
  const [today, setToday] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [horizon, setHorizon] = useState<3 | 6 | 12>(6);
  const [kind, setKind] = useState<'all' | Event['kind']>('all');
  const [modality, setModality] = useState('all');
  const [phase, setPhase] = useState('all');
  const [industry, setIndustry] = useState(true);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(150);

  useEffect(() => {
    supabase.rpc('trial_catalysts').then(({ data, error: e }) => {
      if (e) { setError(e.message); return; }
      setEvents(data.events as Event[]);
      setWeek(data.snapshot_week);
      setToday(data.today);
    });
  }, []);

  const filtered = useMemo(() => {
    if (!events || !today) return [];
    const [y, m, d] = today.split('-').map(Number);
    const end = new Date(Date.UTC(y, m - 1 + horizon, d)).toISOString().slice(0, 10);
    const q = search.trim().toLowerCase();
    const phases = PHASES.find(([p]) => p === phase)?.[1];
    return events.filter((e) =>
      e.date < end &&
      (kind === 'all' || e.kind === kind) &&
      (modality === 'all' || e.modality === modality) &&
      (!phases || phases.includes(e.phase ?? '')) &&
      (!industry || e.sponsor_class === 'INDUSTRY') &&
      (!q || `${e.sponsor_name} ${e.study_title} ${e.nct_id}`.toLowerCase().includes(q)));
  }, [events, today, horizon, kind, modality, phase, industry, search]);

  useEffect(() => setLimit(150), [horizon, kind, modality, phase, industry, search]);

  const months = useMemo(() => {
    const groups: { key: string; label: string; items: Event[] }[] = [];
    for (const e of filtered.slice(0, limit)) {
      const key = e.date.slice(0, 7);
      const last = groups[groups.length - 1];
      if (last?.key === key) last.items.push(e);
      else groups.push({ key, label: `${MON[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`, items: [e] });
    }
    return groups;
  }, [filtered, limit]);

  if (error) return <p className="text-sm text-red-800">Catalysts could not load: {error}</p>;
  if (!events) return <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading catalysts</div>;

  const completions = filtered.filter((e) => e.kind === 'completion').length;
  const starts = filtered.length - completions;
  const late = filtered.filter((e) => e.phase === 'PHASE3' || e.phase === 'PHASE2, PHASE3').length;

  return (
    <div className="space-y-6">
      <header>
        <p className="font-mono text-xs text-slate-500">Registry snapshot {week} · studies with a U.S. site in the nine PFM modalities</p>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Upcoming catalysts</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          Trial events in the next {horizon} months: {completions.toLocaleString()} primary completions and {starts.toLocaleString()} planned starts{industry ? ' from industry sponsors' : ''}, {late.toLocaleString()} of them Phase 3 or Phase 2/3. A primary completion is when results come in and the sponsor plans its next study.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-900/[0.08] bg-white p-3">
        <div role="tablist" aria-label="Horizon" className="inline-flex rounded-lg border border-slate-900/10 p-0.5 text-sm">
          {([3, 6, 12] as const).map((h) => (
            <button key={h} role="tab" aria-selected={horizon === h} onClick={() => setHorizon(h)}
              className={`rounded-md px-3 py-1 ${horizon === h ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}>{h} months</button>
          ))}
        </div>
        <select id="catalyst-kind" aria-label="Event" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="all">All events</option><option value="completion">Primary completions</option><option value="start">Planned starts</option>
        </select>
        <select id="catalyst-modality" aria-label="Modality" value={modality} onChange={(e) => setModality(e.target.value)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="all">All nine modalities</option>
          {PFM_MODALITIES.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select id="catalyst-phase" aria-label="Phase" value={phase} onChange={(e) => setPhase(e.target.value)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="all">All phases</option>
          {PHASES.map(([p]) => <option key={p} value={p}>{p}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={industry} onChange={(e) => setIndustry(e.target.checked)} />Industry sponsors only</label>
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input id="catalyst-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search sponsor or study"
            className="w-full rounded-lg border border-slate-900/10 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none" />
        </div>
      </div>

      {months.length === 0 && <p className="rounded-xl border border-slate-900/[0.08] bg-white p-6 text-sm text-slate-500">No trial events match these filters.</p>}
      {months.map((g) => (
        <section key={g.key}>
          <h2 className="mb-2 flex items-baseline gap-3 text-base font-medium text-slate-900">{g.label}<span className="font-mono text-xs font-normal text-slate-500">{filtered.filter((e) => e.date.startsWith(g.key)).length} events</span></h2>
          <ul className="divide-y divide-slate-900/[0.05] rounded-xl border border-slate-900/[0.08] bg-white">
            {g.items.map((e) => (
              <li key={`${e.kind}-${e.nct_id}`} className="grid gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[96px_minmax(0,1fr)_200px]">
                <div className="font-mono text-xs text-slate-500">{Number(e.date.slice(8, 10))} {MON[Number(e.date.slice(5, 7)) - 1].slice(0, 3)}<div className={e.kind === 'completion' ? 'text-teal-800' : 'text-amber-800'}>{KIND[e.kind]}</div></div>
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">{e.sponsor_name}</div>
                  <div className="text-slate-600">{e.study_title}</div>
                </div>
                <div className="text-xs leading-5 text-slate-500">
                  {e.modality}<br />{phaseLabel(e.phase)} · {statusLabel(e.status)}{e.rare ? ' · rare' : ''}<br />
                  <a href={e.source_url ?? `https://clinicaltrials.gov/study/${e.nct_id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono hover:text-teal-800">{e.nct_id}<ExternalLink className="h-3 w-3" /></a>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {filtered.length > limit && (
        <div className="text-center"><button onClick={() => setLimit((l) => l + 150)} className="text-sm text-teal-800 hover:text-teal-900">Show more ({(filtered.length - limit).toLocaleString()} left)</button></div>
      )}
      <p className="text-xs leading-5 text-slate-500">
        Source: ClinicalTrials.gov, registry snapshot {week}. Primary completions are active studies whose registered primary completion date falls in the window; planned starts are studies not yet recruiting with a registered start date in the window. Sponsors often update these dates late, so treat them as a planning window.
      </p>
    </div>
  );
}
