import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PFM_MODALITIES, dayLabel } from '../lib/trials';

// Trends: a running list recomputed every Monday from the U.S. registry
// snapshot, the weekly fit brief and the news feed, plus a projection of
// study starts by modality. The projection is a simple statistical model,
// shown with its backtest error, not a forecast of record.

type Trend = {
  trend_key: string; category: string; modality: string | null; statement: string; direction: 'up' | 'down' | 'flat';
  change_pct: number | null; n: number | null; evidence: { source?: string; window?: string }; first_seen: string; weeks: number;
};
type TrendData = { week_start: string | null; trends: Trend[]; faded: Trend[] };
type Starts = { snapshot_week: string; cur_month: string; rows: { modality: string; month: string; n: number }[] };

const GOLD = '#a27c08';
const ORDER = ['Study starts', 'Therapeutic area', 'Indication shift', 'New registrations', 'Sponsor momentum', 'Announcements'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LAG = 3;        // newest months still filling in because registrations lag starts
const TRAIN = 48;     // months used to fit
const AHEAD = 6;      // months projected past the current month

export function TrendsPage() {
  const [trends, setTrends] = useState<TrendData | null>(null);
  const [starts, setStarts] = useState<Starts | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([supabase.rpc('trends'), supabase.rpc('monthly_starts')]).then(([t, s]) => {
      if (t.error || s.error) { setError((t.error ?? s.error)!.message); return; }
      setTrends(t.data as TrendData); setStarts(s.data as Starts);
    });
  }, []);

  const models = useMemo(() => starts ? PFM_MODALITIES.map((m) => project(m, starts)) : [], [starts]);

  if (error) return <p className="text-sm text-red-800">Trends could not load: {error}</p>;
  if (!trends || !starts) return <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Loading trends</div>;

  const groups = ORDER.map((c) => [c, trends.trends.filter((t) => t.category === c)] as const).filter(([, list]) => list.length);
  const fitted = models.filter((m) => m.ok);

  return (
    <div className="space-y-12">
      <header>
        <p className="font-mono text-xs text-slate-500">U.S. only · trends for the week of {dayLabel(trends.week_start)} · registry snapshot {starts.snapshot_week}</p>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Trends</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          A running list of what is moving in U.S. trials across the nine modalities, recomputed every Monday. Each trend has a minimum count so small numbers do not read as movement, and shows when it first appeared and how many weeks it has held.
        </p>
      </header>

      <section>
        <h2 className="text-lg font-medium text-slate-900">Running list</h2>
        <p className="mb-3 mt-1 max-w-3xl text-sm text-slate-600">{trends.trends.length} trends this week{trends.faded.length ? `, ${trends.faded.length} dropped off since last week` : ''}. Study-start comparisons leave out the newest {LAG} months, which are still filling in.</p>
        {groups.length === 0 && <p className="rounded-xl border border-slate-900/[0.08] bg-white p-5 text-sm text-slate-500">No trends computed yet. The first list is written on Monday.</p>}
        <div className="space-y-6">
          {groups.map(([cat, list]) => (
            <div key={cat}>
              <h3 className="mb-2 text-sm font-medium text-slate-900">{cat}</h3>
              <ul className="divide-y divide-slate-900/[0.05] rounded-xl border border-slate-900/[0.08] bg-white">
                {list.map((t) => (
                  <li key={t.trend_key} className="grid gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[24px_minmax(0,1fr)_120px_150px]">
                    {t.direction === 'down' ? <ArrowDownRight className="h-4 w-4 text-slate-500" /> : <ArrowUpRight className="h-4 w-4" style={{ color: GOLD }} />}
                    <div className="min-w-0 text-slate-800">{t.statement}{t.evidence?.window && <div className="text-xs text-slate-500">{t.evidence.window}</div>}</div>
                    <div className="font-mono text-xs text-slate-600">{t.change_pct !== null ? `${t.change_pct > 0 ? '+' : ''}${Math.round(t.change_pct)}%` : `${t.n ?? ''}`}</div>
                    <div className="text-xs text-slate-500">{t.weeks > 1 ? `${t.weeks} weeks running, since ${dayLabel(t.first_seen)}` : 'New this week'}</div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {trends.faded.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-medium text-slate-900">Dropped off since last week</h3>
              <ul className="rounded-xl border border-slate-900/[0.08] bg-white px-4 py-2 text-sm text-slate-500">
                {trends.faded.map((t) => <li key={t.trend_key} className="py-1">{t.statement}</li>)}
              </ul>
            </div>
          )}
        </div>
      </section>

      <section>
        <h2 className="text-lg font-medium text-slate-900">Projected study starts</h2>
        <p className="mb-4 mt-1 max-w-3xl text-sm text-slate-600">
          Monthly U.S. study starts by modality with a projection for the next {AHEAD} months. The model fits a linear trend and month-of-year pattern to {TRAIN} months of starts, ending {LAG} months ago, then estimates how the newest months will fill in. The shaded band is the model's average error when tested on the 12 months before that. It is a planning aid, not a forecast of record.
        </p>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {models.map((m) => <ProjectionCard key={m.modality} m={m} />)}
        </div>
        {fitted.length > 0 && (
          <p className="mt-3 text-xs text-slate-500">Backtest error (weighted absolute percentage) ranges from {Math.round(Math.min(...fitted.map((m) => m.wape)) * 100)}% to {Math.round(Math.max(...fitted.map((m) => m.wape)) * 100)}% across modalities. Source: ClinicalTrials.gov registry snapshot {starts.snapshot_week}, registered start dates, studies with a U.S. site.</p>
        )}
      </section>
    </div>
  );
}

type Model = {
  modality: string; ok: boolean; reason?: string; months: string[]; actual: number[]; fit: number[]; firstProjected: number; wape: number;
  next: number; lastYear: number;
};

function project(modality: string, s: Starts): Model {
  const [cy, cm] = s.cur_month.split('-').map(Number);
  const months: string[] = [];
  for (let i = 72; i >= 1; i--) { const d = new Date(Date.UTC(cy, cm - 1 - i, 1)); months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`); }
  const byMonth = new Map(s.rows.filter((r) => r.modality === modality).map((r) => [r.month, r.n]));
  const actual = months.map((m) => byMonth.get(m) ?? 0);
  const cutoff = months.length - LAG;                       // first month still filling in
  const base: Model = { modality, ok: false, months, actual, fit: [], firstProjected: cutoff, wape: 0, next: 0, lastYear: 0 };
  const train = actual.slice(cutoff - TRAIN, cutoff);
  if (train.reduce((a, b) => a + b, 0) / TRAIN < 2) return { ...base, reason: 'Too few starts a month to project' };

  const monthIdx = (i: number) => (cm - 1 - 72 + i + 1200) % 12;
  const fitFrom = (end: number) => ols(Array.from({ length: TRAIN }, (_, k) => end - TRAIN + k), (i) => actual[i], monthIdx);
  // Backtest: fit on the 48 months ending 12 months before the cutoff, predict those 12.
  const bt = fitFrom(cutoff - 12);
  let err = 0, tot = 0;
  for (let i = cutoff - 12; i < cutoff; i++) { err += Math.abs(actual[i] - bt(i)); tot += actual[i]; }
  const wape = tot ? err / tot : 1;
  const model = fitFrom(cutoff);
  const total = months.length + AHEAD;
  const fit = Array.from({ length: total }, (_, i) => Math.max(0, model(i)));
  const next = fit.slice(months.length, total).reduce((a, b) => a + b, 0);
  const lastYear = actual.slice(months.length - 12, months.length - 12 + AHEAD).reduce((a, b) => a + b, 0);
  return { ...base, ok: true, fit, wape, next, lastYear };
}

// Least squares with an intercept, a linear trend and 11 month-of-year terms.
function ols(idx: number[], y: (i: number) => number, month: (i: number) => number) {
  const row = (i: number) => [1, i / 12, ...Array.from({ length: 11 }, (_, k) => (month(i) === k + 1 ? 1 : 0))];
  const p = 13, A = Array.from({ length: p }, () => Array(p).fill(0)), b = Array(p).fill(0);
  for (const i of idx) { const x = row(i); for (let r = 0; r < p; r++) { b[r] += x[r] * y(i); for (let c = 0; c < p; c++) A[r][c] += x[r] * x[c]; } }
  for (let r = 0; r < p; r++) A[r][r] += 1e-6;
  const beta = solve(A, b);
  return (i: number) => row(i).reduce((s, v, k) => s + v * beta[k], 0);
}

function solve(A: number[][], b: number[]) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

function ProjectionCard({ m }: { m: Model }) {
  const SHOW = 36;
  const start = m.months.length - SHOW;
  const total = m.months.length + AHEAD;
  if (!m.ok) {
    return (
      <div className="rounded-xl border border-slate-900/[0.08] bg-white p-4">
        <div className="text-sm font-medium text-slate-900">{m.modality}</div>
        <p className="mt-2 text-xs text-slate-500">{m.reason}. {m.actual.slice(-12).reduce((a, b) => a + b, 0)} starts in the last 12 months.</p>
      </div>
    );
  }
  const max = Math.max(...m.actual.slice(start), ...m.fit.slice(start).map((v) => v * (1 + m.wape)), 1);
  const W = 320, H = 110, x = (i: number) => ((i - start) / (total - start - 1)) * W, y = (v: number) => H - (v / max) * H;
  const proj = Array.from({ length: total - m.firstProjected }, (_, k) => m.firstProjected + k);
  const band = [...proj.map((i) => `${x(i)},${y(m.fit[i] * (1 + m.wape))}`), ...[...proj].reverse().map((i) => `${x(i)},${y(m.fit[i] * (1 - m.wape))}`)].join(' ');
  const change = m.lastYear ? Math.round(((m.next - m.lastYear) / m.lastYear) * 100) : null;
  const lastLabel = (iso: string) => `${MON[Number(iso.slice(5, 7)) - 1]} ${iso.slice(2, 4)}`;
  return (
    <div className="rounded-xl border border-slate-900/[0.08] bg-white p-4">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-sm font-medium text-slate-900">{m.modality}</div>
        <div className="font-mono text-xs text-slate-500">±{Math.round(m.wape * 100)}%</div>
      </div>
      <div className="mt-1 text-xs text-slate-600">
        Next {AHEAD} months: about <b className="font-medium text-slate-900">{Math.round(m.next)}</b> starts ({Math.round(m.next * (1 - m.wape))} to {Math.round(m.next * (1 + m.wape))})
        {change !== null && <>, {change >= 0 ? 'up' : 'down'} {Math.abs(change)}% on the same months last year</>}
      </div>
      <svg viewBox={`-2 -4 ${W + 4} ${H + 22}`} className="mt-3 w-full" role="img" aria-label={`${m.modality} monthly starts with projection`}>
        <polygon points={band} fill={GOLD} opacity={0.12} />
        {m.actual.slice(start).map((v, k) => {
          const i = start + k, filling = i >= m.firstProjected;
          return <rect key={i} x={x(i) - 2.5} y={y(v)} width={5} height={H - y(v)} rx={1} fill={filling ? 'none' : '#94a3b8'} stroke={filling ? '#94a3b8' : 'none'} strokeDasharray={filling ? '2 2' : undefined} />;
        })}
        <polyline points={proj.map((i) => `${x(i)},${y(m.fit[i])}`).join(' ')} fill="none" stroke={GOLD} strokeWidth={1.75} strokeDasharray="4 3" />
        <line x1={0} x2={W} y1={H} y2={H} stroke="#e2e8f0" />
        <text x={0} y={H + 14} fontSize={9} fill="#64748b">{lastLabel(m.months[start])}</text>
        <text x={x(m.months.length - 1)} y={H + 14} fontSize={9} fill="#64748b" textAnchor="middle">{lastLabel(m.months[m.months.length - 1])}</text>
        <text x={W} y={H + 14} fontSize={9} fill={GOLD} textAnchor="end">projection</text>
      </svg>
      <div className="mt-1 flex gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-slate-400" />Registered starts</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm border border-dashed border-slate-400" />Still filling in</span>
      </div>
    </div>
  );
}
