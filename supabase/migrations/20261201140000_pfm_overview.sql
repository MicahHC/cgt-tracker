-- PFM overview: the figures behind the "Trial landscape" page.
-- Read-only, latest complete registry snapshot, nine PFM modalities only, the
-- same scope as trial_market_summary. Months are full Eastern-time months.
-- "Active" = recruiting, not yet recruiting, enrolling by invitation or active.
-- Primary completion dates are as registered (often estimated by the sponsor).
create or replace function public.pfm_overview()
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
    select (now() at time zone 'America/New_York')::date as today,
           date_trunc('month', now() at time zone 'America/New_York')::date as cur,
           (date_trunc('month', now() at time zone 'America/New_York') - interval '12 months')::date as last12,
           (date_trunc('month', now() at time zone 'America/New_York') - interval '18 months')::date as last18,
           (date_trunc('month', now() at time zone 'America/New_York') - interval '24 months')::date as prior12
  ),
  s as (
    select t.*,
      case
        when t.phase in ('EARLY_PHASE1', 'PHASE1') then 'Phase 1'
        when t.phase = 'PHASE1, PHASE2' then 'Phase 1/2'
        when t.phase = 'PHASE2' then 'Phase 2'
        when t.phase = 'PHASE2, PHASE3' then 'Phase 2/3'
        when t.phase = 'PHASE3' then 'Phase 3'
        when t.phase = 'PHASE4' then 'Phase 4'
        else 'Not phased'
      end as phase_group,
      t.overall_status in ('RECRUITING', 'NOT_YET_RECRUITING', 'ENROLLING_BY_INVITATION', 'ACTIVE_NOT_RECRUITING') as active
    from cgt_trial_market_snapshots t join run r on r.snapshot_week = t.snapshot_week
    where t.modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic',
      'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy',
      'Radiopharmaceutical', 'Peptide & oligonucleotide')
  ),
  -- primary completion in the next 12 months, active studies only
  due as (
    select s.* from s, b
    where s.active and s.primary_completion_date >= b.today and s.primary_completion_date < (b.today + interval '12 months')::date
  ),
  ridge as (
    select s.modality, to_char(date_trunc('month', s.study_start_date), 'YYYY-MM') as month, count(*)::int as n
    from s, b where s.study_start_date >= b.last18 and s.study_start_date < b.cur
    group by 1, 2
  ),
  due_month as (
    select to_char(date_trunc('month', d.primary_completion_date), 'YYYY-MM') as month,
      count(*) filter (where d.sponsor_class = 'INDUSTRY')::int as industry,
      count(*) filter (where coalesce(d.sponsor_class, '') <> 'INDUSTRY')::int as other
    from due d group by 1
  ),
  readouts as (
    select d.nct_id, d.study_title, d.sponsor_name, d.modality, d.phase_group, d.overall_status,
      d.study_start_date, d.primary_completion_date, d.source_url
    from due d, b
    where d.sponsor_class = 'INDUSTRY' and d.phase_group in ('Phase 1/2', 'Phase 2', 'Phase 2/3')
      and d.primary_completion_date < (b.today + interval '6 months')::date
    order by d.primary_completion_date, d.nct_id limit 60
  ),
  sponsors as (
    select s.sponsor_name, max(s.sponsor_class) as sponsor_class,
      count(*) filter (where s.active)::int as active,
      count(*) filter (where s.study_start_date >= b.last12 and s.study_start_date < b.cur)::int as starts12,
      count(*) filter (where s.active and s.primary_completion_date >= b.today and s.primary_completion_date < (b.today + interval '12 months')::date)::int as due12,
      count(*) filter (where s.active and s.phase_group in ('Phase 2/3', 'Phase 3'))::int as late,
      mode() within group (order by s.modality) filter (where s.active) as top_modality
    from s, b
    where coalesce(s.sponsor_name, '') <> '' and s.sponsor_class = 'INDUSTRY'
    group by s.sponsor_name
    having count(*) filter (where s.active) > 0
    order by active desc, s.sponsor_name limit 40
  )
  select jsonb_build_object(
    'snapshot_week', (select snapshot_week from run),
    'today', (select today from b),
    'last18_from', (select last18 from b), 'cur_month', (select cur from b),
    'active_total', (select count(*) from s where active),
    'active_industry', (select count(*) from s where active and sponsor_class = 'INDUSTRY'),
    'industry_sponsors_active', (select count(distinct sponsor_name) from s where active and sponsor_class = 'INDUSTRY'),
    'starts_last12', (select count(*) from s, b where s.study_start_date >= b.last12 and s.study_start_date < b.cur),
    'starts_prior12', (select count(*) from s, b where s.study_start_date >= b.prior12 and s.study_start_date < b.last12),
    'due12', (select count(*) from due),
    'due12_industry', (select count(*) from due where sponsor_class = 'INDUSTRY'),
    'ridge', coalesce((select jsonb_agg(to_jsonb(r)) from ridge r), '[]'::jsonb),
    'due_by_month', coalesce((select jsonb_agg(to_jsonb(m) order by m.month) from due_month m), '[]'::jsonb),
    'readouts', coalesce((select jsonb_agg(to_jsonb(x) order by x.primary_completion_date, x.nct_id) from readouts x), '[]'::jsonb),
    'sponsors', coalesce((select jsonb_agg(to_jsonb(x) order by x.active desc, x.sponsor_name) from sponsors x), '[]'::jsonb)
  );
$$;

revoke all on function public.pfm_overview() from public, anon;
grant execute on function public.pfm_overview() to authenticated;
