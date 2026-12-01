import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ExternalLink, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { EVENT_LABEL, PFM_MODALITIES, dayLabel, phaseLabel, statusLabel } from '../lib/trials';
import { AHEAD, momentum, type MonthlyStarts } from '../lib/projection';
import { Ridgeline, type Overview } from './LandscapeCharts';

// Overview: the state of U.S. trials in the nine modalities and what is
// moving, on one page. Takeaways first, then momentum, starts by month, what
// is coming up, what is new, and the running list of trends.

type News = { id: number; url: string; published_at: string; title: string; company: string | null; event_type: string; modality: string; link_status: string; linked_nct: string | null; kind: string };
type Reg = { nct_id: string; first_posted: string; sponsor_name: string; sponsor_class: string | null; phase: string | null; modality: string; disposition: string; study_title: string; source_url: string | null };
type Change = { id: number; detected_on: string; nct_id: string; change_type: string; old_value: string | null; new_value: string | null; sponsor_name: string; sponsor_class: string | null; modality: string | null; source_url: string | null };
type Us = { today: string; news: News[]; registrations: Reg[]; changes: Change[] };
type Event = { kind: 'completion' | 'start'; date: string; nct_id: string; study_title: string; sponsor_name: string; sponsor_class: string | null; modality: string; phase: string | null; source_url: string | null };
type Cat = { snapshot_week: string; today: string; events: Event[] };
type Trend = { trend_key: string; category: string; statement: string; direction: string; change_pct: number | null; modality: string | null; weeks: number; metric_now: number | null; metric_prior: number | null; n: number | null; evidence: { area?: string } };

const GOLD = '#a27c08';
const stage = 'chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6';
const SHORT: Record<string, string> = {
  'Cell therapy': 'Cell therapy', 'AAV & viral vector gene therapy': 'Gene therapy', Radiopharmaceutical: 'Radiopharmaceuticals',
  'Checkpoint inhibitor / IO': 'Immuno-oncology', 'Antibody-drug conjugate': 'ADCs', 'mAb & large-molecule biologic': 'mAbs & biologics',
  'Small molecule targeted therapy': 'Small molecules', Biosimilar: 'Biosimilars', 'Peptide & oligonucleotide': 'Peptides & oligos',
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const card = 'rounded-2xl border border-slate-900/[0.08] bg-white p-5';
const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function OverviewPage() {
  const [us, setUs] = useState<Us | null>(null);
  const [cat, setCat] = useState<Cat | null>(null);
  const [starts, setStarts] = useState<MonthlyStarts | null>(null);
  const [trends, setTrends] = useState<Trend[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modality, setModality] = useState('all');
  const [industry, setIndustry] = useState(true);
  const [allReadouts, setAllReadouts] = useState(false);

  useEffect(() => {
    Promise.all([supabase.rpc('us_signals'), supabase.rpc('trial_catalysts'), supabase.rpc('monthly_starts'), supabase.rpc('trends'), supabase.rpc('pfm_overview')]).then(([a, b, c, d, o]) => {
      const e = a.error ?? b.error ?? c.error ?? d.error ?? o.error;
      if (e) { setError(e.message); return; }
      setUs(a.data as Us); setCat(b.data as Cat); setStarts(c.data as MonthlyStarts); setTrends((d.data?.trends ?? []) as Trend[]); setOverview(o.data as Overview);
    });
  }, []);

  const v = useMemo(() => {
    if (!us || !cat || !starts) return null;
    const m = <T extends { modality: string | null }>(x: T) => modality === 'all' || x.modality === modality;
    const ind = <T extends { sponsor_class: string | null }>(x: T) => !industry || x.sponsor_class === 'INDUSTRY';
    const today = cat.today, week = addDays(today, -7);
    const events = cat.events.filter((e) => m(e) && ind(e));
    const completions = events.filter((e) => e.kind === 'completion');
    const mom = PFM_MODALITIES.map((x) => momentum(x, starts)).filter((x) => x.change !== null).sort((a, b) => (b.change ?? 0) - (a.change ?? 0));
    const regs = us.registrations.filter((r) => m(r) && ind(r));
    return {
      today, mom, completions,
      due90: completions.filter((e) => e.date < addDays(today, 90)),
      byMonth: Array.from({ length: 12 }, (_, k) => {
        const d = new Date(Date.parse(`${today.slice(0, 7)}-01T00:00:00Z`)); d.setUTCMonth(d.getUTCMonth() + k);
        const key = d.toISOString().slice(0, 7);
        return { key, label: MON[d.getUTCMonth()], n: completions.filter((e) => e.date.startsWith(key)).length };
      }),
      readouts: completions.filter((e) => ['PHASE2', 'PHASE2, PHASE3', 'PHASE3'].includes(e.phase ?? '')),
      announced: us.news.filter((n) => n.link_status === 'announced' && m(n) && n.published_at.slice(0, 10) >= addDays(today, -30)),
      regs, fitsWeek: regs.filter((r) => r.first_posted >= week && r.disposition === 'lead').length,
      regsByDay: Array.from({ length: 14 }, (_, k) => { const d = addDays(today, k - 14); const day = regs.filter((r) => r.first_posted === d); return { d, all: day.length, fit: day.filter((r) => r.disposition === 'lead').length }; }),
      changes: us.changes.filter((c) => m(c) && ind(c)),
      trends: trends.filter((t) => modality === 'all' || !t.modality || t.modality === modality),
    };
  }, [us, cat, starts, trends, modality, industry]);

  if (error) return <p className="text-sm text-red-800">The overview could not load: {error}</p>;
  if (!v || !cat || !overview) return <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading the overview</div>;

  const p3due = v.due90.filter((e) => /PHASE3/.test(e.phase ?? '')).length;

  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-slate-500">U.S. · registry snapshot {cat.snapshot_week} · updated daily</p>
          <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Overview</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select id="signals-modality" aria-label="Modality" value={modality} onChange={(e) => setModality(e.target.value)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
            <option value="all">All nine modalities</option>
            {PFM_MODALITIES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={industry} onChange={(e) => setIndustry(e.target.checked)} />Industry only</label>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <Tile label="Active studies" value={overview.active_total.toLocaleString()} sub={`${overview.active_industry.toLocaleString()} industry · ${overview.industry_sponsors_active} sponsors`} />
        <Tile label="Readouts in 90 days" value={v.due90.length.toLocaleString()} sub={`${p3due} Phase 3`} gold />
        <Tile label="Trends this week" value={String(v.trends.length)} sub={`${v.trends.filter((t) => t.direction !== 'down').length} rising · ${v.trends.filter((t) => t.direction === 'down').length} falling`} />
        <Tile label="New this week" value={String(v.fitsWeek)} sub={`trials that fit · ${v.announced.length} announced, not registered`} />
      </section>

      <section id="trends">
        <H title="Trends" sub="What is moving this week, recomputed every Monday" />
        {v.trends.length ? <TrendGrid trends={v.trends} /> : <p className={`${card} text-sm text-slate-500`}>No trends in this view.</p>}
      </section>

      <section>
        <H title="Momentum" sub={`Study starts, last 12 months vs the 12 before · projected next ${AHEAD} months`} />
        <div className={stage}><MomentumChart rows={v.mom} highlight={modality} /></div>
      </section>

      <section>
        <H title="Starts by month" sub="Last 18 months, by modality" />
        <Ridgeline data={overview} />
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col">
          <H title="Coming up" sub="Readouts (primary completions) by month" />
          <div className={`${stage} h-[420px]`}><Columns data={v.byMonth} /></div>
        </div>
        <div className="flex flex-col">
          <H title="Next readouts" sub="Phase 2 and 3, soonest first" />
          <ul className={`${card} h-[420px] divide-y divide-slate-900/[0.05] !py-1 ${allReadouts ? 'overflow-y-auto' : 'overflow-hidden'}`}>
            {(allReadouts ? v.readouts : v.readouts.slice(0, 7)).map((e) => (
              <li key={e.nct_id} className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-sm">
                <span className="font-mono text-xs text-slate-500">{dayLabel(e.date).replace(/ \d{4}$/, '')}</span>
                <div className="min-w-0">
                  <div className="truncate text-slate-900">{e.sponsor_name}</div>
                  <div className="truncate text-xs text-slate-500">{SHORT[e.modality]} · {phaseLabel(e.phase)}</div>
                </div>
                <a href={e.source_url ?? `https://clinicaltrials.gov/study/${e.nct_id}`} target="_blank" rel="noreferrer" className="font-mono text-xs text-slate-400 hover:text-teal-800">{e.nct_id}</a>
              </li>
            ))}
            {!v.readouts.length && <li className="py-3 text-sm text-slate-500">None in this view.</li>}
          </ul>
          {v.readouts.length > 7 && <button onClick={() => setAllReadouts((x) => !x)} className="mt-2 self-start text-sm text-teal-800 hover:text-teal-900">{allReadouts ? 'Show fewer' : `Show all ${v.readouts.length}`}</button>}
        </div>
      </section>

      <section>
        <H title="New" sub="Registrations and changes from ClinicalTrials.gov, announcements from releases and filings" />
        <div className={`grid gap-6 ${v.changes.length ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
          <div className={`${stage} flex flex-col`}>
            <Mini label="New U.S. registrations · 14 days" n={v.regs.length} />
            <DayBars days={v.regsByDay} />
            <div className="mt-3 flex gap-4 text-xs text-slate-500"><Key c="bg-teal-600" l="Fit the profile" /><Key c="bg-slate-300" l="Other" /><Key c="bg-white/10" l="Weekend, no postings" /></div>
          </div>
          <div className={card}>
            <Mini label="Announced, not yet registered · 30 days" n={v.announced.length} />
            <ul className="mt-3 space-y-2.5 text-sm">
              {v.announced.slice(0, 5).map((n) => (
                <li key={n.id}>
                  <a href={n.url} target="_blank" rel="noreferrer" className="text-slate-900 hover:text-teal-800">{n.company ?? 'Company not named'}<ExternalLink className="ml-1 inline h-3 w-3 text-slate-400" /></a>
                  <div className="text-xs text-slate-500">{EVENT_LABEL[n.event_type]} · {SHORT[n.modality]} · {dayLabel(n.published_at).replace(/ \d{4}$/, '')}{n.kind === 'quarterly update' ? ' · in quarterly results' : ''}</div>
                </li>
              ))}
              {!v.announced.length && <li className="text-slate-500">None in this view.</li>}
            </ul>
          </div>
          {v.changes.length > 0 && <div className={card}>
            <Mini label="Status changes · 30 days" n={v.changes.length} />
            <ul className="mt-3 space-y-2.5 text-sm">
              {v.changes.slice(0, 5).map((c) => (
                <li key={c.id}>
                  <a href={c.source_url ?? `https://clinicaltrials.gov/study/${c.nct_id}`} target="_blank" rel="noreferrer" className="text-slate-900 hover:text-teal-800">{c.sponsor_name}</a>
                  <div className="text-xs text-slate-500">{c.change_type === 'status' ? `${statusLabel(c.old_value ?? '')} → ${statusLabel(c.new_value ?? '')}` : c.change_type === 'us_sites' ? `U.S. sites ${c.old_value} → ${c.new_value}` : `Completion ${dayLabel(c.old_value)} → ${dayLabel(c.new_value)}`}</div>
                </li>
              ))}
            </ul>
          </div>}
        </div>
      </section>


      <details className="text-xs leading-5 text-slate-500">
        <summary className="cursor-pointer text-slate-600">How this is built</summary>
        <ul className="mt-2 max-w-[100ch] list-disc space-y-1 pl-4">
          <li>Studies with at least one U.S. site in the nine PFM modalities, from the ClinicalTrials.gov registry snapshot and a daily pull of new registrations and status changes.</li>
          <li>Momentum leaves out the newest 3 months, which fill in late because studies are often registered after they start. The projection fits a trend and month-of-year pattern to 48 months; the range is its average error on the prior 12 months.</li>
          <li>Readouts are registered primary completion dates, often sponsor estimates.</li>
          <li>Announcements come from PR Newswire and SEC 8-K/6-K filings, counted as U.S. when they name an FDA IND, the FDA or U.S. sites, and linked to the registry once a record appears.</li>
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

function Mini({ label, n }: { label: string; n: number }) {
  return <div className="flex items-baseline justify-between"><span className="text-[13px] text-slate-600">{label}</span><span className="font-mono text-2xl tabular-nums text-slate-900">{n}</span></div>;
}

function Key({ c, l }: { c: string; l: string }) {
  return <span className="inline-flex items-center gap-1.5"><i className={`h-2.5 w-2.5 rounded-sm ${c}`} />{l}</span>;
}

// One row per modality: a diverging bar for the year-over-year change in
// starts, then the projected starts for the next six months with its range.
function MomentumChart({ rows, highlight }: { rows: ReturnType<typeof momentum>[]; highlight: string }) {
  const [tip, setTip] = useState<string | null>(null);
  const max = Math.max(0.1, ...rows.map((r) => Math.abs(r.change ?? 0)));
  return (
    <div>
      <div className="mb-2 hidden grid-cols-[150px_minmax(0,1fr)_150px] gap-4 text-xs text-slate-500 sm:grid">
        <span /><span className="text-center">Change in starts</span><span className="text-right">Next {AHEAD} months, projected</span>
      </div>
      {rows.map((r) => {
        const c = r.change ?? 0, w = (Math.abs(c) / max) * 50;
        const dim = highlight !== 'all' && highlight !== r.modality;
        return (
          <div key={r.modality} className={`grid grid-cols-[110px_minmax(0,1fr)_96px] items-center gap-3 py-1.5 sm:grid-cols-[150px_minmax(0,1fr)_150px] sm:gap-4 ${dim ? 'opacity-40' : ''}`}
            onPointerEnter={() => setTip(`${r.modality}: ${r.last12} starts vs ${r.prior12}`)} onPointerLeave={() => setTip(null)}>
            <span className="truncate text-sm text-slate-800">{SHORT[r.modality]}</span>
            <div className="relative h-6">
              <div className="absolute inset-y-0 left-1/2 w-px bg-slate-300" />
              <div className={`absolute top-1 h-4 rounded ${c >= 0 ? 'bg-teal-600' : 'bg-slate-400'}`} style={{ width: `${w}%`, left: c >= 0 ? '50%' : `${50 - w}%` }} />
              <span className="absolute top-0.5 font-mono text-xs tabular-nums text-slate-700" style={c >= 0 ? { left: `calc(${50 + w}% + 6px)` } : { right: `calc(${50 + w}% + 6px)` }}>{pct(c)}</span>
            </div>
            <span className="text-right font-mono text-xs tabular-nums text-slate-700">
              {r.projected !== null ? <>~{Math.round(r.projected)} <span className="text-slate-400">({Math.round(r.projectedLow!)}–{Math.round(r.projectedHigh!)})</span></> : <span className="text-slate-400">too few</span>}
            </span>
          </div>
        );
      })}
      <div className="mt-2 h-4 text-xs text-slate-500">{tip ?? 'Hover a row for counts'}</div>
    </div>
  );
}

function Columns({ data }: { data: { key: string; label: string; n: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  return (
    <div className="flex h-full min-h-[220px] flex-col">
      <div className="flex flex-1 items-end gap-1.5">
        {data.map((d) => (
          <div key={d.key} className="flex h-full flex-1 flex-col justify-end" title={`${d.label}: ${d.n} readouts`}>
            <span className="mb-1 text-center font-mono text-[10px] tabular-nums text-slate-600">{d.n}</span>
            <div className="rounded-t bg-slate-400 hover:bg-teal-600" style={{ height: `${(d.n / max) * 85}%`, minHeight: d.n ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-1.5 border-t border-slate-300 pt-1.5">{data.map((d) => <span key={d.key} className="flex-1 text-center font-mono text-[10px] text-slate-500">{d.label}</span>)}</div>
    </div>
  );
}

function DayBars({ days }: { days: { d: string; all: number; fit: number }[] }) {
  const max = Math.max(1, ...days.map((x) => x.all));
  const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  return (
    <div className="mt-4 flex flex-1 flex-col" role="img" aria-label="New U.S. registrations per day, last 14 days">
      <div className="flex min-h-[120px] flex-1 gap-1">
        {days.map((x) => {
          const weekend = dow(x.d) === 0 || dow(x.d) === 6;
          return (
            <div key={x.d} title={`${dayLabel(x.d)}: ${x.all} new, ${x.fit} fit`} className={`flex flex-1 flex-col justify-end rounded-sm ${weekend ? 'bg-white/[0.04]' : ''}`}>
              {x.all > 0 && <span className="mb-1 text-center font-mono text-[10px] tabular-nums text-slate-600">{x.all}</span>}
              {x.all - x.fit > 0 && <div className="rounded-t-sm bg-slate-300" style={{ height: `${((x.all - x.fit) / max) * 80}%` }} />}
              {x.fit > 0 && <div className={`bg-teal-600 ${x.all - x.fit ? '' : 'rounded-t-sm'}`} style={{ height: `${(x.fit / max) * 80}%` }} />}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-1 border-t border-slate-300 pt-1.5">
        {days.map((x) => <span key={x.d} className="flex-1 text-center font-mono text-[10px] text-slate-500">{Number(x.d.slice(8, 10))}</span>)}
      </div>
    </div>
  );
}

// Each trend as a card: the change, before vs now as paired bars, and how
// long it has held. Announcement trends have no prior period, so they show
// the count alone.
function TrendGrid({ trends }: { trends: Trend[] }) {
  const order = ['Study starts', 'Therapeutic area', 'New registrations', 'Indication shift', 'Sponsor momentum', 'Announcements'];
  const sorted = [...trends].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || Math.abs(b.change_pct ?? 0) - Math.abs(a.change_pct ?? 0));
  return (
    <div className={`${stage} grid gap-px overflow-hidden !p-0 sm:grid-cols-2 xl:grid-cols-4`}>
      {sorted.map((t) => {
        const up = t.direction !== 'down';
        const name = t.category === 'Therapeutic area' ? t.evidence?.area ?? '' : t.category === 'Sponsor momentum' ? t.statement.split(' started ')[0] : t.modality ? SHORT[t.modality] ?? t.modality : '';
        const metric = ({ 'Study starts': 'Study starts, year over year', 'Therapeutic area': 'Industry starts, year over year', 'New registrations': 'New U.S. registrations a week',
          'Indication shift': `Industry starts in ${t.evidence?.area ?? ''}`, 'Sponsor momentum': 'Studies started, 6 months vs prior 6', Announcements: 'Announced in the last 30 days' } as Record<string, string>)[t.category] ?? t.category;
        const prior = t.metric_prior, now = t.metric_now ?? t.n ?? 0, max = Math.max(now, prior ?? 0, 1);
        return (
          <div key={t.trend_key} className="flex flex-col bg-slate-50 p-5" title={t.statement}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0"><div className="text-xs text-slate-500">{metric}</div><div className="mt-0.5 truncate text-[15px] font-medium text-slate-900">{name}</div></div>
              {up ? <ArrowUpRight className="h-4 w-4 shrink-0 text-teal-600" /> : <ArrowDownRight className="h-4 w-4 shrink-0 text-slate-500" />}
            </div>
            <div className={`my-3 text-[32px] font-medium leading-none tabular-nums ${up ? 'text-teal-600' : 'text-slate-700'}`}>
              {t.change_pct !== null ? `${t.change_pct > 0 ? '+' : ''}${Math.round(t.change_pct)}%` : now}
            </div>
            <div className="mt-auto space-y-1.5">
              {prior !== null && <Pair label="Before" v={prior} max={max} cls="bg-slate-400" />}
              <Pair label={prior !== null ? 'Now' : 'Count'} v={now} max={max} cls={up ? 'bg-teal-600' : 'bg-slate-500'} />
            </div>
            <div className="mt-3 font-mono text-[10px] text-slate-500">{t.weeks > 1 ? `${t.weeks} weeks running` : 'New this week'}</div>
          </div>
        );
      })}
    </div>
  );
}

function Pair({ label, v, max, cls }: { label: string; v: number; max: number; cls: string }) {
  return (
    <div className="grid grid-cols-[44px_minmax(0,1fr)_40px] items-center gap-2 text-[11px] text-slate-500">
      <span>{label}</span>
      <span className="h-2 rounded-full bg-slate-100"><i className={`block h-full rounded-full ${cls}`} style={{ width: `${(v / max) * 100}%` }} /></span>
      <span className="text-right font-mono tabular-nums text-slate-700">{Number.isInteger(v) ? v : v.toFixed(1)}</span>
    </div>
  );
}
