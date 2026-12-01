import { useMemo } from 'react';
import { EChart } from './EChart';
import { axisBase, chartTheme, reducedMotion, rgba, tooltipBase, type TooltipParam } from './chartTheme';
import { tierColors, tierSwatch } from './tierColors';

export type StageRow = { segment: string; companies: number; total: number; tiers: { label: string; count: number }[] };

export function StageTierChart({ rows, onSelect }: { rows: StageRow[]; onSelect?: (segment: string) => void }) {
  const t = chartTheme();
  const option = useMemo(() => {
    const labels = rows[0]?.tiers.map((x) => x.label) ?? [];
    const colors = tierColors(t);
    const cats = [...rows].reverse();
    return {
      animation: !reducedMotion(), animationDuration: 1000, animationEasing: 'cubicOut',
      textStyle: { fontFamily: t.sans, color: t.text },
      grid: { left: 8, right: 56, top: 8, bottom: 8, containLabel: true },
      tooltip: {
        ...tooltipBase(t), trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: t.grid } },
        formatter: (ps: TooltipParam[]) => {
          const row = cats[ps[0].dataIndex];
          return `<div style="font-weight:500;margin-bottom:6px">${row.segment} · ${row.total} assets, ${row.companies} companies</div>`
            + ps.filter((p) => Number(p.value) > 0).map((p) => `<div style="display:flex;justify-content:space-between;gap:16px;min-width:190px"><span style="display:flex;gap:8px;align-items:center"><i style="width:8px;height:8px;border-radius:2px;background:${tierSwatch(t)[p.seriesName]}"></i>${p.seriesName}</span><b style="font-family:${t.mono};font-weight:500">${p.value} · ${Math.round((Number(p.value) / row.total) * 100)}%</b></div>`).join('');
        },
      },
      xAxis: { ...axisBase(t), type: 'value', min: 0, axisLabel: { show: false }, splitLine: { show: false } },
      yAxis: {
        ...axisBase(t), type: 'category', data: cats.map((r) => r.segment), splitLine: { show: false },
        axisLabel: { ...axisBase(t).axisLabel, fontFamily: t.sans, fontSize: 13, color: t.text, formatter: (v: string) => `${v}\n{sub|${cats.find((r) => r.segment === v)?.companies ?? 0} companies}`, rich: { sub: { color: t.muted, fontSize: 11, fontFamily: t.sans, padding: [4, 0, 0, 0] } } },
      },
      series: labels.map((label, i) => ({
        name: label, type: 'bar', stack: 'tiers', barWidth: 28, cursor: onSelect ? 'pointer' : 'default',
        animationDelay: (j: number) => j * 80 + i * 40,
        data: cats.map((r) => r.tiers[i].count),
        itemStyle: {
          color: colors[label], borderColor: t.dark ? 'rgba(8,17,31,.9)' : '#fff', borderWidth: 1,
          borderRadius: i === 0 ? [6, 0, 0, 6] : i === labels.length - 1 ? [0, 6, 6, 0] : 0,
          shadowBlur: t.dark && i === 0 ? 14 : 0, shadowColor: rgba(t.accent, 0.6),
        },
        emphasis: { focus: 'series' },
        blur: { itemStyle: { opacity: 0.35 } },
        label: i === labels.length - 1 ? { show: true, position: 'right', distance: 10, color: t.text, fontFamily: t.mono, fontSize: 13, formatter: (p: { dataIndex: number }) => String(cats[p.dataIndex].total) } : undefined,
      })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  return <EChart option={option} className="mt-6 h-[260px]" ariaLabel={rows.map((r) => `${r.segment}: ${r.tiers.filter((x) => x.count).map((x) => `${x.count} ${x.label}`).join(', ')}`).join('; ')}
    onEvents={onSelect ? { click: (p) => onSelect(rows[rows.length - 1 - (p as { dataIndex: number }).dataIndex].segment) } : undefined} />;
}
