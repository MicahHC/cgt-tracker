// Shared trial filter definitions, so the pipeline grid, the Trials list and
// the trial_market_summary function count exactly the same studies.

export const PHASE_GROUPS: { label: string; phases: string[] }[] = [
  { label: 'Phase 1', phases: ['EARLY_PHASE1', 'PHASE1'] },
  { label: 'Phase 1/2', phases: ['PHASE1, PHASE2'] },
  { label: 'Phase 2', phases: ['PHASE2'] },
  { label: 'Phase 2/3', phases: ['PHASE2, PHASE3'] },
  { label: 'Phase 3', phases: ['PHASE3'] },
  { label: 'Phase 4', phases: ['PHASE4'] },
  { label: 'Not phased', phases: ['NA', ''] },
];

export const phasesFor = (group: string) => PHASE_GROUPS.find((g) => g.label === group)?.phases ?? [];

// "Active" matches the pipeline grid: recruiting, not yet recruiting,
// enrolling by invitation, or active but no longer recruiting.
export const ACTIVE_STATUSES = ['RECRUITING', 'NOT_YET_RECRUITING', 'ENROLLING_BY_INVITATION', 'ACTIVE_NOT_RECRUITING'];
export const ACTIVE = 'ACTIVE';

// Modality filter value meaning "any of the nine PFM modalities", which is what
// a grid column counts.
export const ALL_PFM = 'ALL_PFM';

export const PFM_MODALITY_ORDER = [
  'Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic', 'Checkpoint inhibitor / IO',
  'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide',
];

// Hands a grid selection to the Trials page through the address bar; Trials
// reads it once on open and then clears it.
export function trialLinkParams(sel: { modality?: string | null; phase?: string | null; status?: string | null }) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries({ modality: sel.modality, phase: sel.phase, status: sel.status })) {
    if (v) url.searchParams.set(k, v); else url.searchParams.delete(k);
  }
  window.history.replaceState({}, '', url);
}
export function readTrialLinkParams() {
  const url = new URL(window.location.href);
  return { modality: url.searchParams.get('modality') ?? '', phase: url.searchParams.get('phase') ?? '', status: url.searchParams.get('status') ?? '' };
}
// Called after the Trials page has read the selection, so a later visit
// starts unfiltered.
export function clearTrialLinkParams() {
  const url = new URL(window.location.href);
  if (!['modality', 'phase', 'status'].some((k) => url.searchParams.has(k))) return;
  ['modality', 'phase', 'status'].forEach((k) => url.searchParams.delete(k));
  window.history.replaceState({}, '', url);
}
