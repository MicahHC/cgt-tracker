import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useRealtimeRefresh } from '../lib/useRealtimeRefresh';
import { CgtAsset, CgtCompany } from '../types/database';
import { ArrowRight } from 'lucide-react';
import { TierBadge, SourceTag } from './ui/Badge';
import { Tier } from '../types/database';
import { PageKey } from './Layout';
import { audienceCounts } from '../lib/audienceCounts';
import { loadAudiences } from '../lib/loadAudiences';
import { directEvidenceUrl } from '../lib/weeklyBriefFocus';
import { parseDateOnly } from '../lib/weekLabels';
import { assignCommercialTier } from '../lib/scoring';
import { StageTierChart } from './charts/StageTierChart';
import { tierSwatch } from './charts/tierColors';
import { chartTheme } from './charts/chartTheme';

interface DashboardProps {
  onNavigate: (page: PageKey) => void;
  onOpenAsset: (id: string) => void;
}

export function Dashboard({ onNavigate, onOpenAsset }: DashboardProps) {
  const [assets, setAssets] = useState<CgtAsset[]>([]);
  const [companies, setCompanies] = useState<CgtCompany[]>([]);
  const [companyCount, setCompanyCount] = useState(0);
  const [recentChanges, setRecentChanges] = useState<Array<{ id: string; asset_id: string; field_changed: string; why_it_matters: string; created_at: string; change_type: string; source_url: string; asset_name?: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [priorityCounts, setPriorityCounts] = useState<Record<string, number> | null>(null);
  const [audienceError, setAudienceError] = useState(false);

  async function refreshAudiences() {
    try {
      setPriorityCounts(audienceCounts(await loadAudiences()));
      setAudienceError(false);
    } catch {
      setAudienceError(true);
    }
  }

  useEffect(() => {
    load();
    refreshAudiences();
  }, []);

  useRealtimeRefresh(['cgt_assets', 'cgt_companies', 'cgt_change_log', 'cgt_score_history'], () => load());
  useRealtimeRefresh(['cgt_abm_audience_members', 'cgt_abm_client_domains', 'cgt_assets', 'cgt_companies'], refreshAudiences);

  async function load() {
    const [{ data: assetData }, { data: companyData, count: cCount }, { data: changes }] = await Promise.all([
      supabase.from('cgt_assets').select('*'),
      supabase.from('cgt_companies').select('*', { count: 'exact' }),
      supabase
        .from('cgt_change_log')
        .select('id, asset_id, field_changed, why_it_matters, created_at, change_type, source_url, cgt_assets(asset_name)')
        .like('change_type', 'human_reviewed:%')
        .gte('created_at', new Date(Date.now() - 30 * 86400000).toISOString())
        .order('created_at', { ascending: false })
        .limit(8),
    ]);
    // Priority comes from the shared date-based launch rule (as on Assets,
    // Companies and the ABM audiences), not the stored tier, which can go stale.
    setAssets(((assetData as CgtAsset[]) || []).map(a => ({ ...a, commercial_priority_tier: assignCommercialTier(a) })));
    setCompanies((companyData as CgtCompany[]) || []);
    setCompanyCount(cCount || 0);
    setRecentChanges(((changes as any[]) || [])
      .filter(c => directEvidenceUrl(c.source_url))
      .slice(0, 8)
      .map(c => ({ ...c, asset_name: c.cgt_assets?.asset_name })));
    setLoading(false);
  }

  if (loading) {
    return <div className="flex h-64 items-center justify-center text-sm text-slate-500">Loading dashboard</div>;
  }

  const lateStage = assets.filter(a => a.segment === 'Late Stage');
  const earlyStage = assets.filter(a => a.segment === 'Early Stage');
  const onMarket = assets.filter(a => a.segment === 'On-Market');
  const uniqCompanies = (list: CgtAsset[]) => new Set(list.map(a => a.company_id)).size;
  const lateStageCompanies = uniqCompanies(lateStage);
  const earlyStageCompanies = uniqCompanies(earlyStage);
  const onMarketCompanies = uniqCompanies(onMarket);
  const clinicalHolds = assets.filter(a => a.clinical_hold).length;
  const noMfg = assets.filter(a => a.no_manufacturing_pathway).length;

  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const sixMonths = new Date(now);
  sixMonths.setMonth(sixMonths.getMonth() + 6);
  const upcoming = assets
    .filter(a => a.catalyst_date && !/global launch|source review/i.test(a.key_upcoming_catalyst || '') && parseDateOnly(a.catalyst_date) >= now && parseDateOnly(a.catalyst_date) <= sixMonths)
    .sort((a, b) => parseDateOnly(a.catalyst_date!).getTime() - parseDateOnly(b.catalyst_date!).getTime())
    .slice(0, 6);

  const companyById = new Map(companies.map(c => [c.id, c]));
  // This card is a launch-priority view, not a list of every clinical program.
  // Include only assets that meet the source-reviewed Priority 1/2 rules.
  const trackerAssets = assets.filter(a =>
    a.segment === 'Late Stage' && ['Tier 1', 'Tier 2'].includes(a.commercial_priority_tier || '')
  );
  const trackerByCompany = new Map<string, { company: CgtCompany | undefined; topAsset: CgtAsset; assetCount: number }>();
  for (const a of trackerAssets) {
    if (!a.company_id) continue;
    const existing = trackerByCompany.get(a.company_id);
    if (!existing) {
      trackerByCompany.set(a.company_id, { company: companyById.get(a.company_id), topAsset: a, assetCount: 1 });
    } else {
      existing.assetCount += 1;
      if (a.final_commercial_score > existing.topAsset.final_commercial_score) {
        existing.topAsset = a;
      }
    }
  }
  const topCompanies = Array.from(trackerByCompany.values())
    .sort((a, b) => b.topAsset.final_commercial_score - a.topAsset.final_commercial_score)
    .slice(0, 5);

  const segments = ['Late Stage', 'Early Stage', 'On-Market', 'ATC'] as const;
  const stageRows = segments.map((segment) => {
    const list = assets.filter((a) => a.segment === segment);
    return { segment, total: list.length, companies: uniqCompanies(list), tiers: TIER_ORDER.map((t) => ({ ...t, count: list.filter((a) => (a.commercial_priority_tier ?? null) === t.tier).length })) };
  }).filter((row) => row.total > 0);
  const swatch = tierSwatch(chartTheme());
  const tierTotals = TIER_ORDER.map((t) => ({ ...t, count: assets.filter((a) => (a.commercial_priority_tier ?? null) === t.tier).length }));
  const today = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  return (
    <div className="space-y-8">
      <header>
        <div className="font-mono text-xs text-slate-500">{today}</div>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Dashboard</h1>
        <p className="mt-1 text-sm text-slate-600">Commercial readiness of tracked cell and gene therapy programs</p>
      </header>

      <section aria-label="Summary" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Tracked assets" value={assets.length} note={`${companyCount.toLocaleString()} companies`} onClick={() => onNavigate('assets')} />
        <StatCard hero label="Late Stage" value={lateStage.length} note={`${lateStageCompanies} companies · ${earlyStage.length} Early Stage in ${earlyStageCompanies}`} onClick={() => onNavigate('assets')} />
        <StatCard label="On-Market" value={onMarket.length} note={`${onMarketCompanies} companies`} onClick={() => onNavigate('assets')} />
        <StatCard label="Risk flags" value={clinicalHolds + noMfg} note={`${clinicalHolds} clinical hold · ${noMfg} manufacturing`} onClick={() => onNavigate('assets')} />
      </section>

      <section className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="chart-stage rounded-2xl border border-slate-900/[0.08] bg-white p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 className="text-base font-medium text-slate-900">Commercial priority by stage</h2>
              <p className="mt-1 text-sm text-slate-500">Assets per development stage, split by source-reviewed priority tier</p>
            </div>
            <button onClick={() => onNavigate('assets')} className="inline-flex items-center gap-1.5 text-sm text-slate-600 transition-colors hover:text-teal-800">
              All assets <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>

          <StageTierChart rows={stageRows} onSelect={() => onNavigate('assets')} />

          <dl className="mt-8 flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-900/[0.06] pt-4">
            {tierTotals.map((t) => (
              <div key={t.label} className="flex items-center gap-2 text-xs">
                <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: swatch[t.label] }} />
                <dt className="text-slate-600">{t.label}</dt>
                <dd className="font-mono tabular-nums text-slate-900">{t.count}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-900/[0.08] bg-white p-6">
          <h2 className="text-base font-medium text-slate-900">Audience readiness</h2>
          <p className="mt-1 text-sm text-slate-500">Accounts (companies) in ABM audiences with a source-reviewed U.S. launch window, after removing clients and duplicates. The chart counts assets</p>
          {audienceError && <p role="alert" className="mt-4 text-sm text-red-700">Audience counts unavailable. <button className="underline" onClick={refreshAudiences}>Retry</button></p>}
          {!audienceError && !priorityCounts && <p className="mt-4 text-sm text-slate-500">Loading audience counts</p>}
          {!audienceError && priorityCounts && (
            <dl className="mt-4 divide-y divide-slate-900/[0.06]">
              <AudienceMetric label="Late Stage ABM accounts" value={priorityCounts['Late Stage'] || 0} detail="Launch within 24 months" onClick={() => onNavigate('abmaudience')} />
              <AudienceMetric label="Priority 1 ABM accounts" value={priorityCounts['Priority 1'] || 0} detail="Launch within 18 months" onClick={() => onNavigate('abmaudience')} />
              <AudienceMetric label="Priority 2 ABM accounts" value={priorityCounts['Priority 2'] || 0} detail="Launch in 19 to 24 months" onClick={() => onNavigate('abmaudience')} />
            </dl>
          )}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Panel title="Top Late Stage companies" action="All companies" onAction={() => onNavigate('companies')}>
          {topCompanies.length === 0 && <Empty>No Priority 1 or 2 Late Stage companies yet</Empty>}
          {topCompanies.map((entry) => (
            <Row key={entry.topAsset.id} onClick={() => onOpenAsset(entry.topAsset.id)}>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-slate-900">{entry.company?.company_name || 'Unknown company'}</div>
                <div className="truncate text-xs text-slate-500">{entry.topAsset.asset_name}{entry.assetCount > 1 ? ` · ${entry.assetCount - 1} more` : ''}</div>
              </div>
              <TierBadge tier={entry.topAsset.commercial_priority_tier} />
              <div className="w-8 text-right font-mono text-sm tabular-nums text-slate-900">{entry.topAsset.final_commercial_score}</div>
            </Row>
          ))}
        </Panel>

        <Panel title="Upcoming catalysts" subtitle="Next 6 months" action="All catalysts" onAction={() => onNavigate('catalysts')}>
          {upcoming.length === 0 && <Empty>No catalysts logged in the next 6 months</Empty>}
          {upcoming.map((a) => (
            <Row key={a.id} onClick={() => onOpenAsset(a.id)}>
              <div className="w-14 shrink-0 font-mono text-xs tabular-nums text-teal-800">
                {parseDateOnly(a.catalyst_date!).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-slate-900">{a.asset_name}</div>
                <div className="truncate text-xs text-slate-500">{a.key_upcoming_catalyst || 'Milestone'}</div>
              </div>
              <span className="shrink-0 text-xs text-slate-500">{a.segment}</span>
            </Row>
          ))}
        </Panel>
      </section>

      <Panel title="Recent material changes" subtitle="Last 30 days, source-linked" action="Change log" onAction={() => onNavigate('changelog')}>
        {recentChanges.length === 0 && <Empty>No source-linked changes in the last 30 days</Empty>}
        {recentChanges.map((c) => (
          <div key={c.id} className="flex items-start gap-4 rounded-lg px-3 py-3 transition-colors hover:bg-slate-50">
            <button onClick={() => onOpenAsset(c.asset_id)} className="min-w-0 flex-1 text-left">
              <div className="text-sm text-slate-900">{c.asset_name || 'Asset'} <span className="text-slate-500">· {c.field_changed.replace(/_/g, ' ')}</span></div>
              {c.why_it_matters && <div className="mt-0.5 line-clamp-1 text-xs text-slate-500">{c.why_it_matters}</div>}
            </button>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="font-mono text-xs tabular-nums text-slate-500">{new Date(c.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
              <SourceTag href={directEvidenceUrl(c.source_url)}>source</SourceTag>
            </div>
          </div>
        ))}
      </Panel>
    </div>
  );
}

// Priority tiers in chart order. One accent leads (Priority 1); the rest step
// down through light teal and neutral greys.
const TIER_ORDER: { tier: Tier | null; label: string; fill: string }[] = [
  { tier: 'Tier 1', label: 'Priority 1', fill: 'bg-teal-700' },
  { tier: 'Tier 2', label: 'Priority 2', fill: 'bg-teal-300' },
  { tier: 'Watchlist', label: 'Watchlist', fill: 'bg-slate-400' },
  { tier: 'Deprioritized', label: 'Deprioritized', fill: 'bg-slate-300' },
  { tier: 'Excluded', label: 'Excluded', fill: 'bg-slate-200' },
  { tier: null, label: 'On-Market (no launch tier)', fill: 'bg-slate-100' },
];

function StatCard({ label, value, note, onClick, hero = false }: { label: string; value: number; note: string; onClick: () => void; hero?: boolean }) {
  return (
    <button onClick={onClick} className={`stat-card rounded-2xl border border-slate-900/[0.08] bg-white p-5 text-left transition-colors hover:border-slate-900/20 ${hero ? 'stat-hero' : ''}`}>
      <div className="text-sm text-slate-600">{label}</div>
      <div className="kpi-figure mt-3 font-mono text-3xl font-medium tabular-nums tracking-[-0.02em] text-slate-900">{value.toLocaleString()}</div>
      <div className="mt-1.5 text-xs text-slate-500">{note}</div>
    </button>
  );
}

function Panel({ title, subtitle, action, onAction, children }: { title: string; subtitle?: string; action: string; onAction: () => void; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-900/[0.08] bg-white p-3">
      <div className="flex items-baseline justify-between gap-4 px-3 pb-2 pt-3">
        <div>
          <h2 className="text-base font-medium text-slate-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        <button onClick={onAction} className="inline-flex items-center gap-1.5 text-sm text-slate-600 transition-colors hover:text-teal-800">
          {action} <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </div>
      <div>{children}</div>
    </section>
  );
}

function Row({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} className="flex h-14 w-full items-center gap-4 rounded-lg px-3 text-left transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700">{children}</button>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-3 py-6 text-sm text-slate-500">{children}</div>;
}

function AudienceMetric({ label, value, detail, onClick }: { label: string; value: number; detail: string; onClick: () => void }) {
  return <button onClick={onClick} className="flex w-full items-center justify-between gap-4 py-4 text-left transition-colors hover:text-teal-800"><span><span className="block text-sm text-slate-900">{label}</span><span className="block text-xs text-slate-500">{detail}</span></span><span className="kpi-figure font-mono text-2xl font-medium tabular-nums text-slate-900">{value}</span></button>;
}
