-- Market intelligence summary from the latest complete registry snapshot.
-- Read-only. Feeds the Market Intelligence page: modality momentum (study
-- starts in the last 12 full months vs the 12 before), the most active
-- sponsors, and the active pipeline by phase and modality. Only the nine PFM
-- modalities are counted. Start dates are as registered.
create or replace function public.trial_market_summary()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with run as (
    select snapshot_week from cgt_market_snapshot_runs
    where status = 'succeeded' and coverage_status = 'complete'
    order by snapshot_week desc limit 1
  ),
  b as (
    select date_trunc('month', now() at time zone 'America/New_York')::date as cur,
           (date_trunc('month', now() at time zone 'America/New_York') - interval '12 months')::date as last12,
           (date_trunc('month', now() at time zone 'America/New_York') - interval '24 months')::date as prior12
  ),
  s as (
    select t.* from cgt_trial_market_snapshots t join run r on r.snapshot_week = t.snapshot_week
    where t.modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic',
      'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy',
      'Radiopharmaceutical', 'Peptide & oligonucleotide')
  ),
  momentum as (
    select s.modality,
      count(*) filter (where s.study_start_date >= b.last12 and s.study_start_date < b.cur)::int as last12,
      count(*) filter (where s.study_start_date >= b.prior12 and s.study_start_date < b.last12)::int as prior12
    from s, b group by s.modality
  ),
  sponsors as (
    select s.sponsor_name, max(s.sponsor_class) as sponsor_class, count(*)::int as starts,
      mode() within group (order by s.modality) as top_modality,
      count(distinct s.modality)::int as modalities
    from s, b
    where s.study_start_date >= b.last12 and s.study_start_date < b.cur and coalesce(s.sponsor_name, '') <> ''
    group by s.sponsor_name order by starts desc, s.sponsor_name limit 12
  ),
  pipeline as (
    select s.modality,
      case
        when s.phase in ('EARLY_PHASE1', 'PHASE1') then 'Phase 1'
        when s.phase = 'PHASE1, PHASE2' then 'Phase 1/2'
        when s.phase = 'PHASE2' then 'Phase 2'
        when s.phase = 'PHASE2, PHASE3' then 'Phase 2/3'
        when s.phase = 'PHASE3' then 'Phase 3'
        when s.phase = 'PHASE4' then 'Phase 4'
        else 'Not phased'
      end as phase_group,
      count(*)::int as n
    from s
    where s.overall_status in ('RECRUITING', 'NOT_YET_RECRUITING', 'ENROLLING_BY_INVITATION', 'ACTIVE_NOT_RECRUITING')
    group by 1, 2
  )
  select jsonb_build_object(
    'snapshot_week', (select snapshot_week from run),
    'last12_from', (select last12 from b), 'last12_to', (select cur from b),
    'prior12_from', (select prior12 from b),
    'momentum', coalesce((select jsonb_agg(to_jsonb(m) order by m.last12 desc) from momentum m), '[]'::jsonb),
    'sponsors', coalesce((select jsonb_agg(to_jsonb(x) order by x.starts desc, x.sponsor_name) from sponsors x), '[]'::jsonb),
    'pipeline', coalesce((select jsonb_agg(to_jsonb(p)) from pipeline p), '[]'::jsonb),
    'active_total', (select coalesce(sum(n), 0) from pipeline)
  );
$$;

revoke all on function public.trial_market_summary() from public;
grant execute on function public.trial_market_summary() to anon, authenticated;
