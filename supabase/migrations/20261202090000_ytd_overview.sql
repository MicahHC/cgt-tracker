-- Overview on a year-to-date basis: every Overview figure and trend compares
-- 1 January to today with the same dates last year, from the latest complete
-- U.S. registry snapshot. Weekly items (new registrations, announcements)
-- stay in the weekly brief.

create or replace function public.refresh_trends()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_week date := date_trunc('week', (now() at time zone 'America/New_York'))::date;
  v_today date := (now() at time zone 'America/New_York')::date;
  v_y0 date := date_trunc('year', (now() at time zone 'America/New_York'))::date;
  v_ly0 date := (date_trunc('year', (now() at time zone 'America/New_York')) - interval '1 year')::date;
  v_lyt date := ((now() at time zone 'America/New_York') - interval '1 year')::date;
  v_window text := format('1 Jan to %s %s vs the same dates in %s', to_char((now() at time zone 'America/New_York'), 'FMDD Mon'), to_char((now() at time zone 'America/New_York'), 'YYYY'), to_char((now() at time zone 'America/New_York') - interval '1 year', 'YYYY'));
  v_snap text;
  v_n int;
begin
  select snapshot_week into v_snap from cgt_market_snapshot_runs where status = 'succeeded' and coverage_status = 'complete' order by snapshot_week desc limit 1;
  delete from cgt_trends where week_start = v_week;

  -- Starts by modality: last 12 full months vs the 12 before. The newest
  -- 3 months are left out because registrations lag study starts.
  insert into cgt_trends (week_start, trend_key, category, modality, statement, direction, metric_now, metric_prior, change_pct, n, evidence)
  select v_week, 'starts:' || modality, 'Study starts', modality,
    format('%s: industry study starts %s %s%% year to date (%s vs %s)', modality, case when now_n >= prior_n then 'up' else 'down' end,
      abs(round(100.0 * (now_n - prior_n) / prior_n)), now_n, prior_n),
    case when now_n >= prior_n then 'up' else 'down' end, now_n, prior_n, round(100.0 * (now_n - prior_n) / prior_n, 1), now_n,
    jsonb_build_object('window', v_window, 'source', 'Registry snapshot ' || v_snap)
  from (
    select modality,
      count(*) filter (where study_start_date >= v_y0 and study_start_date <= v_today)::int as now_n,
      count(*) filter (where study_start_date >= v_ly0 and study_start_date <= v_lyt)::int as prior_n
    from cgt_trial_market_snapshots
    where snapshot_week = v_snap and sponsor_class = 'INDUSTRY' and modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic',
      'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide')
    group by 1
  ) x
  where prior_n >= 20 and abs(now_n - prior_n) >= greatest(5, 0.1 * prior_n);

  -- Precision therapeutic areas: industry starts, last 12 months vs prior 12.
  insert into cgt_trends (week_start, trend_key, category, modality, statement, direction, metric_now, metric_prior, change_pct, n, evidence)
  select v_week, 'ta:' || ta, 'Therapeutic area', null,
    format('%s: industry study starts %s %s%% year to date (%s vs %s)', ta, case when now_n >= prior_n then 'up' else 'down' end,
      abs(round(100.0 * (now_n - prior_n) / prior_n)), now_n, prior_n),
    case when now_n >= prior_n then 'up' else 'down' end, now_n, prior_n, round(100.0 * (now_n - prior_n) / prior_n, 1), now_n,
    jsonb_build_object('window', v_window, 'area', ta, 'top_modality', top_modality, 'source', 'Registry snapshot ' || v_snap)
  from (
    select pfm_ta(therapeutic_area_group, oncology_type, rare_disease, therapeutic_area) as ta,
      count(*) filter (where study_start_date >= v_y0 and study_start_date <= v_today)::int as now_n,
      count(*) filter (where study_start_date >= v_ly0 and study_start_date <= v_lyt)::int as prior_n,
      mode() within group (order by modality) filter (where study_start_date >= v_y0) as top_modality
    from cgt_trial_market_snapshots
    where snapshot_week = v_snap and sponsor_class = 'INDUSTRY'
      and modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic', 'Checkpoint inhibitor / IO',
        'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide')
    group by 1
  ) x
  where ta <> 'Outside the taxonomy' and prior_n >= 15 and abs(now_n - prior_n) >= greatest(4, 0.1 * prior_n);

  -- Indications growing inside a modality (industry starts).
  insert into cgt_trends (week_start, trend_key, category, modality, statement, direction, metric_now, metric_prior, change_pct, n, evidence)
  select v_week, 'indication:' || modality || ':' || area, 'Indication shift', modality,
    format('%s: %s starts in %s, up from %s in the same period last year', modality, now_n, area, prior_n),
    'up', now_n, prior_n, round(100.0 * (now_n - prior_n) / greatest(prior_n, 1), 1), now_n,
    jsonb_build_object('window', v_window, 'area', area, 'source', 'Registry snapshot ' || v_snap)
  from (
    select modality, therapeutic_area as area,
      count(*) filter (where study_start_date >= v_y0 and study_start_date <= v_today)::int as now_n,
      count(*) filter (where study_start_date >= v_ly0 and study_start_date <= v_lyt)::int as prior_n
    from cgt_trial_market_snapshots
    where snapshot_week = v_snap and coalesce(therapeutic_area, '') not in ('', 'Cancer', 'Other') and sponsor_class = 'INDUSTRY'
      and modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic', 'Checkpoint inhibitor / IO',
        'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide')
    group by 1, 2
  ) x
  where now_n >= 8 and now_n >= 1.5 * greatest(prior_n, 1);

  -- Sponsors adding studies fastest (industry, last 6 months vs prior 6).
  insert into cgt_trends (week_start, trend_key, category, modality, statement, direction, metric_now, metric_prior, change_pct, n, evidence)
  select v_week, 'sponsor:' || pfm_company_key(sponsor_name), 'Sponsor momentum', top_modality,
    format('%s started %s studies year to date, up from %s in the same period last year; mostly %s', sponsor_name, now_n, prior_n, top_modality),
    'up', now_n, prior_n, round(100.0 * (now_n - prior_n) / greatest(prior_n, 1), 1), now_n,
    jsonb_build_object('window', v_window, 'source', 'Registry snapshot ' || v_snap)
  from (
    select sponsor_name,
      count(*) filter (where study_start_date >= v_y0 and study_start_date <= v_today)::int as now_n,
      count(*) filter (where study_start_date >= v_ly0 and study_start_date <= v_lyt)::int as prior_n,
      mode() within group (order by modality) as top_modality
    from cgt_trial_market_snapshots
    where snapshot_week = v_snap and sponsor_class = 'INDUSTRY'
      and modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic', 'Checkpoint inhibitor / IO',
        'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide')
    group by 1
  ) x
  where now_n >= 6 and now_n >= 2 * greatest(prior_n, 1)
  order by now_n desc limit 10;

  -- New U.S. registrations: last 4 complete weeks vs the 8 before.
  insert into cgt_trends (week_start, trend_key, category, modality, statement, direction, metric_now, metric_prior, change_pct, n, evidence)
  select v_week, 'registrations:' || modality, 'New registrations', modality,
    format('%s: %s new U.S. registrations in the last 4 weeks, %s a week vs %s a week before', modality, now_n,
      round(now_n / 4.0, 1), round(prior_n / 8.0, 1)),
    case when now_n / 4.0 >= prior_n / 8.0 then 'up' else 'down' end, round(now_n / 4.0, 2), round(prior_n / 8.0, 2),
    round(100.0 * (now_n / 4.0 - prior_n / 8.0) / (prior_n / 8.0), 1), now_n,
    jsonb_build_object('source', 'Weekly fit brief, U.S. registrations')
  from (
    select t.modality,
      count(*) filter (where t.week_start >= v_week - 28)::int as now_n,
      count(*) filter (where t.week_start < v_week - 28 and t.week_start >= v_week - 84)::int as prior_n
    from cgt_fit_brief_trials t join cgt_fit_brief_runs r using (week_start)
    where t.region = 'US' and coalesce(r.through_date, r.week_end) >= r.week_end and t.week_start >= v_week - 84 and t.week_start < v_week
    group by 1
  ) x
  where prior_n >= 16 and now_n >= 6 and abs(now_n / 4.0 - prior_n / 8.0) >= 0.3 * (prior_n / 8.0);

  -- Announcements: IND clearances and first dosings by modality, last 30 days.
  insert into cgt_trends (week_start, trend_key, category, modality, statement, direction, metric_now, metric_prior, change_pct, n, evidence)
  select v_week, 'news:' || modality, 'Announcements', modality,
    format('%s: %s U.S. IND clearances, first dosings or trial starts announced in the last 30 days', modality, n), 'up', n, null, null, n,
    jsonb_build_object('source', 'PR Newswire and SEC 8-K filings')
  from (select modality, count(*)::int as n from cgt_news_signals where region = 'US' and published_at >= now() - interval '30 days' group by 1) x
  where n >= 3;

  get diagnostics v_n = row_count;
  return (select count(*) from cgt_trends where week_start = v_week);
end
$$;
revoke all on function public.refresh_trends() from public, anon, authenticated;

create or replace function public.ytd_overview()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with run as (
    select snapshot_week from cgt_market_snapshot_runs where status = 'succeeded' and coverage_status = 'complete' order by snapshot_week desc limit 1
  ),
  b as (
    select (now() at time zone 'America/New_York')::date as today,
      date_trunc('year', now() at time zone 'America/New_York')::date as y0,
      (date_trunc('year', now() at time zone 'America/New_York') - interval '1 year')::date as ly0,
      ((now() at time zone 'America/New_York') - interval '1 year')::date as lyt
  ),
  s as (
    select t.* from cgt_trial_market_snapshots t join run r using (snapshot_week)
    where t.modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic', 'Checkpoint inhibitor / IO',
      'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide')
  ),
  ev as (
    select s.modality, s.sponsor_class = 'INDUSTRY' as industry, s.sponsor_name, 'start' as kind, s.study_start_date as d,
      pfm_ta(s.therapeutic_area_group, s.oncology_type, s.rare_disease, s.therapeutic_area) as ta from s
    union all
    select s.modality, s.sponsor_class = 'INDUSTRY', s.sponsor_name, 'readout', s.primary_completion_date, null from s
  ),
  win as (
    select ev.*, case when ev.d between b.y0 and b.today then 'cur' when ev.d between b.ly0 and b.lyt then 'prior' end as period
    from ev, b
  )
  select jsonb_build_object(
    'snapshot_week', (select snapshot_week from run),
    'today', (select today from b), 'year', extract(year from (select today from b))::int,
    'monthly', coalesce((select jsonb_agg(jsonb_build_object('modality', modality, 'industry', industry, 'kind', kind, 'period', period, 'month', extract(month from d)::int, 'n', n))
      from (select modality, industry, kind, period, date_trunc('month', d)::date as d, count(*)::int as n from win where period is not null group by 1, 2, 3, 4, 5) m), '[]'::jsonb),
    'sponsors', coalesce((select jsonb_agg(x order by (x->>'cur')::int desc, x->>'sponsor_name') from (
      select jsonb_build_object('sponsor_name', sponsor_name, 'cur', count(*) filter (where period = 'cur'), 'prior', count(*) filter (where period = 'prior'),
        'top_modality', mode() within group (order by modality)) as x
      from win where kind = 'start' and industry and period is not null group by sponsor_name
      having count(*) filter (where period = 'cur') > 0
      order by count(*) filter (where period = 'cur') desc limit 40) z), '[]'::jsonb),
    'areas', coalesce((select jsonb_agg(jsonb_build_object('modality', modality, 'ta', ta, 'industry', industry, 'period', period, 'n', n))
      from (select modality, ta, industry, period, count(*)::int as n from win where kind = 'start' and period is not null and ta <> 'Outside the taxonomy' group by 1, 2, 3, 4) a), '[]'::jsonb),
    'phases', coalesce((select jsonb_agg(jsonb_build_object('modality', modality, 'phase', phase, 'industry', industry, 'period', period, 'n', n))
      from (select s.modality, case when s.phase in ('EARLY_PHASE1', 'PHASE1', 'PHASE1, PHASE2') then 'Phase 1 and 1/2' when s.phase = 'PHASE2' then 'Phase 2'
              when s.phase in ('PHASE2, PHASE3', 'PHASE3') then 'Phase 2/3 and 3' when s.phase = 'PHASE4' then 'Phase 4' else 'Not phased' end as phase,
              s.sponsor_class = 'INDUSTRY' as industry,
              case when s.study_start_date between b.y0 and b.today then 'cur' else 'prior' end as period, count(*)::int as n
            from s, b where s.study_start_date between b.y0 and b.today or s.study_start_date between b.ly0 and b.lyt
            group by 1, 2, 3, 4) p), '[]'::jsonb),
    'sponsors_starting', (select count(distinct sponsor_name) from win where kind = 'start' and industry and period = 'cur')
  );
$$;
revoke all on function public.ytd_overview() from public, anon;
grant execute on function public.ytd_overview() to authenticated;
