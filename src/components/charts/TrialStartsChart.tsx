import { useEffect, useMemo, useRef, useState } from 'react';
import type { ECharts } from 'echarts/core';
import { supabase } from '../../lib/supabase';
import { EChart } from './EChart';
import { axisBase, chartTheme, reducedMotion, rgba, tooltipBase, vGrad, type TooltipParam } from './chartTheme';

type Row = { m: string; mod: string; area: string; n: number };
type Trend = { snapshot_week: string; total: number; with_start: number; rows: Row[] };
type Layer = { name: string; color: string; group: string; data: number[] };

// The nine PFM modalities, grouped into three families so twelve-plus lines
// read as three colors: gold, blue and ice.
const FAMILIES: { name: string; palette: 'gold' | 'blue' | 'ice'; mods: string[] }[] = [
  { name: 'Cell & gene therapy', palette: 'gold', mods: ['Cell therapy', 'AAV & viral vector gene therapy'] },
  { name: 'Biologics', palette: 'blue', mods: ['mAb & large-molecule biologic', 'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'Biosimilar'] },
  { name: 'Targeted chemistry', palette: 'ice', mods: ['Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide'] },
];
const PFM_MODS = FAMILIES.flatMap((f) => f.mods);
const AREAS: { name: string; tone: ['gold' | 'blue' | 'ice' | 'neutral', number] }[] = [
  { name: 'Oncology', tone: ['gold', 0] },
  { name: 'Autoimmune, inflammation & respiratory', tone: ['blue', 0] },
  { name: 'Neurology & muscle', tone: ['ice', 0] },
  { name: 'Cardiovascular', tone: ['blue', 1] },
  { name: 'Obesity & diabetes', tone: ['ice', 1] },
  { name: 'Infectious disease', tone: ['blue', 2] },
  { name: 'Other', tone: ['neutral', 0] },
];
const SHORT: Record<string, string> = {
  'Autoimmune, inflammation & respiratory': 'Autoimmune & respiratory',
  'AAV & viral vector gene therapy': 'AAV & viral vector',
  'mAb & large-molecule biologic': 'mAb & large molecule',
  'Small molecule targeted therapy': 'Small molecule',
  'Checkpoint inhibitor / IO': 'Checkpoint / IO',
};
const short = (s: string) => SHORT[s] ?? s;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym: string) => { const [y, m] = ym.split('-'); return `${MONTHS[Number(m) - 1]} ${y.slice(2)}`; };

export function TrialStartsChart() {
  const [trend, setTrend] = useState<Trend | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<'modality' | 'area'>('modality');
  const [focus, setFocus] = useState<string | null>(null);
  const chart = useRef<ECharts | null>(null);

  useEffect(() => {
    supabase.rpc('trial_start_trend', { p_months: 25 }).then(({ data, error: e }) => {
      if (e) setError(e.message); else setTrend(data as Trend);
    });
  }, []);

  const t = chartTheme();

  // 24 full months: the function includes the current month, which is still
  // filling in, so it is dropped here.
  const months = useMemo(() => {
    if (!trend) return [] as string[];
    const all = Array.from(new Set(trend.rows.map((r) => r.m))).sort();
    const now = new Date();
    const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const first = all[0];
    if (!first) return [];
    const out: string[] = [];
    const [y0, m0] = first.split('-').map(Number);
    for (let i = 0; ; i++) {
      const d = new Date(Date.UTC(y0, m0 - 1 + i, 1));
      const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      if (ym >= current) break;
      out.push(ym);
    }
    return out.slice(-24);
  }, [trend]);

  const layers: Layer[] = useMemo(() => {
    if (!trend || months.length === 0) return [];
    const idx = new Map(months.map((m, i) => [m, i]));
    const rows = trend.rows.filter((r) => PFM_MODS.includes(r.mod) && idx.has(r.m));
    const series = (key: (r: Row) => string, name: string) => {
      const data = months.map(() => 0);
      for (const r of rows) if (key(r) === name) data[idx.get(r.m)!] += r.n;
      return data;
    };
    if (view === 'modality') {
      return FAMILIES.flatMap((f) => f.mods.map((mod, i) => ({ name: mod, group: f.name, color: t[f.palette][i % t[f.palette].length], data: series((r) => r.mod, mod) })));
    }
    return AREAS.map((a) => ({ name: a.name, group: a.name, color: t[a.tone[0]][a.tone[1]], data: series((r) => r.area, a.name) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trend, months, view]);

  const groups = useMemo(() => {
    const seen = new Map<string, { name: string; color: string; total: number }>();
    for (const l of layers) {
      const g = seen.get(l.group) ?? { name: l.group, color: l.color, total: 0 };
      g.total += l.data.reduce((a, b) => a + b, 0);
      seen.set(l.group, g);
    }
    return Array.from(seen.values());
  }, [layers]);

  const totals = months.map((_, i) => layers.reduce((a, l) => a + l.data[i], 0));
  const grand = totals.reduce((a, b) => a + b, 0);
  const peakIdx = totals.indexOf(Math.max(...totals, 0));
  // The tallest single layer-month, called out on the chart.
  let tallest = { layer: -1, month: -1, value: 0 };
  layers.forEach((l, li) => l.data.forEach((v, mi) => { if (v > tallest.value) tallest = { layer: li, month: mi, value: v }; }));

  const option = useMemo(() => {
    if (layers.length === 0) return null;
    const motion = !reducedMotion();
    return {
      backgroundColor: 'transparent',
      animation: motion, animationDuration: 1200, animationEasing: 'cubicOut',
      textStyle: { fontFamily: t.sans, color: t.text },
      grid: { left: 8, right: 16, top: 64, bottom: 8, containLabel: true },
      tooltip: {
        ...tooltipBase(t), trigger: 'axis', order: 'valueDesc',
        axisPointer: { type: 'line', lineStyle: { color: t.faint, type: 'dashed' } },
        formatter: (ps: TooltipParam[]) => {
          const rows = ps.filter((p) => Number(p.value) > 0).sort((a, b) => Number(b.value) - Number(a.value));
          const sum = rows.reduce((a, p) => a + Number(p.value), 0);
          return `<div style="font-family:${t.mono};font-size:11px;color:${t.muted};margin-bottom:6px">${monthLabel(months[ps[0].dataIndex])} · ${sum} starts</div>`
            + rows.map((p) => `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;min-width:200px"><span style="display:flex;gap:8px;align-items:center"><i style="width:10px;height:4px;border-radius:2px;background:${p.color}"></i>${short(p.seriesName)}</span><b style="font-family:${t.mono};font-weight:500">${p.value}</b></div>`).join('');
        },
      },
      xAxis: { ...axisBase(t), type: 'category', boundaryGap: false, data: months.map(monthLabel), splitLine: { show: false }, axisLabel: { ...axisBase(t).axisLabel, interval: 2 } },
      yAxis: { ...axisBase(t), type: 'value', min: 0, name: 'Study starts per month', nameLocation: 'end', nameGap: 40, nameTextStyle: { color: t.muted, fontFamily: t.sans, fontSize: 12, align: 'left', padding: [0, 0, 0, -8] } },
      series: layers.map((l, i) => ({
        name: l.name, type: 'line', data: l.data, smooth: 0.45, showSymbol: false, symbolSize: 7,
        animationDelay: i * 70,
        lineStyle: { width: 2, color: l.color, shadowBlur: t.dark ? 14 : 0, shadowColor: rgba(l.color, 0.65) },
        itemStyle: { color: l.color, borderColor: t.bg, borderWidth: 2 },
        areaStyle: { color: vGrad(l.color, t.dark ? 0.28 : 0.16, 0.02) },
        emphasis: { focus: 'series', lineStyle: { width: 3 }, areaStyle: { color: vGrad(l.color, t.dark ? 0.45 : 0.28, 0.04) } },
        blur: { lineStyle: { opacity: 0.12 }, areaStyle: { opacity: 0.04 } },
        markPoint: i === tallest.layer ? {
          symbol: 'circle', symbolSize: 10, itemStyle: { color: l.color, borderColor: t.bg, borderWidth: 3, shadowBlur: 16, shadowColor: l.color },
          data: [{ coord: [tallest.month, tallest.value], value: window.innerWidth < 640 ? String(tallest.value) : `${short(l.name)} · ${tallest.value}` }],
          label: { show: true, position: 'top', distance: 12, color: t.text, backgroundColor: t.tooltipBg, borderColor: t.tooltipBorder, borderWidth: 1, borderRadius: 8, padding: [5, 8], fontFamily: t.mono, fontSize: 11 },
        } : undefined,
      })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, months]);

  // Hovering a legend entry isolates that group's layers.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    c.dispatchAction({ type: 'downplay' });
    if (focus) {
      const idx = layers.map((l, i) => (l.group === focus ? i : -1)).filter((i) => i >= 0);
      c.dispatchAction({ type: 'highlight', seriesIndex: idx });
    }
  }, [focus, layers]);

  if (error) return <p role="alert" className="text-sm text-red-700">Trial start trend unavailable: {error}</p>;
  if (!trend) return <div className="h-[380px] animate-pulse rounded-xl bg-slate-100/60" aria-label="Loading trial starts" />;

  const leader = [...groups].sort((a, b) => b.total - a.total)[0];
  const first = months[0], last = months[months.length - 1];

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-xl font-medium tracking-[-0.01em] text-slate-900">Trial starts landscape</h2>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">
            U.S. registry studies in the nine PFM modalities by start month, {first && monthLabel(first)} to {last && monthLabel(last)}: {grand.toLocaleString()} starts.
            {peakIdx >= 0 && totals[peakIdx] > 0 && <> The busiest month is {monthLabel(months[peakIdx])} with {totals[peakIdx]}; {leader ? `${short(leader.name).toLowerCase()} leads overall with ${leader.total.toLocaleString()}` : ''}.</>}
          </p>
        </div>
        <div role="tablist" aria-label="Group trial starts" className="flex rounded-full border border-slate-900/[0.08] bg-slate-100/70 p-1">
          {(['modality', 'area'] as const).map((v) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => { setView(v); setFocus(null); }}
              className={`rounded-full px-4 py-1.5 text-sm transition-colors ${view === v ? 'bg-teal-700 font-medium text-white' : 'text-slate-600 hover:text-slate-900'}`}>
              {v === 'modality' ? 'By modality' : 'By therapeutic area'}
            </button>
          ))}
        </div>
      </div>

      <EChart option={option} className="mt-4 h-[380px]" onReady={(c) => { chart.current = c; }} ariaLabel={`Monthly study starts by ${view}, ${grand} starts across ${months.length} months`} />

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2" onMouseLeave={() => setFocus(null)}>
        {groups.map((g) => (
          <button key={g.name} onMouseEnter={() => setFocus(g.name)} onFocus={() => setFocus(g.name)} onBlur={() => setFocus(null)}
            className={`flex items-center gap-2.5 text-sm transition-opacity ${focus && focus !== g.name ? 'opacity-40' : ''}`}>
            <span aria-hidden className="h-2.5 w-7 rounded-full" style={{ background: `linear-gradient(90deg, ${g.color}, ${rgba(g.color, 0.55)})`, boxShadow: t.dark ? `0 0 10px ${rgba(g.color, 0.5)}` : 'none' }} />
            <span className="text-slate-700">{short(g.name)}</span>
            <span className="font-mono text-xs tabular-nums text-slate-500">{g.total.toLocaleString()}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs leading-5 text-slate-500">
        Hover a layer to isolate it. Layers overlap; they are not stacked. Start dates are as registered, including anticipated starts for studies not yet recruiting; {trend.with_start.toLocaleString()} of {trend.total.toLocaleString()} studies in the {trend.snapshot_week} snapshot report one.
      </p>
    </div>
  );
}
