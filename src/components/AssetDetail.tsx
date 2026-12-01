import { parseDateOnly } from '../lib/weekLabels';
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useRealtimeRefresh } from '../lib/useRealtimeRefresh';
import { CgtAsset, CgtAssetSource, CgtChangeLog, CgtCompany } from '../types/database';
import { useAuth } from '../contexts/AuthContext';
import { ArrowLeft, Pencil, Lock, Unlock, Building2, ExternalLink } from 'lucide-react';
import { FlagBadge } from './ui/Badge';
import { AssetEditForm } from './AssetEditForm';
import { AssetSources } from './AssetSources';
import { AssetHistory } from './AssetHistory';

const SKIP_FIELDS = /score|tier|segment|launch|commercial|confidence|market|no_us_path|timeline_over|abm/i;

interface Props {
  assetId: string;
  onBack: () => void;
}

export function AssetDetail({ assetId, onBack }: Props) {
  const { user, role } = useAuth();
  const canEdit = role === 'admin' || role === 'analyst';
  const [asset, setAsset] = useState<CgtAsset | null>(null);
  const [company, setCompany] = useState<CgtCompany | null>(null);
  const [sources, setSources] = useState<CgtAssetSource[]>([]);
  const [changes, setChanges] = useState<CgtChangeLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);

  useEffect(() => { load(); }, [assetId]);

  useRealtimeRefresh(
    ['cgt_assets', 'cgt_asset_sources', 'cgt_change_log', 'cgt_companies'],
    () => load()
  );

  async function load() {
    setLoading(true);
    const { data: a } = await supabase.from('cgt_assets').select('*').eq('id', assetId).maybeSingle();
    setAsset(a as CgtAsset | null);
    if (a) {
      const [{ data: c }, { data: srcs }, { data: chgs }] = await Promise.all([
        supabase.from('cgt_companies').select('*').eq('id', (a as CgtAsset).company_id).maybeSingle(),
        supabase.from('cgt_asset_sources').select('*').eq('asset_id', assetId).order('source_date', { ascending: false }),
        supabase.from('cgt_change_log').select('*').eq('asset_id', assetId).order('created_at', { ascending: false }),
      ]);
      setCompany(c as CgtCompany | null);
      setSources((srcs as CgtAssetSource[]) || []);
      // Only clinical and regulatory changes; scoring, priority, segment and
      // launch fields belonged to an earlier commercial model.
      setChanges(((chgs as CgtChangeLog[]) || []).filter(ch => !SKIP_FIELDS.test(ch.field_changed || '')));
    }
    setLoading(false);
  }

  async function toggleLock() {
    if (!asset || !user) return;
    const locked = asset.lock_status === 'In Progress';
    const update = locked
      ? { lock_status: 'Open', locked_by: null, locked_at: null }
      : { lock_status: 'In Progress', locked_by: user.id, locked_at: new Date().toISOString() };
    await supabase.from('cgt_assets').update(update).eq('id', assetId);
    load();
  }

  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-6 w-6 border-2 border-slate-200 border-t-teal-700" /></div>;
  if (!asset) return <div className="text-slate-500">Asset not found. <button onClick={onBack} className="text-teal-800">Back</button></div>;

  if (editing) {
    return (
      <AssetEditForm
        asset={asset}
        onCancel={() => setEditing(false)}
        onSaved={() => { setEditing(false); load(); }}
      />
    );
  }

  const clinicalCatalyst = !/launch|source review/i.test(asset.key_upcoming_catalyst || '');
  const lockedByOther = asset.lock_status === 'In Progress' && asset.locked_by !== user?.id;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900">
          <ArrowLeft className="w-4 h-4" /> Back to assets
        </button>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              onClick={toggleLock}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              {asset.lock_status === 'In Progress' ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {asset.lock_status === 'In Progress' ? 'Release lock' : 'Lock for edit'}
            </button>
          )}
          {canEdit && !lockedByOther && (
            <>
              <button
                onClick={() => setEditing(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit details
              </button>
            </>
          )}
        </div>
      </div>

      {lockedByOther && (
        <div className="flex items-center gap-2 px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
          <Lock className="w-4 h-4" /> Locked by another user. Contact an admin to override.
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-900/[0.08] p-6">
        <div className="flex items-start gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-3xl font-medium tracking-[-0.02em] text-slate-900">{asset.asset_name}</h1>
            </div>
            <div className="flex items-center gap-3 mt-1 text-sm text-slate-600">
              <span className="flex items-center gap-1"><Building2 className="w-3.5 h-3.5" /> {company?.company_name || 'Unknown company'}</span>
              {asset.modality && <span>· {asset.modality}</span>}
              {asset.phase_regulatory_status && <span>· {asset.phase_regulatory_status}</span>}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {asset.clinical_hold && <FlagBadge label="Clinical hold" color="red" />}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Section title="Clinical and regulatory">
          <Field label="Phase / regulatory status" value={asset.phase_regulatory_status} />
          <Field label="Filing status" value={asset.filing_status} />
          <Field label="FDA designations" value={asset.fda_designations} />
          <Field label="PDUFA date" value={formatDay(asset.pdufa_date)} />
          <RegistryField value={asset.clinicaltrials_gov_id} />
          <Field label="Clinical risk notes" value={asset.regulatory_clinical_risk_notes} multiline />
        </Section>

        <Section title="Manufacturing and CMC">
          <Field label="Manufacturing status" value={asset.manufacturing_status} />
          <Field label="Manufacturing pathway" value={asset.manufacturing_pathway} />
          <Field label="CMC risk notes" value={asset.manufacturing_cmc_risk_notes} multiline />
        </Section>

        <Section title="Indication">
          <Field label="Lead indication" value={asset.lead_indication} />
          <Field label="Target indication" value={asset.target_indication} />
        </Section>
      </div>

      <div className="bg-white rounded-2xl border border-slate-900/[0.08] p-5">
        <h2 className="mb-3 text-base font-medium text-slate-900">Next clinical milestone</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Milestone" value={clinicalCatalyst ? asset.key_upcoming_catalyst : null} />
          <Field label="Date" value={clinicalCatalyst ? formatDay(asset.catalyst_date) : null} />
        </div>
      </div>

      <AssetSources assetId={assetId} sources={sources} canEdit={canEdit} onChange={load} />
      <AssetHistory changes={changes} />

    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-900/[0.08] p-5">
      <h2 className="font-medium text-slate-900 mb-3 text-sm">{title}</h2>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

function Field({ label, value, multiline = false }: { label: string; value: string | null | undefined; multiline?: boolean }) {
  const display = value ? String(value) : '';
  return (
    <div>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      {display ? (
        <div className={`text-sm text-slate-900 ${multiline ? 'whitespace-pre-wrap' : ''}`}>{display}</div>
      ) : (
        <div className="text-sm text-slate-300">—</div>
      )}
    </div>
  );
}

// Date-only values shown as "Dec 23, 2026", read as local dates so they do not slip a day.
function formatDay(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return value ?? null;
  return parseDateOnly(value.slice(0, 10)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function RegistryField({ value }: { value: string | null | undefined }) {
  const ncts = (value || '').match(/NCT\d{8}/g) || [];
  if (!ncts.length) return <Field label="ClinicalTrials.gov ID" value={value} />;
  return (
    <div>
      <div className="text-xs font-medium text-slate-500">ClinicalTrials.gov ID</div>
      <div className="flex flex-wrap gap-3 text-sm">
        {ncts.map(n => (
          <a key={n} href={`https://clinicaltrials.gov/study/${n}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-teal-800 hover:text-teal-900">{n}<ExternalLink className="h-3 w-3" /></a>
        ))}
      </div>
    </div>
  );
}
