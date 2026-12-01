// Shared labels for ClinicalTrials.gov data on the Companies and Catalysts pages.
export const PFM_MODALITIES = [
  'Cell therapy', 'AAV & viral vector gene therapy', 'Radiopharmaceutical', 'Checkpoint inhibitor / IO', 'Antibody-drug conjugate',
  'mAb & large-molecule biologic', 'Small molecule targeted therapy', 'Biosimilar', 'Peptide & oligonucleotide',
];
export const ACTIVE_STATUSES = ['RECRUITING', 'NOT_YET_RECRUITING', 'ENROLLING_BY_INVITATION', 'ACTIVE_NOT_RECRUITING'];
const PHASE: Record<string, string> = { EARLY_PHASE1: 'Early Phase 1', PHASE1: 'Phase 1', 'PHASE1, PHASE2': 'Phase 1/2', PHASE2: 'Phase 2', 'PHASE2, PHASE3': 'Phase 2/3', PHASE3: 'Phase 3', PHASE4: 'Phase 4' };
const STATUS: Record<string, string> = { RECRUITING: 'Recruiting', NOT_YET_RECRUITING: 'Not yet recruiting', ENROLLING_BY_INVITATION: 'Enrolling by invitation', ACTIVE_NOT_RECRUITING: 'Active, not recruiting', COMPLETED: 'Completed' };
export const phaseLabel = (p: string | null) => PHASE[p ?? ''] ?? 'Not phased';
export const statusLabel = (s: string) => STATUS[s] ?? s;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthYear = (iso: string | null) => { if (!iso) return '—'; const [y, m] = iso.split('-').map(Number); return `${MON[m - 1]} ${y}`; };
