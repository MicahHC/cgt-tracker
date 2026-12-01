import { CgtChangeLog } from '../types/database';
import { ClipboardList } from 'lucide-react';

interface Props {
  changes: CgtChangeLog[];
}

const FIELD: Record<string, string> = {
  phase_regulatory_status: 'Phase / regulatory status', filing_status: 'Filing status', fda_designations: 'FDA designations',
  pdufa_date: 'PDUFA date', clinicaltrials_gov_id: 'ClinicalTrials.gov ID', key_upcoming_catalyst: 'Next milestone',
  catalyst_date: 'Milestone date', clinical_hold: 'Clinical hold', lead_indication: 'Lead indication', target_indication: 'Target indication',
  modality: 'Modality', regulatory_clinical_risk_notes: 'Clinical risk notes', manufacturing_status: 'Manufacturing status',
};

// Clinical and regulatory change log for one asset.
export function AssetHistory({ changes }: Props) {
  return (
    <div className="bg-white rounded-xl border border-slate-900/[0.08] p-5">
      <h2 className="font-medium text-slate-900 mb-3 flex items-center gap-2 text-sm">
        <ClipboardList className="w-4 h-4 text-teal-800" /> Change log
      </h2>
      {changes.length === 0 ? (
        <div className="text-sm text-slate-400 py-4 text-center">No clinical or regulatory changes logged yet.</div>
      ) : (
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {changes.map(c => (
            <div key={c.id} className="border-l-2 border-teal-200 pl-3 py-1">
              <div className="text-sm text-slate-900">
                <span className="font-medium">{FIELD[c.field_changed || ''] ?? c.field_changed}</span>: {' '}
                <span className="text-slate-500 line-through">{c.previous_value || '—'}</span>{' '}
                <span className="text-teal-700">→ {c.new_value || '—'}</span>
              </div>
              {c.why_it_matters && <div className="text-xs text-slate-500">{c.why_it_matters}</div>}
              <div className="text-xs text-slate-400 mt-0.5">{new Date(c.created_at).toLocaleDateString()}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
