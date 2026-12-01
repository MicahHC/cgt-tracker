// Study-start momentum and a simple projection, per modality, from monthly
// registered start dates (U.S. snapshot). The newest LAG months are still
// filling in because studies are often registered after they start, so they
// are left out of comparisons and fitted instead.

export const LAG = 3;
const TRAIN = 48;
export const AHEAD = 6;

export type MonthlyStarts = { snapshot_week: string; cur_month: string; rows: { modality: string; month: string; n: number }[] };
export type Momentum = {
  modality: string; last12: number; prior12: number; change: number | null;
  projected: number | null; projectedLow: number | null; projectedHigh: number | null; lastYearSame: number; error: number | null;
  series: number[]; months: string[];
};

export function momentum(modality: string, s: MonthlyStarts): Momentum {
  const [cy, cm] = s.cur_month.split('-').map(Number);
  const months: string[] = [];
  for (let i = 72; i >= 1; i--) { const d = new Date(Date.UTC(cy, cm - 1 - i, 1)); months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`); }
  const by = new Map(s.rows.filter((r) => r.modality === modality).map((r) => [r.month, r.n]));
  const series = months.map((m) => by.get(m) ?? 0);
  const cut = months.length - LAG;
  const sum = (a: number, b: number) => series.slice(a, b).reduce((x, y) => x + y, 0);
  const last12 = sum(cut - 12, cut), prior12 = sum(cut - 24, cut - 12);
  const base: Momentum = { modality, last12, prior12, change: prior12 >= 10 ? (last12 - prior12) / prior12 : null, projected: null, projectedLow: null, projectedHigh: null, lastYearSame: sum(months.length - 12, months.length - 12 + AHEAD), error: null, series, months };
  if (sum(cut - TRAIN, cut) / TRAIN < 2) return base;

  const moy = (i: number) => (cm - 1 - 72 + i + 1200) % 12;
  const fit = (end: number) => ols(Array.from({ length: TRAIN }, (_, k) => end - TRAIN + k), (i) => series[i], moy);
  const bt = fit(cut - 12);
  let err = 0, tot = 0;
  for (let i = cut - 12; i < cut; i++) { err += Math.abs(series[i] - bt(i)); tot += series[i]; }
  const error = tot ? err / tot : 1;
  const model = fit(cut);
  let projected = 0;
  for (let i = months.length; i < months.length + AHEAD; i++) projected += Math.max(0, model(i));
  return { ...base, projected, projectedLow: projected * (1 - error), projectedHigh: projected * (1 + error), error };
}

// Least squares: intercept, linear trend, 11 month-of-year terms.
function ols(idx: number[], y: (i: number) => number, month: (i: number) => number) {
  const row = (i: number) => [1, i / 12, ...Array.from({ length: 11 }, (_, k) => (month(i) === k + 1 ? 1 : 0))];
  const p = 13, A = Array.from({ length: p }, () => Array(p).fill(0)), b = Array(p).fill(0);
  for (const i of idx) { const x = row(i); for (let r = 0; r < p; r++) { b[r] += x[r] * y(i); for (let c = 0; c < p; c++) A[r][c] += x[r] * x[c]; } }
  for (let r = 0; r < p; r++) A[r][r] += 1e-6;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < p; c++) {
    let piv = c; for (let r = c + 1; r < p; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < p; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= p; k++) M[r][k] -= f * M[c][k]; }
  }
  const beta = M.map((r, i) => r[p] / r[i]);
  return (i: number) => row(i).reduce((s, v, k) => s + v * beta[k], 0);
}
