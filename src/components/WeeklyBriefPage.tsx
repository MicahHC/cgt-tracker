import type { PageKey } from './Layout';
import { FitBrief } from './FitBrief';

// The weekly brief is the trial fit brief: new U.S. ClinicalTrials.gov
// registrations screened against the PFM fit rules, refreshed daily and
// closed out every Monday.
export function WeeklyBriefPage({ onNavigate }: { onNavigate: (p: PageKey) => void }) {
  return <FitBrief onNavigate={onNavigate} />;
}
