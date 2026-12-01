import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { EVENT_LABEL, EVENT_STAGE, PFM_MODALITIES, dayLabel, phaseLabel, precisionStage, statusLabel } from '../lib/trials';

// U.S. signals, refreshed daily: announcements that have not reached the
// registry yet, new U.S. registrations, and status changes on studies with a
// U.S. site. Everything here is U.S. only; the rest is on Outside the U.S.

type News = {
  id: number; source: string; url: string; published_at: string; title: string; company: string | null; event_type: string; modality: string;
  region_basis: string | null; nct_ids: string[]; linked_nct: string | null; link_status: 'announced' | 'registered'; matched_by: string | null;
  known_sponsor: boolean; excerpt: string | null; kind: string;
};
type Reg = {
  nct_id: string; first_posted: string; study_title: string; sponsor_name: string; sponsor_class: string | null; phase: string | null; modality: string;
  disposition: 'lead' | 'caution' | 'aside'; grade: string | null; enrollment: number | null; us_site_count: number | null; source_url: string | null;
};
type Change = {
  id: number; detected_on: string; nct_id: string; change_type: 'status' | 'completion_date' | 'us_sites'; old_value: string | null; new_value: string | null;
  study_title: string; sponsor_name: string; sponsor_class: string | null; modality: string | null; phase: string | null; source_url: string | null;
};
type Data = { today: string; news: News[]; registrations: Reg[]; changes: Change[]; last_runs: { registry: string | null; changes: string | null; news: string | null } };

const DISP = { lead: ['Fits the profile', 'bg-[#a27c08] text-white'], caution: ['Held for caution', 'text-[#8a6a06] shadow-[inset_0_0_0_1px_#a27c08]'], aside: ['Set aside', 'bg-slate-100 text-slate-500'] } as const;
const card = 'rounded-xl border border-slate-900/[0.08] bg-white';

export function SignalsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modality, setModality] = useState('all');
  const [industry, setIndustry] = useState(true);

  useEffect(() => {
    supabase.rpc('us_signals').then(({ data: d, error: e }) => { if (e) setError(e.message); else setData(d as Data); });
  }, []);

  const f = useMemo(() => {
    if (!data) return null;
    const mod = <T extends { modality: string | null }>(x: T) => modality === 'all' || x.modality === modality;
    const ind = <T extends { sponsor_class: string | null }>(x: T) => !industry || x.sponsor_class === 'INDUSTRY';
    return {
      announced: data.news.filter((n) => n.link_status === 'announced' && mod(n)),
      registered: data.news.filter((n) => n.link_status === 'registered' && mod(n)),
      regs: data.registrations.filter((r) => mod(r) && ind(r)),
      changes: data.changes.filter((c) => mod(c) && ind(c)),
    };
  }, [data, modality, industry]);

  if (error) return <p className="text-sm text-red-800">Signals could not load: {error}</p>;
  if (!data || !f) return <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading signals</div>;

  const byDay = groupBy(f.regs, (r) => r.first_posted);
  const leads = f.regs.filter((r) => r.disposition === 'lead').length;

  return (
    <div className="space-y-10">
      <header>
        <p className="font-mono text-xs text-slate-500">
          U.S. only · registry checked through {dayLabel(data.last_runs.registry)} · status changes through {dayLabel(data.last_runs.changes)} · news checked {data.last_runs.news ? dayLabel(data.last_runs.news) : 'not yet'}
        </p>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Signals</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          What changed in U.S. trials in the nine modalities: {f.announced.length} announcements not yet on ClinicalTrials.gov, {f.regs.length} new U.S. registrations in the last 14 days ({leads} fit the profile), and {f.changes.length} status changes in the last 30 days.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-900/[0.08] bg-white p-3">
        <select id="signals-modality" aria-label="Modality" value={modality} onChange={(e) => setModality(e.target.value)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="all">All nine modalities</option>
          {PFM_MODALITIES.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={industry} onChange={(e) => setIndustry(e.target.checked)} />Industry sponsors only</label>
      </div>

      <Section title="Announced, not yet registered" sub="U.S. IND clearances, first dosings and trial starts from press releases and SEC filings, with no ClinicalTrials.gov record linked yet. These are the earliest signals, often weeks ahead of the registry.">
        <NewsList items={f.announced} empty="No unregistered U.S. announcements in the last 60 days." />
      </Section>

      <Section title="New U.S. registrations" sub="First posted on ClinicalTrials.gov in the last 14 days, with at least one U.S. site or FDA-regulated with no sites listed yet. Screened with the same fit rules as the weekly brief.">
        {byDay.length === 0 ? <p className={`${card} p-5 text-sm text-slate-500`}>No new U.S. registrations match these filters.</p> : byDay.map(([day, rows]) => (
          <div key={day} className="mt-4 first:mt-0">
            <h3 className="mb-2 text-sm font-medium text-slate-900">{dayLabel(day)} <span className="font-mono text-xs font-normal text-slate-500">{rows.length}</span></h3>
            <ul className={`${card} divide-y divide-slate-900/[0.05]`}>
              {rows.map((r) => (
                <li key={r.nct_id} className="grid gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_230px]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900">{r.sponsor_name}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] ${DISP[r.disposition][1]}`}>{DISP[r.disposition][0]}{r.grade ? ` · ${r.grade}` : ''}</span>
                    </div>
                    <div className="text-slate-600">{r.study_title}</div>
                  </div>
                  <div className="text-xs leading-5 text-slate-500">
                    {r.modality}<br />{phaseLabel(r.phase)} · {precisionStage(r.phase)}{r.enrollment !== null ? ` · n=${r.enrollment}` : ''}<br />
                    <Nct id={r.nct_id} url={r.source_url} />{r.us_site_count ? ` · ${r.us_site_count} U.S. site${r.us_site_count === 1 ? '' : 's'}` : ' · no sites listed yet'}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section title="Status changes" sub="Studies with a U.S. site whose status changed, whose primary completion date moved by a month or more, or that added U.S. sites. Checked daily against the last version seen.">
        {f.changes.length === 0 ? <p className={`${card} p-5 text-sm text-slate-500`}>No changes recorded yet for these filters. Tracking started 1 Dec 2026, from the latest registry snapshot.</p> : (
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-slate-900/[0.08] text-left text-xs text-slate-500">
                <tr><th className="px-4 py-2 font-normal">Date</th><th className="px-4 py-2 font-normal">Sponsor and study</th><th className="px-4 py-2 font-normal">Change</th><th className="px-4 py-2 font-normal">Modality</th></tr>
              </thead>
              <tbody>
                {f.changes.map((c) => (
                  <tr key={c.id} className="border-b border-slate-900/[0.05] align-top last:border-0">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-500">{dayLabel(c.detected_on)}</td>
                    <td className="px-4 py-2.5"><div className="text-slate-900">{c.sponsor_name}</div><div className="text-xs text-slate-600">{c.study_title}</div><Nct id={c.nct_id} url={c.source_url} /></td>
                    <td className="px-4 py-2.5 text-xs text-slate-700">{describe(c)}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">{c.modality}<br />{phaseLabel(c.phase)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Registered after announcement" sub="Announcements now linked to a ClinicalTrials.gov record, and how the link was made.">
        <NewsList items={f.registered} empty="No announcements have been linked to a registry record yet." />
      </Section>

      <p className="text-xs leading-5 text-slate-500">
        Sources: ClinicalTrials.gov API, checked daily at 6 am Eastern; PR Newswire biotechnology, pharmaceutical and clinical-trial feeds and SEC EDGAR 8-K and 6-K filings, checked every 3 hours. Announcements are classed by text rules: a release counts as U.S. when it names an FDA IND, the FDA or U.S. sites. Items tagged quarterly results come from earnings releases that list the event among other updates, so the event may have happened earlier in the quarter. GlobeNewswire and Business Wire are not connected.
      </p>
    </div>
  );
}

function describe(c: Change) {
  if (c.change_type === 'status') return <>{statusLabel(c.old_value ?? '')} → <b className="font-medium">{statusLabel(c.new_value ?? '')}</b></>;
  if (c.change_type === 'us_sites') return <>U.S. sites {c.old_value} → <b className="font-medium">{c.new_value}</b></>;
  return <>Primary completion {dayLabel(c.old_value)} → <b className="font-medium">{dayLabel(c.new_value)}</b></>;
}

function NewsList({ items, empty }: { items: News[]; empty: string }) {
  if (!items.length) return <p className={`${card} p-5 text-sm text-slate-500`}>{empty}</p>;
  return (
    <ul className={`${card} divide-y divide-slate-900/[0.05]`}>
      {items.map((n) => (
        <li key={n.id} className="grid gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[110px_minmax(0,1fr)_220px]">
          <div className="font-mono text-xs text-slate-500">{dayLabel(n.published_at)}<div className="text-teal-800">{EVENT_LABEL[n.event_type]}</div></div>
          <div className="min-w-0">
            <div className="font-medium text-slate-900">{n.company ?? 'Company not named'}{n.kind === 'quarterly update' && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal text-slate-500">from quarterly results</span>}{!n.known_sponsor && <span className="ml-2 text-xs font-normal text-slate-400">not in the registry data yet</span>}</div>
            <a href={n.url} target="_blank" rel="noreferrer" className="text-slate-700 hover:text-teal-800">{n.title}<ExternalLink className="ml-1 inline h-3 w-3" /></a>
            {n.excerpt && <div className="mt-1 text-xs text-slate-500">"{n.excerpt}"</div>}
          </div>
          <div className="text-xs leading-5 text-slate-500">
            {n.modality}<br />{EVENT_STAGE[n.event_type]} · {n.source}<br />
            {n.linked_nct ? <>Registered as <Nct id={n.linked_nct} /> <span className="text-slate-400">({n.matched_by})</span></> : <span>{n.region_basis}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Nct({ id, url }: { id: string; url?: string | null }) {
  return <a href={url ?? `https://clinicaltrials.gov/study/${id}`} target="_blank" rel="noreferrer" className="font-mono text-xs text-slate-500 hover:text-teal-800">{id}</a>;
}

function Section({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return <section><h2 className="text-lg font-medium text-slate-900">{title}</h2><p className="mb-3 mt-1 max-w-3xl text-sm text-slate-600">{sub}</p>{children}</section>;
}

function groupBy<T>(rows: T[], key: (r: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const r of rows) { const k = key(r); m.set(k, [...(m.get(k) ?? []), r]); }
  return [...m.entries()];
}
