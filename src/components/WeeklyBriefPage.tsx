import { useEffect, useMemo, useRef, useState } from 'react';
import { FitBrief } from './FitBrief';
import { supabase } from '../lib/supabase';
import { uploadAbmEngagementCsv, normalizeAccountName, toggleClientStatus } from '../lib/abmEngagement';
import { AbmAudienceSegment, CgtAbmWeeklyEngagement, CgtChangeLog, CgtScoreHistory, Tier } from '../types/database';
import {
  Newspaper, ArrowUpRight, ArrowDownRight, Minus, ExternalLink,
  ClipboardList, Activity, TrendingUp, AlertCircle, CheckCircle2, CalendarDays,
  Printer, Sparkles, UploadCloud, Target, Users, DollarSign, ShieldOff,
  Layers, Flame, FileText, Megaphone, Building2, Search as SearchIcon, Link2,
} from 'lucide-react';
import { ConfidenceBadge } from './ui/Badge';
import { briefSignature, markWeeklyBriefSeen } from '../lib/weeklyBrief';
import { useRealtimeRefresh } from '../lib/useRealtimeRefresh';
import { ABM_AUDIENCE_SEGMENTS } from '../lib/constants';
import { formatTrackerWeekLabel, getTrackerWeekRange, recentTrackerWeeks, trackerWeekLabel } from '../lib/weekLabels';
import { directEvidenceUrl, focusAudience, focusAudiences, isEarlyToLateMove } from '../lib/weeklyBriefFocus';
import { assessLaunch } from '../lib/commercialization';
import { assignCommercialTier } from '../lib/scoring';
import { loadAudiences } from '../lib/loadAudiences';
import type { AudienceMember } from '../lib/audienceCounts';
import { useBriefData, type BriefContent, type Segment as BriefSegment, type AccountBehavior } from './AbmEngagementBrief';
import { isSuppressedAbmRow } from '../lib/abmSuppression';

interface Props {
  onOpenAsset: (id: string) => void;
  // Show InspiroGene ABM controls and audience sections (admins only).
  abm?: boolean;
}

interface ChangeRow extends CgtChangeLog {
  asset_name?: string;
  company_name?: string;
}

interface ScoreRow extends CgtScoreHistory {
  asset_name?: string;
  company_name?: string;
  prev_final?: number | null;
  prev_commercial_tier?: Tier | null;
}

interface RunSummary {
  total: number;
  succeeded: number;
  partial: number;
  failed: number;
  signalsFound: number;
  materialSignals: number;
  scoreUpdates: number;
  latestFinishedAt: string | null;
}

interface AssetContext {
  id: string;
  company_id: string;
  company_name: string;
  asset_name: string;
  segment: string;
  us_commercialization_window: string;
  clinical_hold: boolean;
  no_us_path: boolean;
  modality: string;
  lead_indication: string;
  target_indication: string;
  phase_regulatory_status: string;
  likely_us_launch_within_24_months: string;
  commercial_buildout_status: string;
  final_commercial_score: number;
  commercial_priority_tier: Tier | null;
  key_upcoming_catalyst: string;
  catalyst_date: string | null;
}

type EngagementBriefRow = {
  period_label: string;
  view_window: string;
  generated_at: string;
  content: BriefContent;
};

type AbmRecommendationTone = 'market' | 'add' | 'nurture' | 'research' | 'deprioritize';

interface AbmRecommendation {
  tone: AbmRecommendationTone;
  label: string;
  fit: 'High fit' | 'Possible fit' | 'Unknown fit' | 'Low fit';
  reason: string;
  nextStep: string;
}

interface AbmAccountInsight extends CgtAbmWeeklyEngagement {
  relatedAsset?: AssetContext;
  relatedChanges: number;
  relatedScoreUpdates: number;
  engagementScore: number;
  recommendation: AbmRecommendation;
}

function tierColor(tier: Tier | null | undefined) {
  switch (tier) {
    case 'Tier 1': return 'bg-teal-50 text-teal-800';
    case 'Tier 2': return 'bg-slate-100 text-teal-700';
    case 'Watchlist': return 'bg-slate-100 text-amber-800';
    case 'Deprioritized': return 'bg-slate-100 text-slate-600';
    default: return 'bg-slate-100 text-slate-500';
  }
}

function priorityLabel(tier: Tier | string | null | undefined): string {
  switch (tier) {
    case 'Tier 1': return 'Priority 1';
    case 'Tier 2': return 'Priority 2';
    case '': return 'No priority';
    case null:
    case undefined:
      return 'No priority';
    default: return String(tier);
  }
}

function formatChangeValue(field: string | null | undefined, value: string | null | undefined): string {
  if (/commercial_priority_tier/i.test(field || '')) return priorityLabel(value);
  return value || '—';
}

function priorityDisplayCopy(value: string | null | undefined): string {
  return (value || '')
    .replace(/\bCommercial tier\b/g, 'Audience priority')
    .replace(/\bcommercial tier\b/g, 'audience priority')
    .replace(/\btier rule\b/g, 'priority rule')
    .replace(/\bTier-1\b/g, 'Priority 1')
    .replace(/\bTier 1\b/g, 'Priority 1')
    .replace(/\bTier-2\b/g, 'Priority 2')
    .replace(/\bTier 2\b/g, 'Priority 2');
}

function isHumanReviewedChange(change: ChangeRow): boolean {
  return change.change_type.startsWith('human_reviewed:') && !!directEvidenceUrl(change.source_url);
}

function isFreshEngagementBriefForWeek(brief: EngagementBriefRow | null | undefined, week: string | null | undefined): boolean {
  if (!brief || !week) return false;
  const range = getTrackerWeekRange(week);
  const generatedAt = Date.parse(brief.generated_at || '');
  if (!range || Number.isNaN(generatedAt)) return false;

  const start = new Date(range.start);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(range.end);
  end.setUTCHours(23, 59, 59, 999);

  return generatedAt >= start.getTime() && generatedAt <= end.getTime();
}

function segmentColor(seg: AbmAudienceSegment | string): string {
  switch (seg) {
    case 'ATC': return 'bg-violet-50 text-violet-700 border-violet-200';
    case 'Early Stage': return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Late Stage': return 'bg-teal-50 text-teal-700 border-teal-200';
    case 'On Market': return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    default: return 'bg-slate-50 text-slate-600 border-slate-200';
  }
}

function AssetBrief({ onOpenAsset, abm = false }: Props) {
  const [loading, setLoading] = useState(true);
  const [week, setWeek] = useState<string | null>(null);
  const [availableWeeks, setAvailableWeeks] = useState<string[]>([]);
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [runs, setRuns] = useState<RunSummary | null>(null);
  const [abmRows, setAbmRows] = useState<CgtAbmWeeklyEngagement[]>([]);
  const [assetContext, setAssetContext] = useState<AssetContext[]>([]);
  const [audienceMembers, setAudienceMembers] = useState<AudienceMember[]>([]);
  const [audienceError, setAudienceError] = useState(false);
  const [weekLoadError, setWeekLoadError] = useState(false);
  const [uploadingAbm, setUploadingAbm] = useState(false);
  const [abmUploadMessage, setAbmUploadMessage] = useState<string | null>(null);
  const [abmUploadError, setAbmUploadError] = useState<string | null>(null);
  const [uploadSegment, setUploadSegment] = useState<AbmAudienceSegment>('');
  const [showLegacyEngagement, setShowLegacyEngagement] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const briefData = useBriefData();

  useEffect(() => {
    const weeks = recentTrackerWeeks(new Date(), 16);
    setAvailableWeeks(weeks);
    setWeek(weeks[0]);
  }, []);

  useEffect(() => {
    if (!week) return;
    loadWeek(week);
  }, [week]);

  useRealtimeRefresh(
    ['cgt_change_log', 'cgt_score_history', 'cgt_agent_runs', 'cgt_assets', 'cgt_abm_weekly_engagement'],
    () => { if (week) loadWeek(week); }
  );

  useEffect(() => {
    if (loading) return;
    const root = rootRef.current;
    if (!root) return;
    root.classList.add('js-ready');
    const targets = root.querySelectorAll('.reveal');
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
    targets.forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [loading, week]);

  async function loadWeek(w: string) {
    setLoading(true);
    setWeekLoadError(false);

    const changesQ = supabase
      .from('cgt_change_log')
      .select('*, cgt_assets!inner(asset_name, company_id, cgt_companies!inner(company_name))')
      .eq('update_week', w)
      .order('created_at', { ascending: false });

    const scoresQ = supabase
      .from('cgt_score_history')
      .select('*, cgt_assets!inner(asset_name, company_id, cgt_companies!inner(company_name))')
      .eq('week_label', w)
      .order('recorded_at', { ascending: false });

    const abmQ = supabase
      .from('cgt_abm_weekly_engagement')
      .select('*')
      .eq('week_label', w)
      .order('accounts_engaged', { ascending: false });

    const assetContextQ = supabase
      .from('cgt_assets')
      .select(`
        id, company_id, asset_name, segment, us_commercialization_window, clinical_hold, no_us_path,
        modality, lead_indication, target_indication,
        phase_regulatory_status, likely_us_launch_within_24_months, commercial_buildout_status,
        final_commercial_score,
        commercial_priority_tier, key_upcoming_catalyst, catalyst_date,
        cgt_companies!inner(company_name)
      `)
      .order('final_commercial_score', { ascending: false });

    const [{ data: changeData, error: changeError }, { data: scoreData, error: scoreError }, { data: abmData }, { data: assetData, error: assetError }, audienceResult] = await Promise.all([
      changesQ,
      scoresQ,
      abmQ,
      assetContextQ,
      loadAudiences().then(members => ({ members, error: false })).catch(() => ({ members: [] as AudienceMember[], error: true })),
    ]);
    if (changeError || scoreError || assetError) {
      setWeekLoadError(true);
      setLoading(false);
      return;
    }

    const mappedChanges: ChangeRow[] = ((changeData as any[]) || []).map(r => ({
      ...r,
      asset_name: r.cgt_assets?.asset_name,
      company_name: r.cgt_assets?.cgt_companies?.company_name,
    }));

    const mappedScores: ScoreRow[] = ((scoreData as any[]) || []).map(r => ({
      ...r,
      asset_name: r.cgt_assets?.asset_name,
      company_name: r.cgt_assets?.cgt_companies?.company_name,
    }));

    const mappedAssets: AssetContext[] = ((assetData as any[]) || []).map(r => ({
      id: r.id,
      company_id: r.company_id,
      company_name: r.cgt_companies?.company_name || '',
      asset_name: r.asset_name,
      segment: r.segment || '',
      us_commercialization_window: r.us_commercialization_window || '',
      clinical_hold: !!r.clinical_hold,
      no_us_path: !!r.no_us_path,
      modality: r.modality || '',
      lead_indication: r.lead_indication || '',
      target_indication: r.target_indication || '',
      phase_regulatory_status: r.phase_regulatory_status || '',
      likely_us_launch_within_24_months: r.likely_us_launch_within_24_months || '',
      commercial_buildout_status: r.commercial_buildout_status || '',
      final_commercial_score: r.final_commercial_score || 0,
      // Same date-based rule as Assets, Companies and the Dashboard.
      commercial_priority_tier: assignCommercialTier(r),
      key_upcoming_catalyst: r.key_upcoming_catalyst || '',
      catalyst_date: r.catalyst_date,
    }));

    const assetIds = Array.from(new Set(mappedScores.map(s => s.asset_id)));
    if (assetIds.length > 0) {
      const { data: prior } = await supabase
        .from('cgt_score_history')
        .select('asset_id, week_label, final_commercial_score, commercial_priority_tier, recorded_at')
        .in('asset_id', assetIds)
        .lt('week_label', w)
        .order('recorded_at', { ascending: false });
      const priorByAsset = new Map<string, any>();
      for (const p of (prior as any[]) || []) {
        if (!priorByAsset.has(p.asset_id)) priorByAsset.set(p.asset_id, p);
      }
      for (const s of mappedScores) {
        const p = priorByAsset.get(s.asset_id);
        if (p) {
          s.prev_final = p.final_commercial_score;
          s.prev_commercial_tier = p.commercial_priority_tier;
        }
      }
    }

    setChanges(mappedChanges);
    setScores(mappedScores);
    setAbmRows(((abmData as CgtAbmWeeklyEngagement[] | null) || []));
    setAssetContext(mappedAssets);
    setAudienceMembers(audienceResult.members);
    setAudienceError(audienceResult.error);

    const { data: runData } = await supabase
      .from('cgt_agent_runs')
      .select('status, signals_found, material_signals, score_updates, finished_at, started_at, week_label')
      .eq('week_label', w)
      .order('started_at', { ascending: false });

    const rs = (runData as any[]) || [];
    const summary: RunSummary = {
      total: rs.length,
      succeeded: rs.filter(r => r.status === 'succeeded').length,
      partial: rs.filter(r => r.status === 'partial').length,
      failed: rs.filter(r => r.status === 'failed').length,
      signalsFound: rs.reduce((a, r) => a + (r.signals_found || 0), 0),
      materialSignals: rs.reduce((a, r) => a + (r.material_signals || 0), 0),
      scoreUpdates: rs.reduce((a, r) => a + (r.score_updates || 0), 0),
      latestFinishedAt: rs.map(r => r.finished_at).filter(Boolean).sort().slice(-1)[0] || null,
    };
    setRuns(rs.length ? summary : null);

    const latestDataAt = [
      ...mappedChanges.map(c => c.created_at),
      ...mappedScores.map(s => s.recorded_at),
    ].filter(Boolean).sort().slice(-1)[0] || null;
    markWeeklyBriefSeen(w, briefSignature(w, latestDataAt, mappedChanges.length, mappedScores.length));

    setLoading(false);
  }

  async function handleAbmUpload(file: File | null) {
    if (!file || !week) return;
    const weekDisplay = formatTrackerWeekLabel(week);
    setUploadingAbm(true);
    setAbmUploadError(null);
    setAbmUploadMessage(null);

    try {
      const imported = await uploadAbmEngagementCsv(file, week, uploadSegment || undefined);
      const accountCount = Math.max(0, imported - 1);
      const segLabel = uploadSegment || 'auto-detected';
      setAbmUploadMessage(`Imported ${accountCount} ABM accounts for ${weekDisplay} (${segLabel}).`);
      await loadWeek(week);
    } catch (err) {
      setAbmUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingAbm(false);
    }
  }

  async function handleToggleClient(account: { id: string; is_client: boolean }) {
    try {
      await toggleClientStatus(account.id, !account.is_client);
      if (week) await loadWeek(week);
    } catch {}
  }

  const latestScores = useMemo(() => {
    const latestByAsset = new Map<string, ScoreRow>();
    for (const score of scores) {
      const existing = latestByAsset.get(score.asset_id);
      if (!existing || Date.parse(score.recorded_at || '') > Date.parse(existing.recorded_at || '')) {
        latestByAsset.set(score.asset_id, score);
      }
    }
    return Array.from(latestByAsset.values());
  }, [scores]);

  const assetById = useMemo(() => new Map(assetContext.map(asset => [asset.id, asset])), [assetContext]);
  const audiencesByCompany = useMemo(() => {
    const byCompany = new Map<string, Set<string>>();
    for (const member of audienceMembers) {
      const key = normalizeAccountName(member.account_name);
      if (!key) continue;
      const audiences = byCompany.get(key) || new Set<string>();
      audiences.add(member.is_client ? 'Closed Won' : member.audience_segment);
      byCompany.set(key, audiences);
    }
    return byCompany;
  }, [audienceMembers]);

  const audienceForAsset = (asset: AssetContext | undefined) => {
    if (!asset) return null;
    const memberships = audiencesByCompany.get(normalizeAccountName(asset.company_name)) || new Set<string>();
    if (memberships.has('Closed Won')) return null;
    return focusAudience(asset, memberships);
  };

  // The in-progress week is client-facing only after a source review. Older
  // archived weeks retain their historical records for auditability.
  const currentWeek = trackerWeekLabel(new Date());
  const briefChanges = useMemo(() => (
    week === currentWeek ? changes.filter(isHumanReviewedChange) : changes
  ), [changes, week, currentWeek]);

  const earlyLateMoves = useMemo(() => briefChanges.filter(change => {
    const asset = assetById.get(change.asset_id);
    if (asset && audiencesByCompany.get(normalizeAccountName(asset.company_name))?.has('Closed Won')) return false;
    return isEarlyToLateMove(change, asset);
  }), [briefChanges, assetById, audiencesByCompany]);

  const reviewedAssetIds = useMemo(() => new Set(
    briefChanges.filter(isHumanReviewedChange).map(change => change.asset_id)
  ), [briefChanges]);

  const briefScores = useMemo(() => (
    week === currentWeek ? latestScores.filter(score => reviewedAssetIds.has(score.asset_id)) : latestScores
  ), [latestScores, week, currentWeek, reviewedAssetIds]);

  const focusedChanges = useMemo(() => briefChanges.filter(change => {
    // Reviewed current-week corrections and regulatory findings must remain
    // visible even if an ABM audience membership is absent or stale.
    if (week === currentWeek && isHumanReviewedChange(change)) return true;
    return !!audienceForAsset(assetById.get(change.asset_id)) || earlyLateMoves.some(move => move.id === change.id);
  }), [briefChanges, assetById, audiencesByCompany, earlyLateMoves, week, currentWeek]);

  const focusedScores = useMemo(() => briefScores.filter(score =>
    !!audienceForAsset(assetById.get(score.asset_id))
  ), [briefScores, assetById, audiencesByCompany]);

  const focusCounts = useMemo(() => {
    const byAudience = { ATC: new Set<string>(), 'Late Stage': new Set<string>(), 'On Market': new Set<string>() };
    for (const change of focusedChanges) {
      const asset = assetById.get(change.asset_id);
      if (!asset) continue;
      const memberships = audiencesByCompany.get(normalizeAccountName(asset.company_name)) || new Set<string>();
      if (memberships.has('Closed Won')) continue;
      for (const audience of focusAudiences(asset, memberships)) byAudience[audience].add(asset.company_id);
    }
    return {
      ATC: byAudience.ATC.size,
      'Late Stage': byAudience['Late Stage'].size,
      'On Market': byAudience['On Market'].size,
    };
  }, [focusedChanges, assetById, audiencesByCompany]);

  const topMovers = useMemo(() => {
    return [...focusedScores]
      .filter(s => s.prev_final != null)
      .map(s => ({ ...s, delta: (s.final_commercial_score || 0) - (s.prev_final || 0) }))
      .filter(s => Math.abs(s.delta) > 0)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 8);
  }, [focusedScores]);

  const flatScoresCount = useMemo(() => {
    return focusedScores.filter(s => s.prev_final != null && (s.final_commercial_score || 0) - (s.prev_final || 0) === 0).length;
  }, [focusedScores]);

  const tierChanges = useMemo(() => {
    return focusedScores.filter(score => {
      const asset = assetById.get(score.asset_id);
      if (!asset) return false;
      const priority = assessLaunch(asset).priority;
      const expectedTier = priority === 'Priority 1' ? 'Tier 1' : priority === 'Priority 2' ? 'Tier 2' : null;
      return expectedTier === score.commercial_priority_tier &&
        !!score.prev_commercial_tier && score.prev_commercial_tier !== score.commercial_priority_tier;
    });
  }, [focusedScores, assetById]);

  const tierChangeDetails = useMemo(() => {
    return tierChanges.map(score => {
      const reason = briefChanges.find(change =>
        change.asset_id === score.asset_id &&
        /commercial_priority_tier/i.test(change.field_changed || '') &&
        (!change.previous_value || change.previous_value === score.prev_commercial_tier) &&
        (!change.new_value || change.new_value === score.commercial_priority_tier)
      ) || briefChanges.find(change =>
        change.asset_id === score.asset_id &&
        /commercial_priority_tier/i.test(change.field_changed || '')
      );
      return { score, reason };
    });
  }, [tierChanges, briefChanges]);

  const priorityChanges = [...focusedChanges].sort((a, b) => {
    const critical = (field: string | null | undefined) => /tier|segment|phase|filing|pdufa|clinical hold|catalyst|regulatory/i.test(field || '');
    return Number(critical(b.field_changed)) - Number(critical(a.field_changed));
  });
  const activeAbmRows = useMemo(() => abmRows.filter(row => !isSuppressedAbmRow(row)), [abmRows]);
  const suppressedAbmCount = abmRows.filter(row => !row.is_total && isSuppressedAbmRow(row)).length;

  const abmTotal = useMemo(() => {
    const accountRows = activeAbmRows.filter(r => !r.is_total);
    if (accountRows.length === 0) return null;
    const total = accountRows.reduce((acc, row) => ({
      ...acc,
      spend: acc.spend + (row.spend || 0),
      impressions: acc.impressions + (row.impressions || 0),
      clicks: acc.clicks + (row.clicks || 0),
      accounts_reached: acc.accounts_reached + (row.accounts_reached || 0),
      accounts_engaged: acc.accounts_engaged + (row.accounts_engaged || 0),
      campaigns: Math.max(acc.campaigns || 0, row.campaigns || 0),
      newly_qualified_accounts: acc.newly_qualified_accounts + (row.newly_qualified_accounts || 0),
      pipeline: acc.pipeline + (row.pipeline || 0),
      new_pipeline: acc.new_pipeline + (row.new_pipeline || 0),
      closed_won_pipeline: acc.closed_won_pipeline + (row.closed_won_pipeline || 0),
    }), {
      ...accountRows[0],
      account_name: 'Total/Average',
      is_total: true,
      spend: 0,
      impressions: 0,
      clicks: 0,
      accounts_reached: 0,
      accounts_engaged: 0,
      campaigns: 0,
      newly_qualified_accounts: 0,
      pipeline: 0,
      new_pipeline: 0,
      closed_won_pipeline: 0,
    });
    return {
      ...total,
      ctr: total.impressions > 0 ? (total.clicks / total.impressions) * 100 : 0,
      account_ctr: total.accounts_reached > 0 ? (total.accounts_engaged / total.accounts_reached) * 100 : 0,
    };
  }, [activeAbmRows]);

  const topAbmAccounts = useMemo<AbmAccountInsight[]>(() => {
    const changesByCompany = new Map<string, number>();
    const scoresByCompany = new Map<string, number>();

    for (const c of changes) {
      const key = normalizeAccountName(c.company_name || '');
      if (key) changesByCompany.set(key, (changesByCompany.get(key) || 0) + 1);
    }

    for (const s of scores) {
      const key = normalizeAccountName(s.company_name || '');
      if (key) scoresByCompany.set(key, (scoresByCompany.get(key) || 0) + 1);
    }

    return activeAbmRows
      .filter(r => !r.is_total)
      .map(row => {
        const relatedAsset = findRelatedAsset(row, assetContext);
        const relatedKey = relatedAsset ? normalizeAccountName(relatedAsset.company_name) : row.normalized_account_name;
        const relatedChanges = changesByCompany.get(relatedKey) || 0;
        const relatedScoreUpdates = scoresByCompany.get(relatedKey) || 0;
        const recommendation = buildAbmRecommendation(row, relatedAsset, relatedChanges, relatedScoreUpdates);
        const engagementScore =
          (row.accounts_engaged || 0) * 1000 +
          (row.clicks || 0) * 120 +
          (row.pipeline || 0) / 100000 +
          relatedChanges * 750 +
          relatedScoreUpdates * 500 +
          (recommendation.tone === 'market' ? 600 : 0) +
          (recommendation.tone === 'add' ? 500 : 0) +
          (relatedAsset ? 250 : 0);
        return { ...row, relatedAsset, relatedChanges, relatedScoreUpdates, engagementScore, recommendation };
      })
      .filter(row => row.accounts_engaged > 0 || row.clicks > 0 || row.pipeline > 0 || row.relatedChanges > 0 || row.relatedScoreUpdates > 0)
      .sort((a, b) => b.engagementScore - a.engagementScore)
      .slice(0, 12);
  }, [activeAbmRows, assetContext, changes, scores]);

  const showAudienceEngagementBrief = useMemo(() => {
    if (!isFreshEngagementBriefForWeek(briefData.brief, week)) return false;
    const onSiteAccounts = briefData.brief?.content?.segments?.reduce((total, segment) => total + (segment.on_site || 0), 0) || 0;
    return onSiteAccounts > 0;
  }, [briefData.brief, week]);

  const audienceOnSiteCount = showAudienceEngagementBrief
    ? briefData.brief?.content?.segments?.reduce((total, segment) => total + (segment.on_site || 0), 0) || 0
    : 0;

  if (loading) {
    return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-6 w-6 border-2 border-slate-200 border-t-teal-700" /></div>;
  }

  if (!week) {
    return (
      <div className="bg-white rounded-xl border border-slate-900/[0.08] p-10 text-center">
        <Newspaper className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <div className="text-slate-700 font-medium">No weekly briefs yet</div>
        <p className="text-sm text-slate-500 mt-1">Briefs appear after the weekly agent run completes.</p>
      </div>
    );
  }

  if (weekLoadError) {
    return <div className="rounded-xl border border-rose-200 bg-rose-50 p-8 text-rose-900">Weekly tracker data could not be loaded. Please retry before using this brief for decisions.</div>;
  }

  const generatedLabel = (() => {
    const ts = runs?.latestFinishedAt;
    if (ts) {
      return new Date(ts).toLocaleString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
      });
    }
    const latestDataAt = [
      ...changes.map(c => c.created_at),
      ...scores.map(s => s.recorded_at),
    ].filter(Boolean).sort().slice(-1)[0] || null;
    if (latestDataAt) {
      return new Date(latestDataAt).toLocaleString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
      });
    }
    return null;
  })();
  const weekDisplay = formatTrackerWeekLabel(week);
  const isCurrentWeek = week === currentWeek;
  const hasCurrentWeekResults = changes.length > 0 || scores.length > 0;

  return (
    <div ref={rootRef} className="prestige space-y-12" id="weekly-brief-printable">
      {/* Controls bar — excluded from print */}
      <div className="no-print flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2 bg-white border border-slate-900/[0.08] rounded-lg px-3 py-2">
          <CalendarDays className="w-4 h-4 text-slate-500" />
          <select
            value={week}
            onChange={e => setWeek(e.target.value)}
            className="text-sm font-medium text-slate-900 bg-transparent outline-none"
            aria-label="Weekly brief reporting period"
          >
            {availableWeeks.map(w => (
              <option key={w} value={w}>{formatTrackerWeekLabel(w)}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {abm && <button
            type="button"
            onClick={() => setShowLegacyEngagement(value => !value)}
            className="text-xs text-slate-500 hover:text-slate-800 underline"
          >
            {showLegacyEngagement ? 'Hide legacy campaign data' : 'Show legacy campaign data'}
          </button>}
          {abm && showLegacyEngagement && <>
          <select
            value={uploadSegment}
            onChange={e => setUploadSegment(e.target.value as AbmAudienceSegment)}
            className="text-xs font-medium bg-white border border-slate-900/[0.08] rounded-lg px-2 py-2 text-slate-700 outline-none"
          >
            <option value="">Segment: auto-detect</option>
            {ABM_AUDIENCE_SEGMENTS.map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <label className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
            uploadingAbm ? 'bg-slate-100 text-slate-400' : 'bg-teal-50 text-teal-800 hover:bg-teal-100 border border-teal-100'
          }`}>
            <UploadCloud className="w-4 h-4" />
            {uploadingAbm ? 'Uploading ABM…' : 'Upload Friday ABM CSV'}
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              disabled={uploadingAbm}
              onChange={(event) => {
                const file = event.target.files?.[0] || null;
                void handleAbmUpload(file);
                event.currentTarget.value = '';
              }}
            />
          </label>
          </>}
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors"
          >
            <Printer className="w-4 h-4" />
            Export to PDF
          </button>
        </div>
      </div>

      {(abmUploadMessage || abmUploadError) && (
        <div className={`no-print rounded-lg border px-4 py-3 text-sm ${
          abmUploadError ? 'bg-rose-50 border-rose-100 text-rose-700' : 'bg-teal-50 border-teal-100 text-teal-800'
        }`}>
          {abmUploadError || abmUploadMessage}
        </div>
      )}

      {/* Page header */}
      <header className="reveal border-b border-slate-900/[0.08] pb-6">
        <div className="font-mono text-xs text-slate-500">
          {isCurrentWeek ? 'Current week' : 'Archive'} · {weekDisplay} · {week}
        </div>
        <h1 className="mt-2 text-3xl font-medium tracking-[-0.02em] text-slate-900">Weekly brief</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
          Source-linked changes across ATCs, Late Stage and On-Market therapies. Review the original document before acting
        </p>
        {(focusedChanges.length > 0 || focusedScores.length > 0 || (runs?.materialSignals ?? 0) > 0 || (showLegacyEngagement && showAudienceEngagementBrief)) && (
          <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-4">
            {focusedChanges.length > 0 && <HeroMetric value={focusedChanges.length} label="Relevant changes" />}
            {focusedScores.length > 0 && <HeroMetric value={focusedScores.length} label="Relevant score updates" />}
            {(runs?.materialSignals ?? 0) > 0 && <HeroMetric value={runs?.materialSignals ?? 0} label="Material signals" sub={runs ? `${runs.signalsFound} total` : undefined} />}
            {showLegacyEngagement && showAudienceEngagementBrief && <HeroMetric value={audienceOnSiteCount} label="Accounts on site" sub={briefData.brief ? briefData.brief.view_window : undefined} />}
          </dl>
        )}
        <div className="mt-4 font-mono text-xs text-slate-500">{generatedLabel ? `Last updated ${generatedLabel}` : 'No updates written for this week yet'}</div>
      </header>

      {isCurrentWeek && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 px-6 py-5 text-sm text-amber-950">
          <p className="font-medium">{hasCurrentWeekResults ? 'Current-week scan results are arriving' : 'No current-week results yet'}</p>
          <p className="mt-1">
            {hasCurrentWeekResults
              ? 'This is a working brief, not a completed market readout. Only human-reviewed changes with direct sources appear below; scan coverage is not visible here.'
              : 'The previous week is available in the selector above. No current-week changes have been written yet; a quiet screen does not mean every company was checked.'}
          </p>
        </section>
      )}

      {abm && <>
      <section className="reveal reveal-delay-1">
        <header className="mb-6">
          <span className="prestige-eyebrow prestige-eyebrow-light">Audience watch</span>
          <h2 className="prestige-section-title mt-3">Where to focus this week</h2>
          <p className="text-sm text-slate-500 mt-2 max-w-2xl">
            Material updates in ATCs, companies with a source-reviewed U.S. launch target within 24 months, and therapies already on market.
            Closed Won accounts are excluded from account targeting.
          </p>
        </header>
        {audienceError && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 mb-4">
            Audience memberships could not be loaded. ATC and Closed Won matching is incomplete; do not use this brief for targeting until the lists load.
          </p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Stat label="ATCs with changes" value={focusCounts.ATC} icon={Building2} color="amber" />
          <Stat label="Late Stage with changes" value={focusCounts['Late Stage']} icon={Target} color="teal" />
          <Stat label="On-Market with changes" value={focusCounts['On Market']} icon={Activity} color="blue" />
        </div>
        {focusedChanges.length === 0 && (
          <p className="text-sm text-slate-500 mt-4">No material changes have been logged for these audiences {isCurrentWeek ? 'yet this week' : 'in this reporting week'}. This is not confirmation that every account was reviewed.</p>
        )}
      </section>

      <section className="reveal reveal-delay-1">
        <header className="mb-5">
          <span className="prestige-eyebrow prestige-eyebrow-light">Audience movement</span>
          <h2 className="prestige-section-title mt-3">Early Stage → Late Stage</h2>
          <p className="text-sm text-slate-500 mt-2">Clinical stage advances and verified moves into the 24-month launch audience are shown separately. Phase 3 alone does not qualify an account for Late Stage ABM.</p>
        </header>
        {earlyLateMoves.length ? (
          <div className="prestige-card divide-y divide-slate-900/[0.06]">
            {earlyLateMoves.map(change => (
              <div key={change.id} className="px-6 py-4">
                <button onClick={() => onOpenAsset(change.asset_id)} className="text-sm font-medium text-slate-900 hover:text-teal-700">
                  {change.company_name} · {change.asset_name}
                </button>
                <p className="text-xs font-medium text-teal-700 mt-1">
                  {change.field_changed === 'segment' ? 'Clinical stage advanced' : 'Entered Late Stage launch audience'}
                  {change.field_changed === 'segment' && !assessLaunch(assetById.get(change.asset_id) || {}).priority ? ' · U.S. launch timing not verified' : ''}
                </p>
                <p className="text-sm text-slate-600 mt-1">{directEvidenceUrl(change.source_url) ? priorityDisplayCopy(change.why_it_matters) : 'Movement is logged, but its explanation has no direct source attached.'}</p>
                {directEvidenceUrl(change.source_url) ? (
                  <a href={directEvidenceUrl(change.source_url)!} target="_blank" rel="noreferrer" className="text-xs text-teal-700 hover:underline">View source</a>
                ) : (
                  <p className="text-xs text-amber-700 mt-1">No direct source attached to this movement; verify before sharing.</p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No Early-to-Late clinical or verified launch-audience move was logged this week.</p>
        )}
      </section>
      </>}

      {/* ABM Audience Engagement Intelligence */}
      {showLegacyEngagement && showAudienceEngagementBrief && briefData.brief && (
        <EngagementBriefSection brief={briefData.brief} spotlights={briefData.spotlights} />
      )}

      {/* Highlights · Top Priority Changes — only if there's data */}
      {focusedChanges.length > 0 && (
      <section className="reveal reveal-delay-1">
        <header className="flex items-end justify-between gap-4 mb-6 flex-wrap">
          <div>
            <span className="prestige-eyebrow prestige-eyebrow-light">
              <Sparkles className="w-3 h-3" />
              Highlights
            </span>
            <h2 className="prestige-section-title mt-3">Material changes in focus audiences</h2>
            <p className="text-sm text-slate-500 mt-2 max-w-xl leading-relaxed">
              ATC, Late Stage, and On-Market updates first; phase moves, filings, FDA decisions, manufacturing, and commercial readiness where logged.
            </p>
          </div>
          <div className="text-xs font-medium text-slate-500">
            Showing {Math.min(priorityChanges.length, 20)} of {focusedChanges.length}
          </div>
        </header>

          <div className="prestige-card brief-ledger overflow-hidden">
            <div className="divide-y divide-slate-900/[0.06]">
              {priorityChanges.slice(0, 20).map(c => (
                <div key={c.id} className="brief-ledger-row px-6 py-4 hover:bg-slate-50/60 transition-colors">
                  <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between sm:gap-6">
                    <div className="flex-1 min-w-0">
                      <button onClick={() => onOpenAsset(c.asset_id)} className="text-[15px] font-medium text-slate-900 hover:text-teal-700 transition-colors">
                        {c.asset_name || 'Asset'}
                      </button>
                      <span className="text-sm text-slate-500"> · {c.company_name}</span>
                      <div className="mt-1 text-xs font-medium text-teal-700">
                        {c.field_changed}
                      </div>
                      <div className="text-sm mt-1.5 text-slate-700">
                        <span className="text-slate-400 line-through">{formatChangeValue(c.field_changed, c.previous_value)}</span>{' '}
                        <span className="text-slate-900 font-medium">→ {formatChangeValue(c.field_changed, c.new_value)}</span>
                      </div>
                      <div className="text-sm text-slate-600 mt-2 leading-relaxed">
                        {directEvidenceUrl(c.source_url)
                          ? priorityDisplayCopy(c.why_it_matters) || 'Review the cited document for the reason behind this change.'
                          : 'The tracker logged this change, but the explanation has no direct source attached. Verify it before sharing or acting.'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 sm:flex-col sm:items-end sm:gap-1.5 flex-shrink-0 text-xs text-slate-500">
                      <div>{new Date(c.created_at).toLocaleDateString()}</div>
                      <div className="flex items-center gap-2">
                        {directEvidenceUrl(c.source_url) && <ConfidenceBadge level={c.confidence_level} />}
                        {directEvidenceUrl(c.source_url) && (
                          <a href={directEvidenceUrl(c.source_url)!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-teal-800 hover:underline">
                            Source <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {!directEvidenceUrl(c.source_url) && <span className="text-amber-700">Direct source not attached</span>}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
      </section>
      )}

      {/* Metrics Grid — only show when there's market data */}
      {(focusedChanges.length > 0 || focusedScores.length > 0 || (runs?.total ?? 0) > 0) && (
      <section className="reveal reveal-delay-2">
        <header className="mb-6">
          <span className="prestige-eyebrow prestige-eyebrow-light">Summary</span>
          <h2 className="prestige-section-title mt-3">By the numbers</h2>
        </header>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Stat label="Relevant changes" value={focusedChanges.length} icon={ClipboardList} color="teal" />
          <Stat label="Relevant score updates" value={focusedScores.length} icon={TrendingUp} color="blue" />
          <Stat
            label="Material signals"
            value={runs?.materialSignals ?? 'Unavailable'}
            icon={Activity}
            color="amber"
            sub={runs ? `${runs.signalsFound} total signals` : undefined}
          />
          <Stat
            label="Agent runs"
            value={runs?.total ?? 'Unavailable'}
            icon={CheckCircle2}
            color="slate"
            sub={runs ? `${runs.succeeded} ok · ${runs.partial} partial · ${runs.failed} failed` : 'Run records are not visible to this viewer'}
          />
        </div>
      </section>
      )}

      {/* ABM account engagement — only show when CSV data exists */}
      {showLegacyEngagement && abmTotal && (
      <section className="reveal reveal-delay-3">
        <header className="flex items-end justify-between gap-4 mb-6 flex-wrap">
          <div>
            <span className="prestige-eyebrow prestige-eyebrow-light">
              <Target className="w-3 h-3" />
              Account-Level Upload
            </span>
            <h2 className="prestige-section-title mt-3">Top engaged accounts from CSV</h2>
            <p className="text-sm text-slate-500 mt-2 max-w-2xl leading-relaxed">
              Friday account-level upload, translated into actions. Closed Won/client accounts are suppressed from this reporting view.
            </p>
            {suppressedAbmCount > 0 && (
              <p className="text-xs text-amber-700 mt-2">
                {suppressedAbmCount} Closed Won/client {suppressedAbmCount === 1 ? 'account is' : 'accounts are'} suppressed from the totals and ranking below.
              </p>
            )}
          </div>
          <div className="text-xs text-slate-500 text-right">
            <div className="font-medium">Reporting period</div>
            <div>{abmTotal.reporting_period || '—'}</div>
          </div>
        </header>

          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <Stat label="Accounts engaged" value={abmTotal.accounts_engaged || 0} icon={Users} color="teal" sub={`${abmTotal.accounts_reached || 0} reached`} />
              <Stat label="ABM clicks" value={abmTotal.clicks || 0} icon={Activity} color="blue" sub={`${formatPercent(abmTotal.ctr)} CTR`} />
              <Stat label="Campaigns" value={abmTotal.campaigns || 0} icon={ClipboardList} color="amber" sub={`${activeAbmRows.filter(r => !r.is_total).length} active accounts`} />
              <Stat label="Pipeline" value={Math.round((abmTotal.pipeline || 0) / 1000000)} icon={DollarSign} color="slate" sub={`${formatCurrency(abmTotal.pipeline)} total`} />
            </div>

            <div className="prestige-card overflow-hidden">
              <div className="divide-y divide-slate-900/[0.06]">
                {topAbmAccounts.length === 0 ? (
                  <div className="px-6 py-8 text-center text-sm text-slate-400">No engaged ABM accounts in this upload.</div>
                ) : topAbmAccounts.map(account => (
                  <div key={account.id} className={`px-6 py-4 hover:bg-slate-50/60 transition-colors ${account.is_client ? 'bg-amber-50/30' : ''}`}>
                    <div className="flex items-start justify-between gap-5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {account.relatedAsset ? (
                            <button
                              onClick={() => onOpenAsset(account.relatedAsset!.id)}
                              className="text-[15px] font-medium text-slate-900 hover:text-teal-700 transition-colors text-left"
                            >
                              {account.account_name}
                            </button>
                          ) : (
                            <div className="text-[15px] font-medium text-slate-900">{account.account_name}</div>
                          )}
                          {account.audience_segment && (
                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${segmentColor(account.audience_segment)}`}>
                              {account.audience_segment}
                            </span>
                          )}
                          {account.is_client && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs border border-slate-900/10 text-amber-800">
                              <ShieldOff className="w-3 h-3" />
                              Client · Suppressed
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${recommendationStyle(account.recommendation.tone)}`}>
                            {account.recommendation.label}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-medium">
                            {account.recommendation.fit}
                          </span>
                          <button
                            onClick={() => handleToggleClient(account)}
                            className="no-print text-xs text-slate-400 hover:text-amber-700 transition-colors underline"
                            title={account.is_client ? 'Remove client suppression' : 'Mark as client (suppress spend)'}
                          >
                            {account.is_client ? 'unsuppress' : 'mark client'}
                          </button>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                          {account.relatedAsset ? (
                            <>
                              <span className="px-2 py-0.5 rounded-md border border-slate-900/10 text-slate-700">Matched: {account.relatedAsset.company_name}</span>
                              <span className={`px-2 py-0.5 rounded-full font-medium ${tierColor(account.relatedAsset.commercial_priority_tier)}`}>
                                {priorityLabel(account.relatedAsset.commercial_priority_tier)}
                              </span>
                              <span className="text-slate-500">
                                {account.relatedAsset.asset_name}
                                {account.relatedAsset.modality ? ` · ${account.relatedAsset.modality}` : ''}
                                {account.relatedAsset.lead_indication ? ` · ${account.relatedAsset.lead_indication}` : ''}
                                {` · score ${account.relatedAsset.final_commercial_score}`}
                              </span>
                            </>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 font-medium">No tracker match</span>
                          )}
                        </div>
                        <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
                          <div className="rounded-lg bg-slate-50 border border-slate-900/[0.06] px-3 py-2">
                            <div className="text-xs font-medium text-slate-400">Why</div>
                            <div className="text-sm text-slate-700 mt-1 leading-relaxed">{account.recommendation.reason}</div>
                          </div>
                          <div className="rounded-lg bg-teal-50/60 border border-teal-100 px-3 py-2">
                            <div className="text-xs font-medium text-teal-700">Recommended next step</div>
                            <div className="text-sm text-teal-900 mt-1 leading-relaxed">{account.recommendation.nextStep}</div>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                          <span>{account.relatedChanges} weekly changes</span>
                          <span>{account.relatedScoreUpdates} score updates</span>
                          {account.pipeline > 0 && <span>{formatCurrency(account.pipeline)} pipeline</span>}
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-4 text-right text-sm flex-shrink-0">
                        <MiniMetric label="Engaged" value={formatNumber(account.accounts_engaged)} />
                        <MiniMetric label="Clicks" value={formatNumber(account.clicks)} />
                        {account.is_client ? (
                          <MiniMetric label="Spend" value="Suppressed" muted />
                        ) : (
                          <MiniMetric label="Spend" value={formatCurrency(account.spend)} />
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
      </section>
      )}

      {/* Top movers */}
      {(topMovers.length > 0 || flatScoresCount > 0) && (
        <section className="reveal reveal-delay-4">
          <header className="mb-6">
            <span className="prestige-eyebrow prestige-eyebrow-light">
              <TrendingUp className="w-3 h-3" />
              Movement
            </span>
            <h2 className="prestige-section-title mt-3">Top score movers</h2>
            {topMovers.length === 0 && flatScoresCount > 0 && (
              <p className="text-sm text-slate-500 mt-2">
                {flatScoresCount} {flatScoresCount === 1 ? 'asset was' : 'assets were'} re-evaluated this week but {flatScoresCount === 1 ? 'its' : 'their'} commercial score did not move.
              </p>
            )}
          </header>
          {topMovers.length === 0 ? null : (
          <div className="prestige-card overflow-hidden">
            <div className="divide-y divide-slate-900/[0.06]">
              {topMovers.map(s => (
                <div key={s.id} className="flex flex-col gap-3 px-6 py-4 transition-colors hover:bg-slate-50/60 sm:flex-row sm:items-center sm:gap-4">
                  <div className="flex-1 min-w-0">
                    <button
                      onClick={() => onOpenAsset(s.asset_id)}
                      className="text-sm font-medium text-slate-900 hover:text-teal-700 truncate block text-left transition-colors"
                    >
                      {s.asset_name}
                    </button>
                    <div className="text-xs text-slate-500 truncate">{s.company_name}</div>
                  </div>
                  <div className="flex items-center justify-between gap-4 text-sm sm:ml-auto sm:justify-start">
                    <div className="text-right">
                      <div className="text-xs font-medium text-slate-400">Commercial</div>
                      <div className="font-mono text-slate-700 mt-0.5">
                        {s.prev_final ?? '—'} <span className="text-slate-300">→</span> <span className="font-medium text-slate-900">{s.final_commercial_score}</span>
                      </div>
                    </div>
                    <DeltaBadge delta={s.delta} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          )}
        </section>
      )}

      {/* Tier changes */}
      {tierChangeDetails.length > 0 && (
        <section className="reveal reveal-delay-4">
          <header className="mb-6">
            <span className="prestige-eyebrow prestige-eyebrow-light">
              <AlertCircle className="w-3 h-3" />
              Audience Priority
            </span>
            <h2 className="prestige-section-title mt-3">Priority movement</h2>
            <p className="text-sm text-slate-500 mt-2 max-w-2xl leading-relaxed">
              Late Stage means an expected commercialization within 24 months. Priority 1 is within 18 months;
              Priority 2 is beyond 18 and within 24 months. Historical movements below retain the rules and evidence recorded at the time;
              use the Late Stage audience for current membership.
            </p>
          </header>
          <div className="prestige-card overflow-hidden">
            <div className="divide-y divide-slate-900/[0.06]">
              {tierChangeDetails.map(({ score: s, reason }) => (
                <div key={s.id} className="px-6 py-4 hover:bg-slate-50/60 transition-colors">
                  <button
                    onClick={() => onOpenAsset(s.asset_id)}
                    className="text-sm font-medium text-slate-900 hover:text-teal-700 transition-colors"
                  >
                    {s.asset_name}
                  </button>
                  <span className="text-sm text-slate-500"> · {s.company_name}</span>
                  <div className="flex flex-wrap items-center gap-3 mt-2">
                    {s.prev_commercial_tier && s.prev_commercial_tier !== s.commercial_priority_tier && (
                      <div className="inline-flex items-center gap-1.5 text-xs">
                        <span className="text-slate-500">Audience priority:</span>
                        <span className={`px-2 py-0.5 rounded font-medium ${tierColor(s.prev_commercial_tier)}`}>{priorityLabel(s.prev_commercial_tier)}</span>
                        <ArrowUpRight className="w-3 h-3 text-slate-400" />
                        <span className={`px-2 py-0.5 rounded font-medium ${tierColor(s.commercial_priority_tier)}`}>{priorityLabel(s.commercial_priority_tier)}</span>
                      </div>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="rounded-lg bg-slate-50 border border-slate-900/[0.06] px-3 py-2">
                      <div className="text-xs font-medium text-slate-400">Why it moved</div>
                      <div className="text-sm text-slate-700 mt-1 leading-relaxed">
                        {directEvidenceUrl(reason?.source_url)
                          ? priorityDisplayCopy(reason?.why_it_matters) || 'Review the cited source and launch window before acting.'
                          : 'No direct source is attached to this priority change. Treat the reason as unverified until the launch window is reviewed.'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-teal-50/60 border border-teal-100 px-3 py-2">
                      <div className="text-xs font-medium text-teal-700">Score impact</div>
                      <div className="text-sm text-teal-900 mt-1 leading-relaxed">
                        {reason?.score_impact_explanation || `Commercial score ${s.prev_final ?? '—'} to ${s.final_commercial_score}.`}
                        {directEvidenceUrl(reason?.source_url) && (
                          <a href={directEvidenceUrl(reason?.source_url)!} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-0.5 text-teal-700 font-medium hover:underline">
                            Source <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

function findRelatedAsset(row: CgtAbmWeeklyEngagement, assets: AssetContext[]): AssetContext | undefined {
  const account = row.normalized_account_name || normalizeAccountName(row.account_name);
  if (!account) return undefined;

  const exact = assets.filter(asset => normalizeAccountName(asset.company_name) === account);
  if (exact.length > 0) return strongestAsset(exact);

  const fuzzy = assets.filter(asset => {
    const company = normalizeAccountName(asset.company_name);
    return company.length >= 5 && account.length >= 5 && (company.includes(account) || account.includes(company));
  });
  return fuzzy.length > 0 ? strongestAsset(fuzzy) : undefined;
}

function strongestAsset(assets: AssetContext[]): AssetContext {
  return [...assets].sort((a, b) =>
    (b.final_commercial_score || 0) - (a.final_commercial_score || 0)
  )[0];
}

function buildAbmRecommendation(
  row: CgtAbmWeeklyEngagement,
  asset: AssetContext | undefined,
  relatedChanges: number,
  relatedScoreUpdates: number
): AbmRecommendation {
  const hasEngagement = row.accounts_engaged > 0 || row.clicks > 0;
  const hasPipeline = row.pipeline > 0 || row.new_pipeline > 0 || row.closed_won_pipeline > 0;

  if (!asset) {
    if (hasEngagement || hasPipeline) {
      return {
        tone: 'add',
        label: 'Add / research',
        fit: 'Unknown fit',
        reason: `${row.account_name} is engaged in ABM but is not currently matched to a CGT tracker company. Treat this as a database gap until we verify whether they have a relevant cell or gene therapy asset.`,
        nextStep: 'Create a candidate tracker entry, verify CGT pipeline/therapy and U.S. commercialization path from primary sources, then decide whether to assign it to weekly monitoring.',
      };
    }

    return {
      tone: 'research',
      label: 'Research fit',
      fit: 'Unknown fit',
      reason: `${row.account_name} is present in the ABM report but has no tracker match and no clear engagement spike.`,
      nextStep: 'Do a lightweight fit check before adding. If no CGT asset or commercialization relevance is found, keep it out of the tracker.',
    };
  }

  const therapy = describeTherapy(asset);
  const timely = asset.commercial_priority_tier === 'Tier 1' || /yes/i.test(asset.likely_us_launch_within_24_months || '');
  const meaningfulMovement = relatedChanges > 0 || relatedScoreUpdates > 0;
  const strongScore = (asset.final_commercial_score || 0) >= 50 || asset.commercial_priority_tier === 'Tier 2';

  if (hasEngagement && (timely || meaningfulMovement)) {
    return {
      tone: 'market',
      label: 'Market now',
      fit: 'High fit',
      reason: `${row.account_name} is engaging and maps to ${therapy}. ${timely ? 'The asset is inside the 18-month Priority 1 commercialization window.' : 'This week’s tracker activity gives the outreach a timely hook.'}`,
      nextStep: 'Start/refresh ABM outreach this week. Anchor messaging to commercialization readiness, launch support, manufacturing access, and the latest tracker signal.',
    };
  }

  if (hasEngagement && strongScore) {
    return {
      tone: 'nurture',
      label: 'Nurture',
      fit: 'Possible fit',
      reason: `${row.account_name} is engaged and has a tracked CGT therapy (${therapy}), but there is no urgent weekly catalyst or Priority 1 commercialization trigger.`,
      nextStep: 'Keep in the ABM nurture lane. Use education-oriented content and watch for regulatory, manufacturing, or commercial hiring signals before escalating.',
    };
  }

  if (hasEngagement) {
    return {
      tone: 'research',
      label: 'Qualify',
      fit: 'Possible fit',
      reason: `${row.account_name} is engaged and matched to ${therapy}, but the current score/priority does not yet justify aggressive commercialization messaging.`,
      nextStep: 'Have research validate launch timing, manufacturing pathway, and U.S. commercial path before moving this account into active campaign focus.',
    };
  }

  return {
    tone: 'deprioritize',
    label: 'Do not prioritize',
    fit: 'Low fit',
    reason: `${row.account_name} has a tracker match (${therapy}) but no meaningful ABM engagement in this upload.`,
    nextStep: 'Do not spend active ABM effort this week. Keep monitoring in the CGT tracker and re-rank if engagement or material signals appear.',
  };
}

function describeTherapy(asset: AssetContext): string {
  const parts = [
    asset.asset_name,
    asset.modality,
    asset.lead_indication || asset.target_indication,
    asset.phase_regulatory_status,
  ].filter(Boolean);
  return parts.join(' / ');
}

function recommendationStyle(tone: AbmRecommendationTone): string {
  switch (tone) {
    case 'market':
      return 'bg-emerald-100 text-emerald-800';
    case 'add':
      return 'bg-violet-100 text-violet-800';
    case 'nurture':
      return 'bg-blue-100 text-blue-800';
    case 'research':
      return 'bg-amber-100 text-amber-800';
    case 'deprioritize':
      return 'bg-slate-100 text-slate-600';
  }
}

function formatCurrency(value: number | null | undefined): string {
  const safeValue = value || 0;
  if (Math.abs(safeValue) >= 1_000_000) {
    return `$${(safeValue / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 1 })}M`;
  }
  return safeValue.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });
}

function formatNumber(value: number | null | undefined): string {
  return (value || 0).toLocaleString();
}

function formatPercent(value: number | null | undefined): string {
  if (value == null) return '—';
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
}

function MiniMetric({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div>
      <div className="text-xs font-medium text-slate-400">{label}</div>
      <div className={`font-mono font-medium mt-1 ${muted ? 'text-slate-400 text-xs' : 'text-slate-800'}`}>{value}</div>
    </div>
  );
}

function HeroMetric({ value, label, sub }: { value: number; label: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 font-mono text-2xl font-medium tabular-nums text-slate-900">{value.toLocaleString()}</dd>
      {sub && <dd className="mt-0.5 text-xs text-slate-500">{sub}</dd>}
    </div>
  );
}

function DeltaBadge({ delta }: { delta: number }) {
  if (delta === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
        <Minus className="w-3 h-3" /> 0
      </span>
    );
  }
  const up = delta > 0;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded ${
      up ? 'text-emerald-700 bg-emerald-50' : 'text-rose-700 bg-rose-50'
    }`}>
      {up ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
      {up ? '+' : ''}{delta}
    </span>
  );
}

interface StatProps {
  label: string;
  value: number | string;
  icon: typeof ClipboardList;
  color: 'teal' | 'blue' | 'amber' | 'slate';
  sub?: string;
}
function Stat({ label, value, sub }: StatProps) {
  return (
    <div className="rounded-2xl border border-slate-900/[0.08] bg-white p-5">
      <div className="text-sm text-slate-600">{label}</div>
      <div className="mt-3 font-mono text-3xl font-medium tabular-nums text-slate-900">{value.toLocaleString()}</div>
      {sub && <div className="mt-1.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

const BRIEF_ACCENT: Record<string, { bar: string; chip: string; ring: string }> = {
  'On-Market': { bar: 'bg-slate-500', chip: 'bg-slate-50 text-slate-700 border-slate-900/10', ring: 'text-slate-600' },
  'Late-Stage': { bar: 'bg-teal-700', chip: 'bg-slate-50 text-teal-800 border-slate-900/10', ring: 'text-teal-700' },
  'Early Stage': { bar: 'bg-slate-400', chip: 'bg-slate-50 text-slate-700 border-slate-900/10', ring: 'text-slate-600' },
  default: { bar: 'bg-slate-400', chip: 'bg-slate-50 text-slate-700 border-slate-900/10', ring: 'text-slate-600' },
};

function briefAccent(name: string) {
  return BRIEF_ACCENT[name] || BRIEF_ACCENT.default;
}

function EngagementBriefSection({ brief, spotlights }: { brief: { period_label: string; view_window: string; generated_at: string; content: BriefContent }; spotlights: AccountBehavior[] }) {
  const c = brief.content;
  if (!c.segments?.length) return null;

  const generated = new Date(brief.generated_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <>
      <section className="reveal reveal-delay-3 space-y-6">
        <header className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <span className="prestige-eyebrow prestige-eyebrow-light">
              <Target className="w-3 h-3" />
              Audience Engagement
            </span>
            <h2 className="prestige-section-title mt-3">Who is engaging, and with what</h2>
            <p className="text-sm text-slate-500 mt-2 max-w-2xl leading-relaxed">
              On-Market and Late-Stage biopharma engagement across the site, campaigns, keyword research, and Bombora surge.
            </p>
          </div>
          <div className="text-xs text-slate-500 text-right">
            <div className="font-medium">{brief.view_window}</div>
            <div>{generated}</div>
          </div>
        </header>

        {c.headline && (
          <div className="prestige-card p-5">
            <p className="text-sm text-slate-700 leading-relaxed">{c.headline}</p>
          </div>
        )}

        {c.overlap_note && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4">
            <div className="flex items-start gap-2.5">
              <Link2 className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-medium text-amber-800">Segment overlap</div>
                <p className="text-sm text-amber-900 mt-1 leading-relaxed">{c.overlap_note}</p>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {c.segments.map(seg => (
            <BriefSegmentCard key={seg.name} seg={seg} />
          ))}
        </div>
      </section>

      {spotlights.length > 0 && (
        <section className="reveal reveal-delay-4">
          <header className="mb-6">
            <span className="prestige-eyebrow prestige-eyebrow-light">
              <Users className="w-3 h-3" />
              Account Spotlights
            </span>
            <h2 className="prestige-section-title mt-3">Notable account behavior</h2>
          </header>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {spotlights.slice(0, 6).map((b, i) => (
              <div key={`${b.account}-${i}`} className="prestige-card p-4">
                <div className="text-sm font-medium text-slate-900">{b.account}</div>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{b.summary}</p>
                <p className="text-xs font-medium text-teal-700 mt-2">{b.signal}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {c.recommended_actions && c.recommended_actions.length > 0 && (
        <section className="reveal reveal-delay-4">
          <header className="mb-6">
            <span className="prestige-eyebrow prestige-eyebrow-light">
              <Target className="w-3 h-3" />
              Engagement-Based Actions
            </span>
            <h2 className="prestige-section-title mt-3">Recommended next steps</h2>
          </header>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[...c.recommended_actions].sort((a, b) => a.priority - b.priority).map(action => (
              <div key={`${action.priority}-${action.account}`} className="prestige-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900">{action.account}</div>
                    <div className="text-xs font-medium text-teal-700 mt-1">{action.action}</div>
                  </div>
                  <span className="rounded-full bg-slate-100 border border-slate-900/[0.08] px-2 py-0.5 text-xs font-medium text-slate-500">#{action.priority}</span>
                </div>
                <p className="text-sm text-slate-700 leading-relaxed mt-3">{action.why}</p>
                <div className="rounded-lg bg-slate-50 border border-slate-900/[0.06] px-3 py-2 mt-3">
                  <div className="text-xs font-medium text-slate-400">Next step</div>
                  <p className="text-sm text-slate-800 leading-relaxed mt-1">{action.next_step}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {c.key_takeaways && c.key_takeaways.length > 0 && (
        <section className="reveal reveal-delay-4">
          <header className="mb-4">
            <span className="prestige-eyebrow prestige-eyebrow-light">
              <Sparkles className="w-3 h-3" />
              Takeaways
            </span>
            <h2 className="prestige-section-title mt-3">What it means</h2>
          </header>
          <div className="prestige-card p-5">
            <ul className="space-y-2.5">
              {c.key_takeaways.map((t, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm text-slate-700 leading-relaxed">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-teal-500 flex-shrink-0" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {c.accuracy_flags && c.accuracy_flags.length > 0 && (
        <div className="rounded-xl border border-slate-900/[0.08] bg-slate-50 px-5 py-4">
          <div className="flex items-center gap-2 mb-3">
            <AlertCircle className="w-4 h-4 text-slate-500" />
            <h3 className="text-xs font-medium text-slate-600">Accuracy flags</h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {c.accuracy_flags.map((f, i) => (
              <div key={i} className="rounded-lg bg-white border border-slate-900/[0.08] p-3">
                <div className="text-sm font-medium text-slate-800">{f.label}</div>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{f.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function BriefSegmentCard({ seg }: { seg: BriefSegment }) {
  const a = briefAccent(seg.name);
  return (
    <div className="prestige-card overflow-hidden flex flex-col">
      <div className={`h-1 w-full ${a.bar}`} />
      <div className="p-5 space-y-4 flex-1">
        <div className="flex items-center gap-2">
          <Layers className={`w-4 h-4 ${a.ring}`} />
          <h3 className="text-base font-medium text-slate-900">{seg.name}</h3>
          {seg.channel_mix && <span className="text-xs text-slate-400 ml-auto">{seg.channel_mix}</span>}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg bg-slate-50 border border-slate-900/[0.06] px-3 py-2 text-center">
            <div className="text-xl font-medium text-slate-900">{seg.segment_size}</div>
            <div className="text-xs font-medium text-slate-400">In segment</div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-900/[0.06] px-3 py-2 text-center">
            <div className={`text-xl font-medium ${a.ring}`}>{seg.on_site}</div>
            <div className="text-xs font-medium text-slate-400">On site</div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-900/[0.06] px-3 py-2 text-center">
            <div className="text-xl font-medium text-slate-900">{seg.on_site_pct}%</div>
            <div className="text-xs font-medium text-slate-400">Rate</div>
          </div>
        </div>

        {seg.on_site_accounts?.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-xs font-medium text-slate-500">On the site</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {seg.on_site_accounts.map(name => (
                <span key={name} className={`px-2 py-0.5 rounded-full text-xs font-medium border ${a.chip}`}>{name}</span>
              ))}
            </div>
            {seg.shared_note && <p className="text-xs text-slate-500 mt-2 leading-relaxed">{seg.shared_note}</p>}
          </div>
        )}

        {seg.top_pages && seg.top_pages.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-xs font-medium text-slate-500">Top pages</span>
            </div>
            <div className="space-y-1">
              {seg.top_pages.slice(0, 4).map((p, i) => (
                <div key={i} className="flex items-center justify-between gap-3 text-xs py-1 border-b border-slate-50 last:border-0">
                  <span className="text-slate-700 truncate">{p.page}</span>
                  <span className="text-slate-500 flex-shrink-0 font-mono">
                    {p.accounts} acct · {p.events} ev
                  </span>
                </div>
              ))}
            </div>
            {seg.page_note && <p className="text-xs text-slate-500 mt-2 leading-relaxed">{seg.page_note}</p>}
          </div>
        )}

        {seg.campaigns && seg.campaigns.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <Megaphone className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-xs font-medium text-slate-500">Campaign reach</span>
            </div>
            <div className="space-y-2">
              {seg.campaigns.slice(0, 3).map((cp, i) => (
                <div key={i}>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-600 truncate">{cp.name}</span>
                    <span className="font-medium text-slate-800 flex-shrink-0">{cp.reach_pct}%</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className={`h-full ${a.bar}`} style={{ width: `${Math.min(100, cp.reach_pct)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {seg.keywords && seg.keywords.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <SearchIcon className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-xs font-medium text-slate-500">What they search</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {seg.keywords.map((k, i) => (
                <span key={i} className="px-2 py-0.5 rounded-full text-xs bg-slate-100 text-slate-700">
                  {k.term} <span className="text-slate-400">{k.score}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {seg.bombora && seg.bombora.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <Flame className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-xs font-medium text-slate-500">Intent surge</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {seg.bombora.map((t, i) => (
                <span key={i} className="px-2 py-0.5 rounded-md text-xs border border-slate-900/10 text-orange-800">
                  {t.topic} <span className="text-orange-400">{t.score}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Two briefs share this page: the trial fit brief (new ClinicalTrials.gov
// registrations screened against the PFM fit rules) and the asset brief
// (reviewed changes across tracked therapies).
export function WeeklyBriefPage({ onOpenAsset, abm = false }: Props) {
  const [view, setView] = useState<'fit' | 'assets'>(() => {
    try { return (localStorage.getItem('weekly-brief-view') as 'fit' | 'assets') || 'fit'; } catch { return 'fit'; }
  });
  const pick = (v: 'fit' | 'assets') => { setView(v); try { localStorage.setItem('weekly-brief-view', v); } catch { /* storage unavailable */ } };
  return (
    <div>
      <div role="tablist" aria-label="Weekly brief" className="mb-8 inline-flex rounded-lg border border-slate-900/10 bg-white p-1 text-sm">
        {([['fit', 'Trial fit brief'], ['assets', 'Asset changes']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={view === k} onClick={() => pick(k)}
            className={`rounded-md px-3 py-1.5 ${view === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}>{label}</button>
        ))}
      </div>
      {view === 'fit' ? <FitBrief /> : <AssetBrief onOpenAsset={onOpenAsset} abm={abm} />}
    </div>
  );
}
