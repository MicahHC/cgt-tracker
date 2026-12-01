import { useMemo } from 'react';
import { EChart } from './EChart';
import { axisBase, chartTheme, tooltipBase, vGrad } from './chartTheme';

// Chart kit for the PFM dark-glass panels, following the Supreme data-design
// rules: bars and areas start at zero, donuts hold 2 to 5 parts, every delta
// names what it is compared with, and every chart has a hover readout.

export type Slice = { name: string; value: number; color?: string };

// Series colors on the navy panels: signal yellow leads, then blues and ice.
export function palette() {
  const t = chartTheme();
  return [t.accent, t.blue[0], t.ice[1], t.blue[2], t.neutral[0]];
}

export function Donut({ items, center, sub, height = 'h-56', onSelect, stack }: { items: Slice[]; center: string; sub: string; height?: string; onSelect?: (name: string) => void; stack?: boolean }) {
  const option = useMemo(() => {
    const t = chartTheme(), pal = palette();
    return {
      tooltip: { ...tooltipBase(t), trigger: 'item', formatter: (p: { name: string; value: number; percent: number }) => `${p.name}<br/><b>${p.value.toLocaleString()}</b> · ${p.percent.toFixed(0)}%` },
      series: [{
        type: 'pie', radius: ['62%', '84%'], center: ['50%', '50%'], avoidLabelOverlap: true, label: { show: false },
        itemStyle: { borderColor: t.bg, borderWidth: 2, borderRadius: 3 },
        emphasis: { scale: true, scaleSize: 4 },
        data: items.map((i, k) => ({ name: i.name, value: i.value, itemStyle: { color: i.color ?? pal[k % pal.length] } })).filter((d) => d.value > 0),
      }],
    };
  }, [items]);
  const total = items.reduce((a, i) => a + i.value, 0);
  const pal = palette();
  return (
    <div className={`grid items-center gap-4 ${stack ? '' : 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'}`}>
      <div className={`relative ${height}`}>
        <EChart option={option} className="h-full" ariaLabel={`${sub}: ${items.map((i) => `${i.name} ${i.value}`).join(', ')}`} onEvents={onSelect ? { click: (p) => onSelect((p as { name: string }).name) } : undefined} />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="kpi-figure font-mono text-3xl tabular-nums text-slate-900">{center}</span>
          <span className="text-xs text-slate-500">{sub}</span>
        </div>
      </div>
      <ul className="space-y-2 text-sm">
        {items.map((i, k) => (
          <li key={i.name} className="grid grid-cols-[12px_minmax(0,1fr)_auto_44px] items-center gap-2">
            <i className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color ?? pal[k % pal.length] }} />
            <span className="truncate text-slate-700">{i.name}</span>
            <span className="font-mono tabular-nums text-slate-900">{i.value.toLocaleString()}</span>
            <span className="text-right font-mono text-xs tabular-nums text-slate-500">{total ? Math.round((i.value / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// One value as a share of a whole, drawn as a ring.
export function Ring({ value, total, label, sub }: { value: number; total: number; label: string; sub: string }) {
  const option = useMemo(() => {
    const t = chartTheme();
    return {
      tooltip: { ...tooltipBase(t), trigger: 'item', formatter: (p: { name: string; value: number }) => `${p.name}: <b>${p.value.toLocaleString()}</b>` },
      series: [{
        type: 'pie', radius: ['70%', '86%'], startAngle: 90, label: { show: false }, silent: false,
        itemStyle: { borderRadius: 6 },
        data: [{ name: label, value, itemStyle: { color: t.accent } }, { name: 'Other', value: Math.max(0, total - value), itemStyle: { color: t.track } }],
      }],
    };
  }, [value, total, label]);
  const share = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="relative h-44">
      <EChart option={option} className="h-full" ariaLabel={`${label}: ${share}% (${value} of ${total})`} />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="kpi-figure font-mono text-3xl tabular-nums text-slate-900">{share}%</span>
        <span className="text-xs text-slate-500">{sub}</span>
      </div>
    </div>
  );
}

// Area trend over weeks or months, one or two series, axis from zero.
export function AreaTrend({ x, series, height = 'h-64' }: { x: string[]; series: { name: string; data: number[]; color?: string }[]; height?: string }) {
  const option = useMemo(() => {
    const t = chartTheme(), pal = palette();
    return {
      grid: { left: 36, right: 12, top: 16, bottom: 28 },
      tooltip: { ...tooltipBase(t), trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: t.faint } } },
      xAxis: { type: 'category', data: x, boundaryGap: false, ...axisBase(t), splitLine: { show: false } },
      yAxis: { type: 'value', min: 0, minInterval: 1, ...axisBase(t) },
      series: series.map((s, k) => {
        const c = s.color ?? pal[k];
        return { name: s.name, type: 'line', smooth: 0.35, symbol: 'circle', symbolSize: 6, showSymbol: false, data: s.data,
          lineStyle: { width: 2, color: c }, itemStyle: { color: c }, areaStyle: { color: vGrad(c, k === 0 ? 0.35 : 0.12) } };
      }),
    };
  }, [x, series]);
  return <EChart option={option} className={height} ariaLabel={series.map((s) => `${s.name}: ${s.data.join(', ')}`).join('; ')} />;
}

// Tiny inline trend for a scorecard. Plain SVG, no axes.
export function Spark({ data, color = '#a27c08', height = 28 }: { data: number[]; color?: string; height?: number }) {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1), w = 100;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${height - (v / max) * (height - 2) - 1}`);
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }} aria-hidden>
      <polyline points={`0,${height} ${pts.join(' ')} ${w},${height}`} fill={color} opacity={0.12} />
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <circle cx={w} cy={pts[pts.length - 1].split(',')[1]} r={2} fill={color} />
    </svg>
  );
}

// A scorecard: label, figure, change with its comparison, optional spark.
export function Scorecard({ label, value, delta, vs, spark, hero }: { label: string; value: string; delta?: number | null; vs?: string; spark?: number[]; hero?: boolean }) {
  const up = (delta ?? 0) >= 0;
  return (
    <div className="stat-card flex flex-col rounded-2xl border border-slate-900/[0.08] bg-white p-5">
      <div className="text-[13px] text-slate-600">{label}</div>
      <div className="mt-2 text-[34px] font-light leading-none tracking-[-0.02em] tabular-nums" style={{ color: hero ? '#a27c08' : '#0f172a' }}>{value}</div>
      <div className="mt-2 min-h-4 text-xs">
        {delta !== undefined && delta !== null
          ? <><span className={up ? 'text-emerald-700' : 'text-red-700'}>{up ? '▲' : '▼'} {Math.abs(Math.round(delta * 100))}%</span> <span className="text-slate-500">{vs}</span></>
          : <span className="text-slate-500">{vs}</span>}
      </div>
      {spark && <div className="mt-auto pt-3"><Spark data={spark} color={hero ? '#a27c08' : '#64748b'} /></div>}
    </div>
  );
}

// Ranked horizontal bars with values, longest first.
export function Ranked({ rows, color = 'bg-teal-600' }: { rows: { label: string; value: number }[]; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {[...rows].sort((a, b) => b.value - a.value).map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,160px)_minmax(0,1fr)_36px] items-center gap-3 text-sm" title={`${r.label}: ${r.value}`}>
          <span className="truncate text-slate-700">{r.label}</span>
          <span className="h-2.5 rounded-full bg-slate-100"><i className={`block h-full rounded-full ${color}`} style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="text-right font-mono tabular-nums text-slate-900">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}
