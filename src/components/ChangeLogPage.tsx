import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useRealtimeRefresh } from '../lib/useRealtimeRefresh';
import { CgtChangeLog } from '../types/database';
import { Search, ClipboardList, ExternalLink } from 'lucide-react';
import { ConfidenceBadge } from './ui/Badge';

interface Props {
  onOpenAsset: (id: string) => void;
}

interface Row extends CgtChangeLog {
  asset_name?: string;
  company_name?: string;
}

export function ChangeLogPage({ onOpenAsset }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [changeType, setChangeType] = useState<string>('all');
  const [company, setCompany] = useState<string>('all');
  const [shown, setShown] = useState(200);
  useEffect(() => { setShown(200); }, [search, changeType, company]);

  useEffect(() => { load(); }, []);

  useRealtimeRefresh(['cgt_change_log', 'cgt_assets'], () => load());

  async function load() {
    setLoading(true);
    // Load the whole log in pages so counts and filters cover every change,
    // not just the latest 500.
    const all: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase
        .from('cgt_change_log')
        .select('*, cgt_assets!inner(asset_name, company_id, cgt_companies!inner(company_name))')
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, from + 999);
      const page = ((data as any[]) || []).map(r => ({
        ...r,
        asset_name: r.cgt_assets?.asset_name,
        company_name: r.cgt_assets?.cgt_companies?.company_name,
      }));
      all.push(...page);
      if (page.length < 1000) break;
    }
    setRows(all);
    setLoading(false);
  }

  // A change can carry several types ("commercial_tier_change,regulatory_update");
  // the filter offers each type once, in words.
  const typesOf = (r: Row) => (r.change_type || '').split(',').map(t => t.trim()).filter(Boolean);
  const types = useMemo(() => Array.from(new Set(rows.flatMap(typesOf))).sort((a, b) => typeLabel(a).localeCompare(typeLabel(b))), [rows]);
  const companies = useMemo(() => Array.from(new Set(rows.map(r => r.company_name).filter(Boolean))).sort((a, b) => String(a).localeCompare(String(b))), [rows]);

  const filtered = rows.filter(r => {
    if (search && !(`${r.asset_name} ${r.company_name} ${r.field_changed} ${r.new_value} ${r.previous_value}`).toLowerCase().includes(search.toLowerCase())) return false;
    if (changeType !== 'all' && !typesOf(r).includes(changeType)) return false;
    if (company !== 'all' && r.company_name !== company) return false;
    return true;
  });
  const visible = filtered.slice(0, shown);

  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-6 w-6 border-2 border-slate-200 border-t-teal-700" /></div>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-3xl font-medium tracking-[-0.02em] text-slate-900">Change log</h1>
        <p className="text-slate-500 text-sm mt-1">{filtered.length.toLocaleString()} of {rows.length.toLocaleString()} changes. Append-only audit trail.</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-900/[0.08] p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search" className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg" />
        </div>
        <select value={changeType} onChange={e => setChangeType(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
          <option value="all">All change types</option>
          {types.map(t => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select>
        <select value={company} onChange={e => setCompany(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
          <option value="all">All companies</option>
          {companies.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-900/[0.08] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-sm text-slate-400 text-center flex flex-col items-center gap-2">
            <ClipboardList className="w-8 h-8 text-slate-300" />
            No changes match your filters.
          </div>
        ) : (
          <div className="divide-y divide-slate-900/[0.06]">
            {visible.map(r => (
              <div key={r.id} className="p-4 hover:bg-slate-50 transition-colors">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <button onClick={() => onOpenAsset(r.asset_id)} className="text-sm font-medium text-teal-700 hover:underline">
                      {r.asset_name || 'Asset'}
                    </button>
                    <span className="text-sm text-slate-500"> · {r.company_name} · </span>
                    <span className="text-sm text-slate-600">{humanField(r.field_changed)}</span>
                    <div className="text-sm mt-1">
                      <span className="text-slate-500 line-through">{humanValue(r.previous_value) || '–'}</span>{' '}
                      <span className="text-slate-900">→ {humanValue(r.new_value) || '–'}</span>
                    </div>
                    {r.why_it_matters && <div className="text-xs text-slate-600 mt-1">{r.why_it_matters}</div>}
                  </div>
                  <div className="flex flex-col items-end gap-1 flex-shrink-0 text-xs text-slate-500">
                    <div className="font-mono tabular-nums">{new Date(r.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div>
                    <div className="flex items-center gap-2">
                      <ConfidenceBadge level={r.confidence_level} />
                      {r.source_url && (
                        <a href={r.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-teal-800 hover:underline">
                          Source <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {filtered.length > visible.length && (
              <div className="flex items-center justify-between gap-4 p-4 text-sm text-slate-600">
                <span>Showing {visible.length.toLocaleString()} of {filtered.length.toLocaleString()}</span>
                <button onClick={() => setShown(n => n + 500)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 transition-colors hover:bg-slate-50">Show 500 more</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const TYPE_WORDS: Record<string, string> = {
  score_delta_ge_5: 'Score change of 5+ points',
  commercial_tier_change: 'Priority change',
  regulatory_update: 'Regulatory update',
  exclusion_status_change: 'Exclusion change',
  quality_rule_correction: 'Data-quality correction',
};
function typeLabel(code: string): string {
  if (TYPE_WORDS[code]) return TYPE_WORDS[code];
  if (code.startsWith('human_reviewed:')) return `Reviewed: ${typeLabel(code.slice('human_reviewed:'.length))}`;
  const words = code.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const FIELD_LABELS: Record<string, string> = {
  commercial_priority_tier: 'Commercial priority',
  final_commercial_score: 'Commercial score',
  phase_regulatory_status: 'Phase and regulatory status',
  segment: 'Segment',
};
function humanField(field: string): string {
  return FIELD_LABELS[field] ?? field.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}
function humanValue(value: string | null | undefined): string {
  if (!value) return '';
  return value === 'Tier 1' ? 'Priority 1' : value === 'Tier 2' ? 'Priority 2' : value;
}
