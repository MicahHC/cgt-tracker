import { MarketSignals } from './MarketSignals';

// Market intelligence: development activity by modality and sponsor from the
// U.S. registry snapshot.
export function MarketDemandPage() {
  return (
    <div className="space-y-8 pb-10">
      <header>
        <p className="font-mono text-xs text-slate-500">U.S. · ClinicalTrials.gov</p>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Market intelligence</h1>
      </header>
      <MarketSignals />
    </div>
  );
}
