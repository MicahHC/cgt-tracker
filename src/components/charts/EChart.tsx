import { useEffect, useRef } from 'react';
import type { ECharts, EChartsCoreOption } from 'echarts/core';

type Handler = (params: unknown, chart: ECharts) => void;

// Thin React wrapper: loads ECharts on demand, redraws when the option
// changes, resizes with its box, and exposes the instance for hover links.
export function EChart({ option, className = 'h-80', onEvents, onReady, ariaLabel }: {
  option: object | null;
  className?: string;
  onEvents?: Record<string, Handler>;
  onReady?: (chart: ECharts) => void;
  ariaLabel: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const events = useRef(onEvents);
  events.current = onEvents;

  useEffect(() => {
    let disposed = false;
    let ro: ResizeObserver | null = null;
    import('./echartsSetup').then(({ default: echarts }) => {
      if (disposed || !el.current) return;
      const c = echarts.init(el.current, undefined, { renderer: 'canvas' });
      chart.current = c;
      ro = new ResizeObserver(() => c.resize());
      ro.observe(el.current);
      for (const name of ['click', 'mouseover', 'mouseout', 'globalout']) {
        c.on(name, (p: unknown) => events.current?.[name]?.(p, c));
      }
      if (option) c.setOption(option as EChartsCoreOption, true);
      onReady?.(c);
    });
    return () => { disposed = true; ro?.disconnect(); chart.current?.dispose(); chart.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (chart.current && option) chart.current.setOption(option as EChartsCoreOption, true); }, [option]);

  return <div ref={el} role="img" aria-label={ariaLabel} className={`w-full ${className}`} />;
}
