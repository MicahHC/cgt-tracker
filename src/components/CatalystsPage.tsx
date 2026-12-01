import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useRealtimeRefresh } from '../lib/useRealtimeRefresh';
import { CgtAsset } from '../types/database';
import { SEGMENTS, TIERS } from '../lib/constants';
import { assignCommercialTier } from '../lib/scoring';
import { CalendarClock } from 'lucide-react';
import { SegmentBadge, TierBadge } from './ui/Badge';
import { parseDateOnly } from '../lib/weekLabels';

interface Props {
  onOpenAsset: (id: string) => void;
}

interface Row extends CgtAsset {
  company_name?: string;
}

export function CatalystsPage({ onOpenAsset }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [horizon, setHorizon] = useState<'6' | '12' | 'all'>('6');
  const [segment, setSegment] = useState<string>('all');
  const [tier, setTier] = useState<string>('all');

  useEffect(() => { load(); }, []);

  useRealtimeRefresh(['cgt_assets', 'cgt_companies'], () => load());

  async function load() {
    setLoading(true);
    const { data } = await supabase
      .from('cgt_assets')
      .select('*, cgt_companies!inner(company_name)')
      .order('catalyst_date', { ascending: true });
    const mapped: Row[] = ((data as any[]) || []).map(r => ({
      ...r,
      company_name: r.cgt_companies?.company_name,
      commercial_priority_tier: assignCommercialTier(r),
    })).filter(r => r.catalyst_date && !/global launch|source review/i.test(r.key_upcoming_catalyst || ''));
    setRows(mapped);
    setLoading(false);
  }

  // Count from the start of today so a catalyst dated today is still upcoming
  // (the Dashboard uses the same rule).
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const cutoff = new Date(now);
  if (horizon === '6') cutoff.setMonth(cutoff.getMonth() + 6);
  else if (horizon === '12') cutoff.setMonth(cutoff.getMonth() + 12);
  else cutoff.setFullYear(cutoff.getFullYear() + 10);

  const filtered = rows.filter(r => {
    const d = parseDateOnly(r.catalyst_date!);
    if (d < now || d > cutoff) return false;
    if (segment !== 'all' && r.segment !== segment) return false;
    if (tier !== 'all' && r.commercial_priority_tier !== tier) return false;
    return true;
  });

  const grouped = useMemo(() => {
    const g: Record<string, Row[]> = {};
    filtered.forEach(r => {
      const d = parseDateOnly(r.catalyst_date!);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      (g[key] ||= []).push(r);
    });
    return Object.entries(g).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-6 w-6 border-2 border-slate-200 border-t-teal-700" /></div>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-3xl font-medium tracking-[-0.02em] text-slate-900">Upcoming catalysts</h1>
        <p className="text-slate-500 text-sm mt-1">{filtered.length} catalysts in window</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-900/[0.08] p-4 flex flex-wrap gap-3">
        <div className="flex rounded-lg border border-slate-900/[0.08] overflow-hidden">
          {(['6', '12', 'all'] as const).map(h => (
            <button
              key={h}
              onClick={() => setHorizon(h)}
              className={`px-4 py-2 text-sm font-medium transition-colors ${horizon === h ? 'bg-teal-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              {h === 'all' ? 'All future' : `Next ${h} mo`}
            </button>
          ))}
        </div>
        <select value={segment} onChange={e => setSegment(e.target.value)} className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
          <option value="all">All segments</option>
          {SEGMENTS.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={tier} onChange={e => setTier(e.target.value)} className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
          <option value="all">All priorities</option>
          {TIERS.map(t => <option key={t} value={t}>{t === 'Tier 1' ? 'Priority 1' : t === 'Tier 2' ? 'Priority 2' : t}</option>)}
        </select>
      </div>

      {grouped.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-900/[0.08] p-12 text-center">
          <CalendarClock className="w-8 h-8 text-slate-300 mx-auto mb-3" />
          <div className="text-sm text-slate-500">No catalysts match your filters.</div>
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map(([month, items]) => {
            const d = parseDateOnly(month + '-01');
            return (
              <div key={month} className="bg-white rounded-xl border border-slate-900/[0.08] overflow-hidden">
                <div className="px-5 py-3 bg-slate-50 border-b border-slate-900/[0.08] flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-teal-800" />
                  <div className="font-medium text-slate-900 text-sm">
                    {d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                  </div>
                  <span className="ml-auto text-xs text-slate-500">{items.length} catalyst{items.length !== 1 ? 's' : ''}</span>
                </div>
                <div className="divide-y divide-slate-900/[0.06]">
                  {items.map(a => (
                    <button key={a.id} onClick={() => onOpenAsset(a.id)} className="w-full flex items-center gap-4 px-5 py-3 hover:bg-slate-50 transition-colors text-left">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-slate-900 truncate">{a.asset_name}</div>
                        <div className="text-xs text-slate-500 truncate">{a.company_name} · {a.key_upcoming_catalyst || 'Milestone'}</div>
                      </div>
                      <div className="text-xs text-slate-500">{parseDateOnly(a.catalyst_date!).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div>
                      <SegmentBadge segment={a.segment} />
                      <TierBadge tier={a.commercial_priority_tier} />
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
