import { isPfm } from '../../lib/theme';

// Chart tokens for the active theme. PFM follows the Supreme dark-glass chart
// style in the PFM palette: signal yellow leads, blues and ice whites follow.
export interface ChartTheme {
  dark: boolean;
  text: string; muted: string; faint: string; grid: string; track: string;
  tooltipBg: string; tooltipBorder: string; bg: string;
  accent: string; accentDeep: string;
  sans: string; mono: string;
  gold: string[]; blue: string[]; ice: string[]; neutral: string[];
}

export function chartTheme(): ChartTheme {
  if (isPfm()) {
    return {
      dark: true,
      text: '#f2f4f7', muted: '#8a9cb6', faint: 'rgba(242,244,247,.38)', grid: 'rgba(242,244,247,.08)', track: 'rgba(242,244,247,.07)',
      tooltipBg: 'rgba(9,18,34,.94)', tooltipBorder: 'rgba(242,244,247,.14)', bg: '#0f1c31',
      accent: '#fed302', accentDeep: '#b0880f',
      sans: '"IBM Plex Sans", sans-serif', mono: '"IBM Plex Mono", monospace',
      gold: ['#fed302', '#e0a800', '#f6e27a'],
      blue: ['#2f7bff', '#64a0ff', '#1d5cd6', '#9cc2ff'],
      ice: ['#cfe8f5', '#93c6e2', '#eef7fb'],
      neutral: ['#5b7090', '#3d5170', '#2a3a55', '#1d2b43'],
    };
  }
  return {
    dark: false,
    text: '#171c1b', muted: '#6f7775', faint: 'rgba(23,28,27,.4)', grid: 'rgba(23,28,27,.07)', track: '#f1f3f2',
    tooltipBg: 'rgba(255,255,255,.97)', tooltipBorder: 'rgba(23,28,27,.12)', bg: '#ffffff',
    accent: '#0f766e', accentDeep: '#5eead4',
    sans: '"IBM Plex Sans", sans-serif', mono: '"IBM Plex Mono", monospace',
    gold: ['#0f766e', '#14b8a6', '#99f6e4'],
    blue: ['#525a58', '#6f7775', '#3b4241', '#9aa19f'],
    ice: ['#9aa19f', '#cdd2d0', '#e3e6e5'],
    neutral: ['#9aa19f', '#cdd2d0', '#e3e6e5', '#f1f3f2'],
  };
}

export const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};
export const vGrad = (c: string, top: number, bottom = 0) => ({ type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: rgba(c, top) }, { offset: 1, color: rgba(c, bottom) }] });
export const hGrad = (a: string, b: string) => ({ type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: a }, { offset: 1, color: b }] });

export function tooltipBase(t: ChartTheme) {
  return {
    confine: true, backgroundColor: t.tooltipBg, borderColor: t.tooltipBorder, borderWidth: 1, padding: [10, 12],
    extraCssText: 'border-radius:12px;backdrop-filter:blur(14px);box-shadow:0 16px 40px -14px rgba(0,0,0,.5);',
    textStyle: { color: t.text, fontSize: 12, fontFamily: t.sans },
  };
}
export function axisBase(t: ChartTheme) {
  return {
    axisLine: { show: false }, axisTick: { show: false },
    axisLabel: { color: t.muted, fontFamily: t.mono, fontSize: 11, margin: 12 },
    splitLine: { show: true, lineStyle: { color: t.grid, type: 'dashed' as const } },
  };
}
export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type TooltipParam = { value: number | string; seriesName: string; color: string; dataIndex: number };
