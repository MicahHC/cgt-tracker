import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { EVENT_LABEL, PFM_MODALITIES, dayLabel } from '../lib/trials';

// Outside the U.S.: kept apart from every U.S. page. New registrations with no
// U.S. site on ClinicalTrials.gov, EU CTIS authorisations, and announcements
// about trials outside the U.S. or that do not say where they run.

type Reg = {
  source: string; trial_id: string; registered_on: string; title: string; sponsor_name: string; industry: boolean; phase: string | null;
  modality: string; countries: string[]; disposition: string | null; grade: string | null; url: string | null;
};
type News = { id: number; source: string; url: string; published_at: string; title: string; company: string | null; event_type: string; modality: string; region: string; region_basis: string | null };
type Data = { today: string; registrations: Reg[]; news: News[] };

const PHASE: Record<string, string> = { EARLY_PHASE1: 'Early Phase 1', PHASE1: 'Phase 1', 'PHASE1, PHASE2': 'Phase 1/2', PHASE2: 'Phase 2', 'PHASE2, PHASE3': 'Phase 2/3', PHASE3: 'Phase 3', PHASE4: 'Phase 4' };
const card = 'rounded-xl border border-slate-900/[0.08] bg-white';

export function OusPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState('all');
  const [modality, setModality] = useState('all');
  const [industry, setIndustry] = useState(true);
  const [unknown, setUnknown] = useState(false);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(100);

  useEffect(() => {
    supabase.rpc('ous_signals').then(({ data: d, error: e }) => { if (e) setError(e.message); else setData(d as Data); });
  }, []);

  const regs = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.registrations.filter((r) => (source === 'all' || r.source === source) && (modality === 'all' || r.modality === modality)
      && (!industry || r.industry) && (!q || `${r.sponsor_name} ${r.title} ${r.trial_id} ${r.countries.join(' ')}`.toLowerCase().includes(q)));
  }, [data, source, modality, industry, search]);
  const news = useMemo(() => (data?.news ?? []).filter((n) => (unknown || n.region === 'OUS') && (modality === 'all' || n.modality === modality)), [data, unknown, modality]);

  if (error) return <p className="text-sm text-red-800">Outside-U.S. data could not load: {error}</p>;
  if (!data) return <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading outside-U.S. data</div>;

  const counts = PFM_MODALITIES.map((m) => [m, regs.filter((r) => r.modality === m).length] as const).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...counts.map(([, n]) => n));
  const countries = Object.entries(regs.flatMap((r) => [...new Set(r.countries)]).reduce<Record<string, number>>((a, c) => ({ ...a, [c]: (a[c] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).slice(0, 8);

  return (
    <div className="space-y-10">
      <header>
        <p className="font-mono text-xs text-slate-500">Outside the U.S. · last 8 weeks · not counted on any U.S. page</p>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Outside the U.S.</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          {regs.length.toLocaleString()} new registrations in the nine modalities with no U.S. site: ClinicalTrials.gov studies run only outside the U.S., and EU trial authorisations from CTIS. A program often starts abroad before it comes to the U.S., so these are early looks at sponsors who may need U.S. partners next.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-900/[0.08] bg-white p-3">
        <select id="ous-source" aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="all">All sources</option><option value="ClinicalTrials.gov">ClinicalTrials.gov, no U.S. site</option><option value="EU CTIS">EU CTIS</option>
        </select>
        <select id="ous-modality" aria-label="Modality" value={modality} onChange={(e) => setModality(e.target.value)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="all">All nine modalities</option>
          {PFM_MODALITIES.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={industry} onChange={(e) => setIndustry(e.target.checked)} />Industry sponsors only</label>
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input id="ous-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search sponsor, study or country" className="w-full rounded-lg border border-slate-900/10 py-2 pl-9 pr-3 text-sm focus:border-teal-600 focus:outline-none" />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={`${card} p-5`}>
          <h2 className="text-base font-medium text-slate-900">By modality</h2>
          <ul className="mt-3 space-y-2">
            {counts.map(([m, n]) => (
              <li key={m} className="grid grid-cols-[minmax(0,1fr)_40px] items-center gap-x-3 text-sm">
                <span className="truncate text-slate-700">{m}</span><span className="text-right font-mono text-slate-900">{n}</span>
                <span className="col-span-2 h-1 rounded bg-slate-100"><i className="block h-full rounded bg-[#a27c08]" style={{ width: `${(n / max) * 100}%` }} /></span>
              </li>
            ))}
            {!counts.length && <li className="text-sm text-slate-500">No registrations match these filters.</li>}
          </ul>
        </section>
        <section className={`${card} p-5`}>
          <h2 className="text-base font-medium text-slate-900">Most listed countries</h2>
          <ul className="mt-3 space-y-1.5 text-sm">
            {countries.map(([c, n]) => <li key={c} className="flex justify-between"><span className="text-slate-700">{c}</span><span className="font-mono text-slate-900">{n}</span></li>)}
            {!countries.length && <li className="text-slate-500">No countries listed yet.</li>}
          </ul>
        </section>
      </div>

      <section>
        <h2 className="text-lg font-medium text-slate-900">New registrations</h2>
        <p className="mb-3 mt-1 text-sm text-slate-600">ClinicalTrials.gov entries carry the same fit screen as the weekly brief; EU CTIS entries are classified by modality only.</p>
        <ul className={`${card} divide-y divide-slate-900/[0.05]`}>
          {regs.slice(0, limit).map((r) => (
            <li key={`${r.source}-${r.trial_id}`} className="grid gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[100px_minmax(0,1fr)_230px]">
              <div className="font-mono text-xs text-slate-500">{dayLabel(r.registered_on)}<div>{r.source === 'EU CTIS' ? 'EU CTIS' : 'CT.gov'}</div></div>
              <div className="min-w-0"><div className="font-medium text-slate-900">{r.sponsor_name}</div><div className="text-slate-600">{r.title}</div></div>
              <div className="text-xs leading-5 text-slate-500">
                {r.modality}<br />{PHASE[r.phase ?? ''] ?? r.phase ?? 'Phase not stated'}{r.grade ? ` · ${r.grade}` : r.disposition === 'caution' ? ' · held for caution' : ''}<br />
                {r.countries.slice(0, 4).join(', ')}{r.countries.length > 4 ? ` +${r.countries.length - 4}` : ''}{r.countries.length ? ' · ' : ''}
                <a href={r.url ?? '#'} target="_blank" rel="noreferrer" className="font-mono hover:text-teal-800">{r.trial_id}<ExternalLink className="ml-0.5 inline h-3 w-3" /></a>
              </div>
            </li>
          ))}
          {!regs.length && <li className="p-5 text-sm text-slate-500">No registrations match these filters.</li>}
        </ul>
        {regs.length > limit && <div className="mt-3 text-center"><button onClick={() => setLimit((l) => l + 100)} className="text-sm text-teal-800 hover:text-teal-900">Show more ({regs.length - limit} left)</button></div>}
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="text-lg font-medium text-slate-900">Announcements outside the U.S.</h2><p className="mt-1 text-sm text-slate-600">First dosings, trial starts and trial application approvals outside the U.S., from press releases and SEC filings.</p></div>
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={unknown} onChange={(e) => setUnknown(e.target.checked)} />Include releases that do not say where</label>
        </div>
        <ul className={`${card} mt-3 divide-y divide-slate-900/[0.05]`}>
          {news.map((n) => (
            <li key={n.id} className="grid gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[110px_minmax(0,1fr)_220px]">
              <div className="font-mono text-xs text-slate-500">{dayLabel(n.published_at)}<div className="text-teal-800">{EVENT_LABEL[n.event_type]}</div></div>
              <div className="min-w-0"><div className="font-medium text-slate-900">{n.company ?? 'Company not named'}</div><a href={n.url} target="_blank" rel="noreferrer" className="text-slate-700 hover:text-teal-800">{n.title}</a></div>
              <div className="text-xs leading-5 text-slate-500">{n.modality}<br />{n.region === 'unknown' ? 'Region not stated' : n.region_basis}<br />{n.source}</div>
            </li>
          ))}
          {!news.length && <li className="p-5 text-sm text-slate-500">No outside-U.S. announcements in the last 60 days.</li>}
        </ul>
      </section>

      <p className="text-xs leading-5 text-slate-500">
        Sources: ClinicalTrials.gov API (studies whose listed sites are all outside the U.S., or with no sites and not FDA-regulated), checked daily; EU Clinical Trials Information System, authorisation decisions, checked daily; PR Newswire and SEC EDGAR, every 3 hours. WHO ICTRP has no public API and is not connected. Modality comes from the same classifier as the U.S. pages.
      </p>
    </div>
  );
}
