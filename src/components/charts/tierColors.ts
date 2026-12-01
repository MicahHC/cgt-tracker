import { ChartTheme, hGrad, rgba } from './chartTheme';

// Priority 1 carries the accent, Priority 2 the second color; everything else
// steps down through quiet neutrals so the two launch tiers read first.
export function tierColors(t: ChartTheme): Record<string, unknown> {
  return {
    'Priority 1': t.dark ? hGrad(t.accentDeep, t.accent) : t.accent,
    'Priority 2': t.dark ? hGrad(rgba(t.blue[0], 0.75), t.blue[1]) : t.accentDeep,
    Watchlist: t.neutral[0],
    Deprioritized: t.neutral[1],
    Excluded: t.neutral[2],
    'On-Market (no launch tier)': t.neutral[3],
  };
}
export function tierSwatch(t: ChartTheme): Record<string, string> {
  return { 'Priority 1': t.accent, 'Priority 2': t.dark ? t.blue[1] : t.accentDeep, Watchlist: t.neutral[0], Deprioritized: t.neutral[1], Excluded: t.neutral[2], 'On-Market (no launch tier)': t.neutral[3] };
}

