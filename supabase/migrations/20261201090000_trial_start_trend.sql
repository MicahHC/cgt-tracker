-- Monthly study starts over the last p_months full months (Eastern time; the
-- current month is excluded), from the latest complete registry snapshot, split by
-- PFM modality and therapeutic-area group. Read-only; feeds the Trials
-- "Trial starts" chart. Start dates are as registered (anticipated for
-- not-yet-recruiting studies); studies without a start date are excluded and
-- reported separately so the chart can say so.
create or replace function public.trial_start_trend(p_months int default 24)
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
  bounds as (
    select (date_trunc('month', now() at time zone 'America/New_York') - make_interval(months => greatest(p_months, 1)))::date as first_month,
           date_trunc('month', now() at time zone 'America/New_York')::date as last_month
  ),
  s as (
    select t.study_start_date, t.modality, coalesce(t.therapeutic_area_group, 'Other') as area
    from cgt_trial_market_snapshots t join run r on r.snapshot_week = t.snapshot_week
  )
  select jsonb_build_object(
    'snapshot_week', (select snapshot_week from run),
    'first_month', (select first_month from bounds),
    'last_month', (select last_month from bounds),
    'total', (select count(*) from s),
    'with_start', (select count(*) from s where study_start_date is not null),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('m', to_char(m, 'YYYY-MM'), 'mod', modality, 'area', area, 'n', n) order by m)
      from (
        select date_trunc('month', study_start_date)::date m, modality, area, count(*)::int n
        from s, bounds b
        where study_start_date >= b.first_month and study_start_date < b.last_month
        group by 1, 2, 3
      ) x
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.trial_start_trend(int) from public;
grant execute on function public.trial_start_trend(int) to anon, authenticated;
