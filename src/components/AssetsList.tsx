import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useRealtimeRefresh } from '../lib/useRealtimeRefresh';
import { CgtAsset, CgtAssetWithCompany, CgtCompany } from '../types/database';
import { FlagBadge } from './ui/Badge';
import { Search, Plus, ShieldAlert, ArrowUpDown, Lock } from 'lucide-react';
import { parseDateOnly } from '../lib/weekLabels';

interface AssetsListProps {
  onOpenAsset: (id: string) => void;
  onCreateAsset: () => void;
  canEdit: boolean;
}

type SortKey = 'name' | 'company' | 'modality' | 'catalyst';

export function AssetsList({ onOpenAsset, onCreateAsset, canEdit }: AssetsListProps) {
  const [assets, setAssets] = useState<CgtAssetWithCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modality, setModality] = useState<string>('all');
  const [holdOnly, setHoldOnly] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    load();
  }, []);

  useRealtimeRefresh(['cgt_assets', 'cgt_companies'], () => load());

  async function load() {
    setLoading(true);
    const [{ data: assetData }, { data: companyData }] = await Promise.all([
      supabase.from('cgt_assets').select('*').order('asset_name'),
      supabase.from('cgt_companies').select('*'),
    ]);
    const companyMap: Record<string, CgtCompany> = {};
    (companyData as CgtCompany[] | null)?.forEach(c => { companyMap[c.id] = c; });
    setAssets(((assetData as CgtAsset[] | null) || []).map(a => ({ ...a, company: companyMap[a.company_id] })));
    setLoading(false);
  }

  const modalities = useMemo(() => [...new Set(assets.map(a => a.modality).filter(Boolean))].sort(), [assets]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return assets.filter(a => {
      if (s) {
        const hay = `${a.asset_name} ${a.company?.company_name || ''} ${a.lead_indication} ${a.target_indication} ${a.modality} ${a.clinicaltrials_gov_id || ''}`.toLowerCase();
        if (!hay.includes(s)) return false;
      }
      if (modality !== 'all' && a.modality !== modality) return false;
      if (holdOnly && !a.clinical_hold) return false;
      return true;
    }).sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      switch (sortKey) {
        case 'name': return dir * a.asset_name.localeCompare(b.asset_name);
        case 'company': return dir * (a.company?.company_name || '').localeCompare(b.company?.company_name || '');
        case 'modality': return dir * (a.modality || '').localeCompare(b.modality || '');
        case 'catalyst': {
          const av = trialCatalyst(a) ? parseDateOnly(a.catalyst_date!).getTime() : Number.MAX_SAFE_INTEGER;
          const bv = trialCatalyst(b) ? parseDateOnly(b.catalyst_date!).getTime() : Number.MAX_SAFE_INTEGER;
          return dir * (av - bv);
        }
      }
    });
  }, [assets, search, modality, holdOnly, sortKey, sortDir]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  }

  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-6 w-6 border-2 border-slate-200 border-t-teal-700" /></div>;

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-3xl font-medium tracking-[-0.02em] text-slate-900">Assets</h1>
          <p className="text-slate-500 mt-1">{filtered.length} of {assets.length} tracked therapies, with phase, indication and next clinical milestone</p>
        </div>
        {canEdit && (
          <button onClick={onCreateAsset} className="flex items-center gap-2 px-4 py-2.5 bg-teal-800 text-white rounded-lg font-medium hover:bg-teal-900 transition-colors">
            <Plus className="w-4 h-4" /> Add asset
          </button>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-900/[0.08] p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            id="asset-search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search assets, companies, indications, NCT IDs"
            className="w-full pl-9 pr-4 py-2 border border-slate-900/10 rounded-lg text-sm focus:outline-none focus:border-teal-600"
          />
        </div>
        <select id="asset-modality" aria-label="Modality" value={modality} onChange={e => setModality(e.target.value)} className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="all">All modalities</option>
          {modalities.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={holdOnly} onChange={e => setHoldOnly(e.target.checked)} className="rounded border-slate-300 text-teal-800 focus:ring-teal-500" />
          Clinical hold only
        </label>
      </div>

      {filtered.length === 0 ? (
        <EmptyState canEdit={canEdit} onCreate={onCreateAsset} total={assets.length} />
      ) : (
        <div className="bg-white rounded-xl border border-slate-900/[0.08] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-900/[0.08]">
                <tr>
                  <Th onClick={() => toggleSort('name')} active={sortKey === 'name'} dir={sortDir}>Asset</Th>
                  <Th onClick={() => toggleSort('company')} active={sortKey === 'company'} dir={sortDir}>Company</Th>
                  <Th onClick={() => toggleSort('modality')} active={sortKey === 'modality'} dir={sortDir}>Modality</Th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-600">Phase and status</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-slate-600">Registry</th>
                  <Th onClick={() => toggleSort('catalyst')} active={sortKey === 'catalyst'} dir={sortDir}>Next clinical milestone</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/[0.06]">
                {filtered.map(a => <AssetRow key={a.id} asset={a} onOpen={() => onOpenAsset(a.id)} />)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// The catalyst fields were filled by an earlier import that also stored global
// launch forecasts; only clinical and regulatory milestones are shown.
function trialCatalyst(a: CgtAsset): boolean {
  return !!a.catalyst_date && !/launch|source review/i.test(a.key_upcoming_catalyst || '');
}

function AssetRow({ asset, onOpen }: { asset: CgtAssetWithCompany; onOpen: () => void }) {
  const ncts = (asset.clinicaltrials_gov_id || '').match(/NCT\d{8}/g) || [];
  return (
    <tr onClick={onOpen} className="hover:bg-slate-50 cursor-pointer transition-colors">
      <td className="px-4 py-3">
        <div className="font-medium text-slate-900 flex items-center gap-1.5">
          {asset.asset_name}
          {asset.lock_status === 'In Progress' && <Lock className="w-3 h-3 text-amber-500" />}
          {asset.clinical_hold && <FlagBadge label="Clinical hold" color="red" />}
        </div>
        <div className="text-xs text-slate-500 truncate max-w-xs">{asset.lead_indication || asset.target_indication}</div>
      </td>
      <td className="px-4 py-3 text-slate-900">{asset.company?.company_name || '-'}</td>
      <td className="px-4 py-3 text-xs text-slate-600">{asset.modality || '-'}</td>
      <td className="px-4 py-3 text-slate-700 text-xs max-w-[260px]">{asset.phase_regulatory_status || '-'}</td>
      <td className="px-4 py-3 text-xs">
        {ncts.length ? ncts.slice(0, 2).map(n => (
          <a key={n} href={`https://clinicaltrials.gov/study/${n}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className="block font-mono text-slate-500 hover:text-teal-800">{n}</a>
        )) : <span className="text-slate-300">—</span>}
      </td>
      <td className="px-4 py-3 text-xs text-slate-600">
        {trialCatalyst(asset) ? (
          <>
            {parseDateOnly(asset.catalyst_date!).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
            {asset.key_upcoming_catalyst && <div className="text-xs text-slate-400 truncate max-w-[200px]">{asset.key_upcoming_catalyst}</div>}
          </>
        ) : '-'}
      </td>
    </tr>
  );
}

function Th({ children, onClick, active, dir, align = 'left' }: {
  children: React.ReactNode; onClick: () => void; active: boolean; dir: 'asc' | 'desc'; align?: 'left' | 'center';
}) {
  return (
    <th className={`px-4 py-3 text-xs font-medium text-slate-600 ${align === 'center' ? 'text-center' : 'text-left'}`}>
      <button onClick={onClick} className={`inline-flex items-center gap-1 hover:text-teal-700 ${active ? 'text-teal-700' : ''}`}>
        {children}
        <ArrowUpDown className="w-3 h-3 opacity-60" />
        {active && <span className="text-xs">{dir === 'asc' ? '↑' : '↓'}</span>}
      </button>
    </th>
  );
}

function EmptyState({ canEdit, onCreate, total }: { canEdit: boolean; onCreate: () => void; total: number }) {
  return (
    <div className="bg-white rounded-xl border border-slate-900/[0.08] p-12 text-center">
      <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-4">
        <ShieldAlert className="w-8 h-8 text-slate-400" />
      </div>
      <h3 className="text-lg font-medium text-slate-900 mb-2">
        {total === 0 ? 'No assets yet' : 'No assets match your filters'}
      </h3>
      <p className="text-slate-500 mb-6 text-sm">
        {total === 0 ? 'Add an asset manually.' : 'Try adjusting your search or clearing filters.'}
      </p>
      {canEdit && total === 0 && (
        <button onClick={onCreate} className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-800 text-white rounded-lg font-medium hover:bg-teal-900">
          <Plus className="w-4 h-4" /> Add first asset
        </button>
      )}
    </div>
  );
}
