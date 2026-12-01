import { ReactNode } from 'react';
import { Tier } from '../../types/database';

// Status is quiet text with a small dot. Color lives in the dot only, so a
// table of priorities reads as data rather than a row of colored pills.
const DOT = {
  accent: 'bg-teal-700',
  accentSoft: 'bg-teal-400',
  warn: 'bg-amber-500',
  risk: 'bg-red-500',
  neutral: 'bg-slate-400',
  faint: 'bg-slate-300',
} as const;
type Tone = keyof typeof DOT;

export function Badge({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-700 ${className}`}>{children}</span>;
}

export function StatusTag({ label, tone = 'neutral', muted = false }: { label: ReactNode; tone?: Tone; muted?: boolean }) {
  return (
    <Badge className={muted ? 'text-slate-500' : ''}>
      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[tone]}`} />
      {label}
    </Badge>
  );
}

function tierTone(tier: Tier | null | undefined): Tone {
  switch (tier) {
    case 'Tier 1': return 'accent';
    case 'Tier 2': return 'accentSoft';
    case 'Watchlist': return 'warn';
    case 'Excluded': return 'risk';
    default: return 'faint';
  }
}

export function TierBadge({ tier }: { tier: Tier | null | undefined }) {
  if (!tier) return <StatusTag label="No launch tier" tone="faint" muted />;
  return <StatusTag label={tier === 'Tier 1' ? 'Priority 1' : tier === 'Tier 2' ? 'Priority 2' : tier} tone={tierTone(tier)} muted={tier === 'Deprioritized'} />;
}

export function SegmentBadge({ segment }: { segment: string }) {
  return <Badge className="text-slate-600">{segment}</Badge>;
}

export function ConfidenceBadge({ level }: { level: string }) {
  return <Badge className="text-slate-600">{level} confidence</Badge>;
}

export function FlagBadge({ label, color = 'red' }: { label: string; color?: 'red' | 'amber' | 'slate' }) {
  return <StatusTag label={label} tone={color === 'red' ? 'risk' : color === 'amber' ? 'warn' : 'neutral'} />;
}

// The product's signature: every sourced fact carries a small mono tag that
// links to its source.
export function SourceTag({ href, children }: { href?: string | null; children: ReactNode }) {
  const body = <span className="font-mono text-xs text-slate-500">{children}{href ? ' ↗' : ''}</span>;
  if (!href) return body;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="rounded-sm transition-colors hover:text-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 [&>span]:hover:text-teal-800">
      {body}
    </a>
  );
}
