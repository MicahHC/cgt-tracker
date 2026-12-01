import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { EChart } from './charts/EChart';
import { axisBase, chartTheme, reducedMotion, rgba, tooltipBase, type TooltipParam } from './charts/chartTheme';

type Momentum = { modality: string; last12: number; prior12: number };
type Sponsor = { sponsor_name: string; sponsor_class: string | null; starts: number; top_modality: string; modalities: number };
type Cell = { modality: string; phase_group: string; n: number };
type Summary = { snapshot_week: string; last12_from: string; last12_to: string; prior12_from: string; momentum: Momentum[]; sponsors: Sponsor[]; pipeline: Cell[]; active_total: number };

const PHASES = ['Phase 1', 'Phase 1/2', 'Phase 2', 'Phase 2/3', 'Phase 3', 'Phase 4', 'Not phased'];
const MODALITY_ORDER = ['Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic', 'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide'];
const SHORT: Record<string, string> = {
  'AAV & viral vector gene therapy': 'AAV & viral vector',
  'mAb & large-molecule biologic': 'mAb & large molecule',
  'Small molecule targeted therapy': 'Small molecule',
  'Checkpoint inhibitor / IO': 'Checkpoint / IO',
  'Peptide & oligonucleotide': 'Peptide & oligo',
};
const short = (s: string) => SHORT[s] ?? s;
const CLASS: Record<string, string> = { INDUSTRY: 'Industry', NIH: 'NIH', OTHER: 'Academic / hospital', OTHER_GOV: 'Government', FED: 'Federal', NETWORK: 'Network', INDIV: 'Individual', AMBIG: 'Unclear' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (iso: string) => { const [y, m] = iso.split('-'); return `${MONTHS[Number(m) - 1]} ${y}`; };
// The window end is the first day of the following month, so the last month shown is the one before it.
const monthBefore = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${MONTHS[11]} ${y - 1}` : `${MONTHS[m - 2]} ${y}`; };
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function MarketSignals() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase.rpc('trial_market_summary').then(({ data: d, error: e }) => { if (e) setError(e.message); else setData(d as Summary); });
  }, []);

  if (error) return <p role="alert" className="text-sm text-red-700">Registry signals unavailable: {error}</p>;
  if (!data) return <div className="h-[420px] animate-pulse rounded-2xl bg-slate-100" aria-label="Loading registry signals" />;

  const span = `${monthYear(data.last12_from)} to ${monthBefore(data.last12_to)}`;
  const priorWindow = `${monthYear(data.prior12_from)} to ${monthBefore(data.last12_from)}`;

  return (
    <section aria-labelledby="signals-title" className="space-y-6">
      <div>
        <div className="font-mono text-xs text-slate-500">ClinicalTrials.gov · {data.snapshot_week} · nine PFM modalities</div>
        <h2 id="signals-title" className="mt-1 text-xl font-medium tracking-[-0.01em] text-slate-900">Registry signals</h2>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">Where U.S. development activity is moving, from the complete weekly registry snapshot. These are observed studies, not buyer demand</p>
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6">
          <MomentumChart rows={data.momentum} window={span} priorWindow={priorWindow} />
        </div>
        <div className="chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6">
          <SponsorList rows={data.sponsors} window={span} />
        </div>
      </div>
      <div className="chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6">
        <PipelineGrid cells={data.pipeline} total={data.active_total} />
      </div>
    </section>
  );
}

// Dumbbell: prior 12 months (hollow) to the last 12 months (filled). Gains
// carry the accent; declines stay neutral so the eye lands on growth.
function MomentumChart({ rows, window, priorWindow }: { rows: Momentum[]; window: string; priorWindow: string }) {
  const t = chartTheme();
  const sorted = useMemo(() => [...rows].sort((a, b) => a.last12 - b.last12), [rows]);
  const totalNow = rows.reduce((a, r) => a + r.last12, 0);
  const totalPrior = rows.reduce((a, r) => a + r.prior12, 0);
  const growers = rows.filter((r) => r.last12 > r.prior12).sort((a, b) => (b.last12 - b.prior12) - (a.last12 - a.prior12));
  const fallers = rows.filter((r) => r.last12 < r.prior12).sort((a, b) => (a.last12 - a.prior12) - (b.last12 - b.prior12));

  const option = useMemo(() => {
    const up = (r: Momentum) => r.last12 >= r.prior12;
    return {
      animation: !reducedMotion(), animationDuration: 900,
      textStyle: { fontFamily: t.sans, color: t.text },
      grid: { left: 8, right: 72, top: 8, bottom: 8, containLabel: true },
      tooltip: {
        ...tooltipBase(t), trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: t.grid } },
        formatter: (ps: TooltipParam[]) => {
          const r = sorted[ps[0].dataIndex];
          const d = r.last12 - r.prior12;
          return `<div style="font-weight:500;margin-bottom:6px">${r.modality}</div><div style="display:flex;justify-content:space-between;gap:16px"><span>${window}</span><b style="font-family:${t.mono};font-weight:500">${r.last12}</b></div><div style="display:flex;justify-content:space-between;gap:16px;color:${t.muted}"><span>${priorWindow}</span><span style="font-family:${t.mono}">${r.prior12}</span></div><div style="margin-top:6px;font-family:${t.mono};color:${d > 0 ? t.accent : t.muted}">${signed(d)} starts${r.prior12 ? ` (${signed(Math.round((d / r.prior12) * 100))}%)` : ''}</div>`;
        },
      },
      xAxis: { ...axisBase(t), type: 'value', min: 0 },
      yAxis: { ...axisBase(t), type: 'category', data: sorted.map((r) => short(r.modality)), splitLine: { show: false }, axisLabel: { ...axisBase(t).axisLabel, fontFamily: t.sans, fontSize: 12, color: t.text } },
      series: [
        { type: 'bar', stack: 'range', silent: true, barWidth: 4, itemStyle: { color: 'transparent' }, data: sorted.map((r) => Math.min(r.last12, r.prior12)) },
        { type: 'bar', stack: 'range', silent: true, barWidth: 4, data: sorted.map((r) => ({ value: Math.abs(r.last12 - r.prior12), itemStyle: { color: up(r) ? rgba(t.accent, 0.55) : rgba(t.blue[1], 0.4), borderRadius: 2 } })) },
        // The value label sits on whichever point is further right, so it never overlaps the other point.
        { name: 'Prior 12 months', type: 'scatter', symbolSize: 11, z: 3, data: sorted.map((r) => ({ value: r.prior12, label: { show: !up(r) } })), itemStyle: { color: t.dark ? '#0f1c31' : '#fff', borderColor: t.blue[1], borderWidth: 2 }, label: { show: true, position: 'right', distance: 10, fontFamily: t.mono, fontSize: 11, color: t.text, rich: { d: { color: t.muted, fontFamily: t.mono, fontSize: 11 } }, formatter: (p: { dataIndex: number }) => { const r = sorted[p.dataIndex]; return `${r.last12}  {d|${signed(r.last12 - r.prior12)}}`; } } },
        {
          name: 'Last 12 months', type: 'scatter', symbolSize: 13,
          data: sorted.map((r) => ({ value: r.last12, label: { show: up(r) }, itemStyle: { color: up(r) ? t.accent : t.blue[1], shadowBlur: t.dark && up(r) ? 12 : 0, shadowColor: t.accent } })),
          z: 4,
          label: { show: true, position: 'right', distance: 10, fontFamily: t.mono, fontSize: 11, color: t.text, rich: { d: { color: t.muted, fontFamily: t.mono, fontSize: 11 } }, formatter: (p: { dataIndex: number }) => { const r = sorted[p.dataIndex]; return `${r.last12}  {d|${signed(r.last12 - r.prior12)}}`; } },
        },
      ],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted]);

  return (
    <div>
      <h3 className="text-base font-medium text-slate-900">Modality momentum</h3>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        Study starts, {window} vs {priorWindow}: {totalNow.toLocaleString()} vs {totalPrior.toLocaleString()}.
        {growers[0] && <> {short(growers[0].modality)} grew most ({signed(growers[0].last12 - growers[0].prior12)})</>}
        {fallers[0] && <>; {short(fallers[0].modality).toLowerCase()} fell most ({signed(fallers[0].last12 - fallers[0].prior12)})</>}.
      </p>
      <EChart option={option} className="mt-4 h-[472px]" ariaLabel={`Study starts by modality, last 12 months vs prior 12: ${rows.map((r) => `${r.modality} ${r.last12} vs ${r.prior12}`).join('; ')}`} />
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-500">
        <span className="flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: t.blue[1] }} />{priorWindow}</span>
        <span className="flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: t.accent }} />{window}, growth</span>
        <span className="flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: t.blue[1] }} />{window}, decline</span>
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-500">Recent months can still rise as late registrations arrive, so small declines are not a firm trend.</p>
    </div>
  );
}

function SponsorList({ rows, window }: { rows: Sponsor[]; window: string }) {
  const t = chartTheme();
  const max = Math.max(...rows.map((r) => r.starts), 1);
  const industry = rows.filter((r) => r.sponsor_class === 'INDUSTRY').length;
  return (
    <div>
      <h3 className="text-base font-medium text-slate-900">Most active sponsors</h3>
      <p className="mt-1 text-sm leading-6 text-slate-600">PFM-modality study starts, {window}. {industry} of the top {rows.length} are industry sponsors</p>
      <ol className="mt-5 space-y-3">
        {rows.map((r, i) => (
          <li key={r.sponsor_name} className="grid grid-cols-[20px_minmax(0,1fr)_36px] items-center gap-x-3">
            <span className="font-mono text-xs tabular-nums text-slate-500">{i + 1}</span>
            <div className="min-w-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-sm text-slate-900">{r.sponsor_name}</span>
                <span className="shrink-0 text-xs text-slate-500">{CLASS[r.sponsor_class ?? ''] ?? 'Sponsor type not reported'}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full" style={{ width: `${(r.starts / max) * 100}%`, background: r.sponsor_class === 'INDUSTRY' ? `linear-gradient(90deg, ${rgba(t.accent, 0.5)}, ${t.accent})` : `linear-gradient(90deg, ${rgba(t.blue[1], 0.45)}, ${t.blue[1]})`, boxShadow: t.dark ? `0 0 10px ${rgba(r.sponsor_class === 'INDUSTRY' ? t.accent : t.blue[1], 0.35)}` : 'none' }} />
              </div>
              <div className="mt-1 truncate text-xs text-slate-500">Mostly {short(r.top_modality)} · {r.modalities} modalities</div>
            </div>
            <span className="text-right font-mono text-sm tabular-nums text-slate-900">{r.starts}</span>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex gap-5 text-xs text-slate-500">
        <span className="flex items-center gap-2"><span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: t.accent }} />Industry</span>
        <span className="flex items-center gap-2"><span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: t.blue[1] }} />Academic, NIH and other</span>
      </div>
    </div>
  );
}

// Active pipeline as a modality × phase grid. Cell strength follows count on a
// square-root scale so the small modalities stay visible next to mAbs.
function PipelineGrid({ cells, total }: { cells: Cell[]; total: number }) {
  const t = chartTheme();
  const get = (m: string, p: string) => cells.find((c) => c.modality === m && c.phase_group === p)?.n ?? 0;
  const max = Math.max(...cells.map((c) => c.n), 1);
  const rowTotal = (m: string) => PHASES.reduce((a, p) => a + get(m, p), 0);
  const colTotal = (p: string) => MODALITY_ORDER.reduce((a, m) => a + get(m, p), 0);
  const late = MODALITY_ORDER.map((m) => ({ m, n: get(m, 'Phase 3') + get(m, 'Phase 2/3') })).sort((a, b) => b.n - a.n)[0];
  return (
    <div>
      <h3 className="text-base font-medium text-slate-900">Active pipeline by phase</h3>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        {total.toLocaleString()} studies recruiting, not yet recruiting, enrolling by invitation or active. Phase 2 is the largest stage ({colTotal('Phase 2').toLocaleString()}){late ? `; ${short(late.m)} has the most late-stage studies (${late.n.toLocaleString()} in Phase 2/3 or 3)` : ''}
      </p>
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[760px] border-separate border-spacing-1 text-sm">
          <thead>
            <tr>
              <th className="w-48 text-left text-xs font-normal text-slate-500"><span className="sr-only">Modality</span></th>
              {PHASES.map((p) => <th key={p} className="px-1 pb-1 text-center text-xs font-normal text-slate-500">{p}</th>)}
              <th className="px-1 pb-1 text-right text-xs font-normal text-slate-500">Total</th>
            </tr>
          </thead>
          <tbody>
            {MODALITY_ORDER.map((m) => (
              <tr key={m}>
                <th scope="row" className="truncate pr-3 text-left text-sm font-normal text-slate-700">{short(m)}</th>
                {PHASES.map((p) => {
                  const n = get(m, p);
                  const k = n ? 0.1 + 0.9 * Math.sqrt(n / max) : 0;
                  return (
                    <td key={p} title={`${m}, ${p}: ${n}`} className="h-10 rounded-md text-center font-mono text-xs tabular-nums"
                      style={{ background: n ? rgba(t.accent, k * (t.dark ? 0.85 : 0.9)) : t.track, color: k > 0.55 ? '#0b1526' : t.text, boxShadow: t.dark && k > 0.7 ? `0 0 14px ${rgba(t.accent, 0.3)}` : 'none' }}>
                      {n || ''}
                    </td>
                  );
                })}
                <td className="pl-2 text-right font-mono text-sm tabular-nums text-slate-900">{rowTotal(m).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-5 text-slate-500">Phase 1 includes early Phase 1. Not phased covers studies the registry lists as not applicable or with no phase.</p>
    </div>
  );
}
