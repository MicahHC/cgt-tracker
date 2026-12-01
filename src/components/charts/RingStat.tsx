import { useMemo } from 'react';
import { EChart } from './EChart';
import { chartTheme, hGrad, reducedMotion } from './chartTheme';

// One value against a whole: a flat ring with a rounded, gradient stroke.
export function RingStat({ value, total, label }: { value: number; total: number; label: string }) {
  const t = chartTheme();
  const share = total > 0 ? value / total : 0;
  const option = useMemo(() => ({
    animation: !reducedMotion(), animationDuration: 1200,
    series: [{
      type: 'pie', radius: ['78%', '92%'], silent: true, startAngle: 90, label: { show: false },
      itemStyle: { borderRadius: 20 },
      data: [
        { value, itemStyle: { color: hGrad(t.accent, t.accentDeep), shadowBlur: t.dark ? 16 : 0, shadowColor: t.accent } },
        { value: Math.max(total - value, 0), itemStyle: { color: t.track } },
      ],
    }],
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [value, total]);
  return (
    <div className="relative h-36 w-36 shrink-0">
      <EChart option={option} className="h-36" ariaLabel={`${label}: ${Math.round(share * 100)}%`} />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="kpi-figure text-3xl tabular-nums text-slate-900">{Math.round(share * 100)}%</span>
        <span className="mt-0.5 max-w-[88px] text-center text-xs leading-tight text-slate-500">{label}</span>
      </div>
    </div>
  );
}
