import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PFM_MODALITIES, dayLabel } from '../lib/trials';

// Overview: U.S. trials in the nine modalities, year to date. Every figure,
// chart and trend compares 1 January to today with the same dates last year,
// from the latest complete registry snapshot. Weekly items live in the brief.

export type Trend = { trend_key: string; category: string; statement: string; direction: string; change_pct: number | null; modality: string | null; weeks: number; metric_now: number | null; metric_prior: number | null; n: number | null; evidence: { area?: string; window?: string } };
type Monthly = { modality: string; industry: boolean; kind: 'start' | 'readout'; period: 'cur' | 'prior'; month: number; n: number };
type Ytd = { snapshot_week: string; today: string; year: number; monthly: Monthly[]; areas: { modality: string; ta: string; industry: boolean; period: 'cur' | 'prior'; n: number }[]; sponsors: { sponsor_name: string; cur: number; prior: number; top_modality: string }[]; sponsors_starting: number };
type Row = { key: string; name: string; cur: number; prior: number; change: number | null; trend?: Trend };

const GOLD = '#a27c08';
const stage = 'chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6';
export const SHORT: Record<string, string> = {
  'Cell therapy': 'Cell therapy', 'AAV & viral vector gene therapy': 'Gene therapy', Radiopharmaceutical: 'Radiopharmaceuticals',
  'Checkpoint inhibitor / IO': 'Immuno-oncology', 'Antibody-drug conjugate': 'ADCs', 'mAb & large-molecule biologic': 'mAbs & biologics',
  'Small molecule targeted therapy': 'Small molecules', Biosimilar: 'Biosimilars', 'Peptide & oligonucleotide': 'Peptides & oligos',
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKLY = ['New registrations', 'Announcements'];
const change = (cur: number, prior: number) => (prior ? (cur - prior) / prior : null);
const pct = (v: number | null) => v === null ? '—' : `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

export function OverviewPage() {
  const [ytd, setYtd] = useState<Ytd | null>(null);
  const [trends, setTrends] = useState<Trend[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [modality, setModality] = useState('all');
  const [industry, setIndustry] = useState(true);

  useEffect(() => {
    Promise.all([supabase.rpc('ytd_overview'), supabase.rpc('trends')]).then(([a, b]) => {
      const e = a.error ?? b.error;
      if (e) { setError(e.message); return; }
      setYtd(a.data as Ytd); setTrends((b.data?.trends ?? []) as Trend[]);
    });
  }, []);

  const v = useMemo(() => {
    if (!ytd) return null;
    const rows = ytd.monthly.filter((r) => (!industry || r.industry));
    const inMod = (r: Monthly) => modality === 'all' || r.modality === modality;
    const sum = (kind: string, period: string, f: (r: Monthly) => boolean = inMod) => rows.filter((r) => r.kind === kind && r.period === period && f(r)).reduce((a, r) => a + r.n, 0);
    const cm = Number(ytd.today.slice(5, 7));
    const months = Array.from({ length: cm }, (_, i) => i + 1);
    const byMonth = (kind: string) => months.map((m) => ({ m, cur: rows.filter((r) => r.kind === kind && r.period === 'cur' && r.month === m && inMod(r)).reduce((a, r) => a + r.n, 0), prior: rows.filter((r) => r.kind === kind && r.period === 'prior' && r.month === m && inMod(r)).reduce((a, r) => a + r.n, 0) }));
    const mods = PFM_MODALITIES.map((m) => ({ modality: m, cur: sum('start', 'cur', (r) => r.modality === m), prior: sum('start', 'prior', (r) => r.modality === m) }))
      .map((x) => ({ ...x, change: x.prior >= 10 ? change(x.cur, x.prior) : null })).sort((a, b) => (b.change ?? -9) - (a.change ?? -9));
    const areaRows = ytd.areas.filter((r) => (!industry || r.industry) && inMod(r as unknown as Monthly));
    const tas = [...new Set(areaRows.map((r) => r.ta))].map((ta) => {
      const cur = areaRows.filter((r) => r.ta === ta && r.period === 'cur').reduce((a, r) => a + r.n, 0), prior = areaRows.filter((r) => r.ta === ta && r.period === 'prior').reduce((a, r) => a + r.n, 0);
      return { key: `ta:${ta}`, name: ta, cur, prior, change: prior >= 10 ? change(cur, prior) : null };
    });
    const byKey = new Map(trends.map((t) => [t.trend_key, t]));
    // Trend scans use industry studies, so tags show only in the industry view.
    const flag = (rows: Row[]) => rows.map((r) => ({ ...r, trend: !industry ? undefined : byKey.get(r.key) ?? (r.key.startsWith('sponsor:') ? trends.find((t) => t.category === 'Sponsor momentum' && t.statement.startsWith(r.name)) : undefined) }));
    const byChange = (a: Row, b: Row) => (b.change ?? -99) - (a.change ?? -99) || b.cur - a.cur;
    return {
      movers: {
        modalities: flag(mods.map((m) => ({ key: `starts:${m.modality}`, name: SHORT[m.modality], cur: m.cur, prior: m.prior, change: m.change }))).sort(byChange),
        areas: flag(tas).sort(byChange),
        sponsors: flag(ytd.sponsors.filter((x) => modality === 'all' || x.top_modality === modality).slice(0, 15)
          .map((x) => ({ key: `sponsor:${x.sponsor_name}`, name: x.sponsor_name, cur: x.cur, prior: x.prior, change: x.prior >= 3 ? change(x.cur, x.prior) : null }))),
      },
      starts: { cur: sum('start', 'cur'), prior: sum('start', 'prior') },
      readouts: { cur: sum('readout', 'cur'), prior: sum('readout', 'prior') },
      startsByMonth: byMonth('start'), readoutsByMonth: byMonth('readout'),
      trends: trends.filter((t) => !WEEKLY.includes(t.category) && (modality === 'all' || !t.modality || t.modality === modality)),
    };
  }, [ytd, trends, modality, industry]);

  if (error) return <p className="text-sm text-red-800">The overview could not load: {error}</p>;
  if (!ytd || !v) return <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading the overview</div>;

  const y = ytd.year, through = dayLabel(ytd.today).replace(/ \d{4}$/, '');
  const rising = v.trends.filter((t) => t.direction !== 'down').length;

  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-slate-500">U.S. · year to date, 1 Jan to {through} {y} vs the same dates in {y - 1}</p>
          <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Overview</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select id="overview-modality" aria-label="Modality" value={modality} onChange={(e) => setModality(e.target.value)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
            <option value="all">All nine modalities</option>
            {PFM_MODALITIES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={industry} onChange={(e) => setIndustry(e.target.checked)} />Industry only</label>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <Tile label="Studies started" value={v.starts.cur.toLocaleString()} sub={`${pct(change(v.starts.cur, v.starts.prior))} vs ${v.starts.prior.toLocaleString()} in ${y - 1}`} gold />
        <Tile label="Readouts" value={v.readouts.cur.toLocaleString()} sub={`Primary completions · ${pct(change(v.readouts.cur, v.readouts.prior))} vs ${y - 1}`} />
        <Tile label="Industry sponsors starting studies" value={ytd.sponsors_starting.toLocaleString()} sub="At least one new study this year" />
        <Tile label="Trends" value={String(v.trends.length)} sub={`${rising} rising · ${v.trends.length - rising} falling`} />
      </section>

      <section>
        <H title="Trends" sub={`Change in study starts, year to date vs the same dates in ${y - 1}`} />
        <Movers m={v.movers} y={y} />
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col"><H title="Starts by month" sub={`${y} vs ${y - 1}`} /><div className={`${stage} flex-1`}><Paired data={v.startsByMonth} y={y} partial={through} /></div></div>
        <div className="flex flex-col"><H title="Readouts by month" sub={`Primary completions, ${y} vs ${y - 1}`} /><div className={`${stage} flex-1`}><Paired data={v.readoutsByMonth} y={y} partial={through} /></div></div>
      </section>

      <details className="text-xs leading-5 text-slate-500">
        <summary className="cursor-pointer text-slate-600">How this is built</summary>
        <ul className="mt-2 max-w-[100ch] list-disc space-y-1 pl-4">
          <li>Studies with at least one U.S. site in the nine modalities, from the ClinicalTrials.gov registry snapshot {ytd.snapshot_week}. Every comparison is 1 January to {through} {y} against the same dates in {y - 1}.</li>
          <li>Starts and readouts are registered study start and primary completion dates. Some studies are registered after they start, so the newest weeks can still rise slightly.</li>
          <li>Weekly items, such as new registrations, announcements and status changes, are in the weekly brief.</li>
        </ul>
      </details>
    </div>
  );
}

function H({ title, sub }: { title: string; sub: string }) {
  return <div className="mb-3 flex flex-wrap items-baseline gap-x-3"><h2 className="text-lg font-medium text-slate-900">{title}</h2><span className="text-sm text-slate-500">{sub}</span></div>;
}

function Tile({ label, value, sub, gold }: { label: string; value: string; sub: string; gold?: boolean }) {
  return (
    <div className="stat-card rounded-2xl border border-slate-900/[0.08] bg-white p-5">
      <div className="text-[13px] text-slate-600">{label}</div>
      <div className="my-2 text-[32px] font-medium leading-none tracking-[-0.02em] tabular-nums" style={{ color: gold ? GOLD : '#0f172a' }}>{value}</div>
      <div className="text-xs text-slate-500">{sub}</div>
    </div>
  );
}

function Key({ cls, l, style }: { cls: string; l: string; style?: React.CSSProperties }) {
  return <span className="inline-flex items-center gap-1.5"><i className={`h-2.5 w-2.5 rounded-sm ${cls}`} style={style} />{l}</span>;
}


function Paired({ data, y, partial }: { data: { m: number; cur: number; prior: number }[]; y: number; partial: string }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.cur, d.prior]));
  return (
    <div className="flex h-full min-h-[240px] flex-col">
      <div className="flex flex-1 items-end gap-2">
        {data.map((d) => (
          <div key={d.m} className="flex h-full flex-1 items-end justify-center gap-[2px]" title={`${MON[d.m - 1]}: ${d.cur} in ${y}, ${d.prior} in ${y - 1}`}>
            <div className="w-1/2 rounded-t-sm bg-slate-400" style={{ height: `${(d.prior / max) * 100}%`, minHeight: d.prior ? 2 : 0 }} />
            <div className="w-1/2 rounded-t-sm bg-teal-600" style={{ height: `${(d.cur / max) * 100}%`, minHeight: d.cur ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2 border-t border-slate-300 pt-1.5">{data.map((d) => <span key={d.m} className="flex-1 text-center font-mono text-[10px] text-slate-500">{MON[d.m - 1]}</span>)}</div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500"><Key cls="bg-teal-600" l={String(y)} /><Key cls="bg-slate-400" l={String(y - 1)} /><span>Current month through {partial}</span></div>
    </div>
  );
}



// One ranked chart for what is moving: modalities, therapeutic areas or
// sponsors. Rows run from the largest rise to the largest fall; sponsors are
// ranked by studies started. Rows flagged in the weekly trend scan are marked.
function Movers({ m, y }: { m: { modalities: Row[]; areas: Row[]; sponsors: Row[] }; y: number }) {
  const [tab, setTab] = useState<'modalities' | 'areas' | 'sponsors'>('modalities');
  const rows = m[tab];
  const max = Math.max(0.1, ...rows.map((r) => Math.abs(r.change ?? 0)));
  const tabs: [typeof tab, string][] = [['modalities', 'Modalities'], ['areas', 'Therapeutic areas'], ['sponsors', 'Sponsors']];
  return (
    <div className={stage}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Trends by" className="inline-flex rounded-lg border border-slate-300 p-0.5 text-sm">
          {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-md px-3 py-1 ${tab === k ? 'bg-teal-600 text-slate-50' : 'text-slate-600 hover:text-slate-900'}`}>{l}</button>)}
        </div>
        <span className="text-xs text-slate-500">{tab === 'sponsors' ? 'Top 15 industry sponsors by studies started' : 'Largest rise first'}</span>
      </div>
      <div className="mb-1 hidden grid-cols-[200px_minmax(0,1fr)_96px_90px] gap-4 text-xs text-slate-500 sm:grid">
        <span /><span className="text-center">Change</span><span className="text-right">{y} / {y - 1}</span><span />
      </div>
      {rows.map((r) => {
        const c = r.change ?? 0, w = (Math.abs(c) / max) * 50;
        return (
          <div key={r.key} className="grid grid-cols-[120px_minmax(0,1fr)_72px] items-center gap-3 border-t border-slate-900/[0.06] py-2 sm:grid-cols-[200px_minmax(0,1fr)_96px_90px] sm:gap-4" title={r.trend?.statement}>
            <span className="truncate text-sm text-slate-800">{r.name}</span>
            <div className="relative h-6">
              <div className="absolute inset-y-0 left-1/2 w-px bg-slate-300" />
              {r.change !== null ? <>
                <div className={`absolute top-1 h-4 rounded ${c >= 0 ? 'bg-teal-600' : 'bg-slate-400'}`} style={{ width: `${w}%`, left: c >= 0 ? '50%' : `${50 - w}%` }} />
                <span className="absolute top-0.5 font-mono text-xs tabular-nums text-slate-700" style={c >= 0 ? { left: `calc(${50 + w}% + 6px)` } : { right: `calc(${50 + w}% + 6px)` }}>{pct(c)}</span>
              </> : <span className="absolute left-1/2 top-0.5 ml-2 font-mono text-xs text-slate-500">too few to compare</span>}
            </div>
            <span className="text-right font-mono text-xs tabular-nums text-slate-700">{r.cur} <span className="text-slate-500">/ {r.prior}</span></span>
            <span className="hidden text-right text-[11px] sm:block">{r.trend ? <span className="rounded bg-teal-600/20 px-1.5 py-0.5 text-teal-600">{r.trend.weeks > 1 ? `trend · ${r.trend.weeks} wks` : 'new trend'}</span> : null}</span>
          </div>
        );
      })}
    </div>
  );
}
