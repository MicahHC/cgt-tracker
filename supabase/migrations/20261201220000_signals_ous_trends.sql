-- Daily registry signals (U.S.), news and filings, outside-U.S. registrations,
-- and trends. All U.S. pages read U.S. data only; anything without a U.S. site
-- or U.S. regulatory signal is tagged OUS and shown on its own tab.

-- 1. Region on the fit brief -------------------------------------------------
-- U.S. = at least one U.S. site, or no sites listed yet and FDA-regulated.
alter table public.cgt_fit_brief_trials add column if not exists region text not null default 'US';
alter table public.cgt_fit_brief_trials drop constraint if exists cgt_fit_brief_trials_region_check;
alter table public.cgt_fit_brief_trials add constraint cgt_fit_brief_trials_region_check check (region in ('US', 'OUS'));
alter table public.cgt_fit_brief_trials add column if not exists us_site_count int;
create index if not exists cgt_fit_brief_trials_region_idx on public.cgt_fit_brief_trials (region, first_posted);

alter table public.cgt_fit_brief_runs add column if not exists us_registrations int;
alter table public.cgt_fit_brief_runs add column if not exists us_in_scope int;
alter table public.cgt_fit_brief_runs add column if not exists ous_registrations int;
alter table public.cgt_fit_brief_runs add column if not exists ous_in_scope int;
alter table public.cgt_fit_brief_runs add column if not exists through_date date;   -- last day captured; < week_end while the week is in progress

-- 2. Registry status changes (U.S. sites) ------------------------------------
create table if not exists public.cgt_registry_watch (
  nct_id text primary key,
  overall_status text,
  primary_completion_date date,
  us_site_count int,
  last_update_posted date,
  seen_at timestamptz not null default now()
);
insert into public.cgt_registry_watch (nct_id, overall_status, primary_completion_date)
select distinct on (t.nct_id) t.nct_id, t.overall_status, t.primary_completion_date
from public.cgt_trial_market_snapshots t
where t.snapshot_week = (select snapshot_week from public.cgt_market_snapshot_runs where status = 'succeeded' and coverage_status = 'complete' order by snapshot_week desc limit 1)
on conflict (nct_id) do nothing;

create table if not exists public.cgt_registry_changes (
  id bigint generated always as identity primary key,
  detected_on date not null,
  nct_id text not null,
  change_type text not null check (change_type in ('status', 'completion_date', 'us_sites')),
  old_value text,
  new_value text,
  study_title text not null default '',
  sponsor_name text not null default '',
  sponsor_class text,
  modality text,
  phase text,
  source_url text,
  created_at timestamptz not null default now(),
  unique (nct_id, detected_on, change_type)
);
create index if not exists cgt_registry_changes_day_idx on public.cgt_registry_changes (detected_on desc);

-- 3. News and filings --------------------------------------------------------
create table if not exists public.cgt_news_signals (
  id bigint generated always as identity primary key,
  source text not null,                 -- 'PR Newswire', 'SEC EDGAR'
  source_id text not null unique,       -- link or accession + file
  url text not null,
  published_at timestamptz not null,
  title text not null,
  company text,
  company_key text,
  event_type text not null check (event_type in ('ind_clearance', 'first_patient_dosed', 'trial_initiated', 'cta_approval')),
  modality text not null,
  region text not null check (region in ('US', 'OUS', 'unknown')),
  region_basis text,
  nct_ids text[] not null default '{}',
  linked_nct text,
  link_status text not null default 'announced' check (link_status in ('announced', 'registered')),
  matched_by text,
  known_sponsor boolean not null default false,
  excerpt text,
  created_at timestamptz not null default now()
);
create index if not exists cgt_news_signals_pub_idx on public.cgt_news_signals (region, published_at desc);

-- 4. Outside-U.S. registries -------------------------------------------------
create table if not exists public.cgt_ous_registrations (
  source text not null,                 -- 'EU CTIS'
  trial_id text not null,
  registered_on date not null,          -- CTIS: decision date
  title text not null default '',
  sponsor_name text not null default '',
  sponsor_type text,
  industry boolean not null default false,
  phase text,
  product text,
  conditions text,
  countries text[] not null default '{}',
  modality text not null,
  modality_detail text,
  therapeutic_area_group text,
  rare_disease boolean not null default false,
  url text,
  pulled_at timestamptz not null default now(),
  primary key (source, trial_id)
);
create index if not exists cgt_ous_registrations_day_idx on public.cgt_ous_registrations (registered_on desc);

-- RLS: members read; the edge functions write with the service role.
do $$
declare t text;
begin
  foreach t in array array['cgt_registry_watch', 'cgt_registry_changes', 'cgt_news_signals', 'cgt_ous_registrations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "members read" on public.%I', t);
    execute format('create policy "members read" on public.%I for select to authenticated using (public.cgt_is_member())', t);
  end loop;
end $$;

-- One issue of the U.S. fit brief. Default: the latest complete week.
create or replace function public.fit_brief(p_week date default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with wk as (
    select coalesce(p_week, (select max(week_start) from cgt_fit_brief_runs
      where status = 'succeeded' and coalesce(through_date, week_end) >= week_end)) as week_start
  )
  select jsonb_build_object(
    'run', (select to_jsonb(r) || jsonb_build_object(
        'registrations_total', coalesce(r.us_registrations, r.registrations_total),
        'in_scope', coalesce(r.us_in_scope, r.in_scope),
        'complete', coalesce(r.through_date, r.week_end) >= r.week_end)
      from cgt_fit_brief_runs r, wk where r.week_start = wk.week_start),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week_start', week_start, 'complete', coalesce(through_date, week_end) >= week_end, 'through', coalesce(through_date, week_end)) order by week_start desc)
      from cgt_fit_brief_runs where status = 'succeeded'), '[]'::jsonb),
    'trials', coalesce((select jsonb_agg(to_jsonb(t) order by t.disposition, t.enrollment desc nulls last)
      from cgt_fit_brief_trials t, wk where t.week_start = wk.week_start and t.region = 'US'), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('week_start', h.week_start, 'modality', h.modality, 'n', h.n, 'leads', h.leads))
      from (select t.week_start, t.modality, count(*)::int as n, count(*) filter (where t.disposition = 'lead')::int as leads
            from cgt_fit_brief_trials t join cgt_fit_brief_runs r using (week_start)
            where t.region = 'US' and coalesce(r.through_date, r.week_end) >= r.week_end
            group by 1, 2) h), '[]'::jsonb),
    'week_extras', (select jsonb_build_object(
        'status_changes', (select count(*) from cgt_registry_changes c where c.detected_on between wk.week_start and wk.week_start + 6),
        'announced', (select count(*) from cgt_news_signals n where n.region = 'US' and n.published_at::date between wk.week_start and wk.week_start + 6),
        'ous_registrations', (select coalesce(r.ous_in_scope, 0) from cgt_fit_brief_runs r where r.week_start = wk.week_start)
          + (select count(*) from cgt_ous_registrations o where o.registered_on between wk.week_start and wk.week_start + 6))
      from wk)
  );
$$;



-- Link announcements to registry records: an NCT number quoted in the release,
-- or exactly one new registration by the same sponsor in the same modality
-- from 30 days before to 120 days after the announcement.
create or replace function public.link_news_signals()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v_n int := 0;
begin
  update cgt_news_signals set company_key = pfm_company_key(company) where company_key is null and company is not null;
  update cgt_news_signals n set known_sponsor = true
  where not n.known_sponsor and n.company_key is not null and (
    exists (select 1 from cgt_fit_brief_trials t where pfm_company_key(t.sponsor_name) = n.company_key)
    or exists (select 1 from cgt_trial_market_snapshots s where s.sponsor_class = 'INDUSTRY' and pfm_company_key(s.sponsor_name) = n.company_key));

  update cgt_news_signals n set link_status = 'registered', linked_nct = x.nct, matched_by = 'NCT number quoted in the release'
  from (select n2.id, (select u from unnest(n2.nct_ids) u where exists (select 1 from cgt_registry_watch w where w.nct_id = u)
          or exists (select 1 from cgt_fit_brief_trials t where t.nct_id = u) limit 1) as nct
        from cgt_news_signals n2 where n2.link_status = 'announced' and cardinality(n2.nct_ids) > 0) x
  where n.id = x.id and x.nct is not null;
  get diagnostics v_n = row_count;

  update cgt_news_signals n set link_status = 'registered', linked_nct = x.nct, matched_by = 'Only new registration by this sponsor in this modality'
  from (
    select n2.id, min(t.nct_id) as nct
    from cgt_news_signals n2
    join cgt_fit_brief_trials t on pfm_company_key(t.sponsor_name) = n2.company_key and t.modality = n2.modality
      and t.first_posted between (n2.published_at::date - 30) and (n2.published_at::date + 120)
    where n2.link_status = 'announced' and n2.company_key is not null
    group by n2.id having count(distinct t.nct_id) = 1
  ) x
  where n.id = x.id;
  return v_n + (select count(*) from cgt_news_signals where link_status = 'registered')::int - v_n;
end
$$;
revoke all on function public.link_news_signals() from public, anon, authenticated;

-- 5. Signals (U.S.) ----------------------------------------------------------
create or replace function public.us_signals()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with b as (select (now() at time zone 'America/New_York')::date as today)
  select jsonb_build_object(
    'today', (select today from b),
    'news', coalesce((select jsonb_agg(to_jsonb(n) order by n.published_at desc) from cgt_news_signals n, b
      where n.region = 'US' and n.published_at >= b.today - 60), '[]'::jsonb),
    'registrations', coalesce((select jsonb_agg(jsonb_build_object(
        'nct_id', t.nct_id, 'first_posted', t.first_posted, 'study_title', t.study_title, 'sponsor_name', t.sponsor_name,
        'sponsor_class', t.sponsor_class, 'phase', t.phase, 'modality', t.modality, 'disposition', t.disposition,
        'grade', t.grade, 'enrollment', t.enrollment, 'us_site_count', t.us_site_count, 'source_url', t.source_url) order by t.first_posted desc, t.disposition)
      from cgt_fit_brief_trials t, b where t.region = 'US' and t.first_posted >= b.today - 14), '[]'::jsonb),
    'changes', coalesce((select jsonb_agg(to_jsonb(c) order by c.detected_on desc, c.nct_id) from cgt_registry_changes c, b
      where c.detected_on >= b.today - 30), '[]'::jsonb),
    'last_runs', jsonb_build_object(
      'registry', (select max(through_date) from cgt_fit_brief_runs),
      'changes', (select max(detected_on) from cgt_registry_changes),
      'news', (select max(created_at) from cgt_news_signals))
  );
$$;

-- 6. Outside the U.S. ----------------------------------------------------------
create or replace function public.ous_signals()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with b as (select (now() at time zone 'America/New_York')::date as today)
  select jsonb_build_object(
    'today', (select today from b),
    'registrations', coalesce((select jsonb_agg(x order by x->>'registered_on' desc) from (
        select jsonb_build_object('source', 'ClinicalTrials.gov', 'trial_id', t.nct_id, 'registered_on', t.first_posted, 'title', t.study_title,
          'sponsor_name', t.sponsor_name, 'industry', t.sponsor_class = 'INDUSTRY', 'phase', t.phase, 'modality', t.modality,
          'countries', t.countries, 'disposition', t.disposition, 'grade', t.grade, 'url', t.source_url) as x
        from cgt_fit_brief_trials t, b where t.region = 'OUS' and t.first_posted >= b.today - 56
        union all
        select jsonb_build_object('source', o.source, 'trial_id', o.trial_id, 'registered_on', o.registered_on, 'title', o.title,
          'sponsor_name', o.sponsor_name, 'industry', o.industry, 'phase', o.phase, 'modality', o.modality,
          'countries', o.countries, 'disposition', null, 'grade', null, 'url', o.url)
        from cgt_ous_registrations o, b where o.registered_on >= b.today - 56
      ) z), '[]'::jsonb),
    'news', coalesce((select jsonb_agg(to_jsonb(n) order by n.published_at desc) from cgt_news_signals n, b
      where n.region in ('OUS', 'unknown') and n.published_at >= b.today - 60), '[]'::jsonb)
  );
$$;

-- 7. Trends ------------------------------------------------------------------
-- Precision's approved therapeutic-area taxonomy (Translational Taxonomy,
-- 1 July 2026): nine areas. Rare genetic and rare non-genetic are combined
-- because the registry does not say which.
create or replace function public.pfm_ta(p_group text, p_onc text, p_rare boolean, p_text text)
returns text
language sql
immutable
as $$
  select case
    when p_onc = 'Solid tumor' then 'Solid tumor oncology'
    when p_onc = 'Hematologic' then 'Hematologic malignancies'
    when coalesce(p_rare, false) then 'Rare disease'
    when p_group = 'Autoimmune, inflammation & respiratory' and lower(coalesce(p_text, '')) ~ '(asthma|copd|chronic obstructive|respirat|pulmonary|bronch|eosinophilic esoph)' then 'Respiratory and type 2 inflammation'
    when p_group = 'Autoimmune, inflammation & respiratory' and lower(coalesce(p_text, '')) ~ '(crohn|colitis|bowel|psoria|dermatitis|eczema|hidradenitis|urticaria|alopecia|vitiligo|skin)' then 'IBD and dermatology'
    when p_group = 'Autoimmune, inflammation & respiratory' then 'Systemic autoimmune'
    when p_group = 'Neurology & muscle' then 'Neurology and neuroinflammation'
    when p_group = 'Infectious disease' then 'Infectious disease and vaccines'
    else 'Outside the taxonomy'
  end
$$;
create table if not exists public.cgt_trends (
  week_start date not null,
  trend_key text not null,
  category text not null,
  modality text,
  statement text not null,
  direction text not null check (direction in ('up', 'down', 'flat')),
  metric_now numeric,
  metric_prior numeric,
  change_pct numeric,
  n int,
  evidence jsonb not null default '{}',
  created_at timestamptz not null default now(),
  primary key (week_start, trend_key)
);
alter table public.cgt_trends enable row level security;
drop policy if exists "members read" on public.cgt_trends;
create policy "members read" on public.cgt_trends for select to authenticated using (public.cgt_is_member());

-- Recompute this week's trends from the latest U.S. snapshot, the U.S. fit
-- brief and the news feed. Each detector has a minimum count so small numbers
-- do not read as trends.
create or replace function public.refresh_trends()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_week date := date_trunc('week', (now() at time zone 'America/New_York'))::date;
  v_cur date := date_trunc('month', (now() at time zone 'America/New_York'))::date;
  v_snap text;
  v_n int;
begin
  select snapshot_week into v_snap from cgt_market_snapshot_runs where status = 'succeeded' and coverage_status = 'complete' order by snapshot_week desc limit 1;
  delete from cgt_trends where week_start = v_week;

  -- Starts by modality: last 12 full months vs the 12 before. The newest
  -- 3 months are left out because registrations lag study starts.
  insert into cgt_trends (week_start, trend_key, category, modality, statement, direction, metric_now, metric_prior, change_pct, n, evidence)
  select v_week, 'starts:' || modality, 'Study starts', modality,
    format('%s study starts %s %s%% year over year (%s vs %s)', modality, case when now_n >= prior_n then 'up' else 'down' end,
      abs(round(100.0 * (now_n - prior_n) / prior_n)), now_n, prior_n),
    case when now_n >= prior_n then 'up' else 'down' end, now_n, prior_n, round(100.0 * (now_n - prior_n) / prior_n, 1), now_n,
    jsonb_build_object('window', format('%s to %s vs %s to %s', to_char(v_cur - interval '15 months', 'Mon YYYY'), to_char(v_cur - interval '4 months', 'Mon YYYY'),
      to_char(v_cur - interval '27 months', 'Mon YYYY'), to_char(v_cur - interval '16 months', 'Mon YYYY')), 'source', 'Registry snapshot ' || v_snap)
  from (
    select modality,
      count(*) filter (where study_start_date >= v_cur - interval '15 months' and study_start_date < v_cur - interval '3 months')::int as now_n,
      count(*) filter (where study_start_date >= v_cur - interval '27 months' and study_start_date < v_cur - interval '15 months')::int as prior_n
    from cgt_trial_market_snapshots
    where snapshot_week = v_snap and modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic',
      'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide')
    group by 1
  ) x
  where prior_n >= 20 and abs(now_n - prior_n) >= greatest(5, 0.1 * prior_n);

  -- Precision therapeutic areas: industry starts, last 12 months vs prior 12.
  insert into cgt_trends (week_start, trend_key, category, modality, statement, direction, metric_now, metric_prior, change_pct, n, evidence)
  select v_week, 'ta:' || ta, 'Therapeutic area', null,
    format('%s: industry study starts %s %s%% year over year (%s vs %s)', ta, case when now_n >= prior_n then 'up' else 'down' end,
      abs(round(100.0 * (now_n - prior_n) / prior_n)), now_n, prior_n),
    case when now_n >= prior_n then 'up' else 'down' end, now_n, prior_n, round(100.0 * (now_n - prior_n) / prior_n, 1), now_n,
    jsonb_build_object('area', ta, 'top_modality', top_modality, 'source', 'Registry snapshot ' || v_snap)
  from (
    select pfm_ta(therapeutic_area_group, oncology_type, rare_disease, therapeutic_area) as ta,
      count(*) filter (where study_start_date >= v_cur - interval '15 months' and study_start_date < v_cur - interval '3 months')::int as now_n,
      count(*) filter (where study_start_date >= v_cur - interval '27 months' and study_start_date < v_cur - interval '15 months')::int as prior_n,
      mode() within group (order by modality) filter (where study_start_date >= v_cur - interval '15 months') as top_modality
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
    format('%s: %s starts in %s, up from %s the year before', modality, now_n, area, prior_n),
    'up', now_n, prior_n, round(100.0 * (now_n - prior_n) / greatest(prior_n, 1), 1), now_n,
    jsonb_build_object('area', area, 'source', 'Registry snapshot ' || v_snap)
  from (
    select modality, therapeutic_area as area,
      count(*) filter (where study_start_date >= v_cur - interval '15 months' and study_start_date < v_cur - interval '3 months')::int as now_n,
      count(*) filter (where study_start_date >= v_cur - interval '27 months' and study_start_date < v_cur - interval '15 months')::int as prior_n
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
    format('%s started %s studies in the last 6 months, up from %s in the 6 before; mostly %s', sponsor_name, now_n, prior_n, top_modality),
    'up', now_n, prior_n, round(100.0 * (now_n - prior_n) / greatest(prior_n, 1), 1), now_n,
    jsonb_build_object('source', 'Registry snapshot ' || v_snap)
  from (
    select sponsor_name,
      count(*) filter (where study_start_date >= v_cur - interval '9 months' and study_start_date < v_cur - interval '3 months')::int as now_n,
      count(*) filter (where study_start_date >= v_cur - interval '15 months' and study_start_date < v_cur - interval '9 months')::int as prior_n,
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

-- The running list: this week's trends with when each was first seen in an
-- unbroken run of weeks, plus trends that dropped off since last week.
create or replace function public.trends()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with cur as (select max(week_start) as w from cgt_trends),
  prev as (select max(week_start) as w from cgt_trends, cur where week_start < cur.w),
  runs as (
    select t.trend_key, t.week_start,
      t.week_start - (row_number() over (partition by t.trend_key order by t.week_start) * 7)::int as grp
    from cgt_trends t
  ),
  first_seen as (
    select r.trend_key, min(r.week_start) as first_seen, count(*)::int as weeks
    from runs r join (select trend_key, grp from runs, cur where week_start = cur.w) c using (trend_key, grp)
    group by 1
  )
  select jsonb_build_object(
    'week_start', (select w from cur),
    'trends', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('first_seen', f.first_seen, 'weeks', f.weeks)
        order by t.category, abs(coalesce(t.change_pct, 0)) desc)
      from cgt_trends t join first_seen f using (trend_key), cur where t.week_start = cur.w), '[]'::jsonb),
    'faded', coalesce((select jsonb_agg(to_jsonb(t)) from cgt_trends t, prev, cur
      where t.week_start = prev.w and not exists (select 1 from cgt_trends x where x.week_start = cur.w and x.trend_key = t.trend_key)), '[]'::jsonb)
  );
$$;

-- Monthly study starts by modality for the projection model (U.S. snapshot).
create or replace function public.monthly_starts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with run as (select snapshot_week from cgt_market_snapshot_runs where status = 'succeeded' and coverage_status = 'complete' order by snapshot_week desc limit 1),
  b as (select date_trunc('month', (now() at time zone 'America/New_York'))::date as cur)
  select jsonb_build_object(
    'snapshot_week', (select snapshot_week from run),
    'cur_month', (select to_char(cur, 'YYYY-MM') from b),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('modality', modality, 'month', month, 'n', n)) from (
      select t.modality, to_char(date_trunc('month', t.study_start_date), 'YYYY-MM') as month, count(*)::int as n
      from cgt_trial_market_snapshots t join run r using (snapshot_week), b
      where t.study_start_date >= b.cur - interval '72 months' and t.study_start_date < b.cur
        and t.modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic', 'Checkpoint inhibitor / IO',
          'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy', 'Radiopharmaceutical', 'Peptide & oligonucleotide')
      group by 1, 2) z), '[]'::jsonb)
  );
$$;

revoke all on function public.us_signals() from public, anon;
revoke all on function public.ous_signals() from public, anon;
revoke all on function public.trends() from public, anon;
revoke all on function public.monthly_starts() from public, anon;
grant execute on function public.us_signals() to authenticated;
grant execute on function public.ous_signals() to authenticated;
grant execute on function public.trends() to authenticated;
grant execute on function public.monthly_starts() to authenticated;

-- 8. Schedules ---------------------------------------------------------------
create or replace function public.tick_edge(p_fn text, p_body jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_anon_key text;
begin
  select value into v_anon_key from app_config where key = 'supabase_anon_key';
  if v_anon_key is null then raise notice 'supabase_anon_key not configured'; return; end if;
  perform net.http_post(
    url := 'https://xftbvoxvrosqitzwimbk.functions.supabase.co/' || p_fn,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_anon_key, 'apikey', v_anon_key),
    body := p_body,
    timeout_milliseconds := 150000
  );
end
$$;
revoke all on function public.tick_edge(text, jsonb) from public, anon, authenticated;

do $$
declare v_id bigint;
begin
  for v_id in select jobid from cron.job where jobname in ('cgt-registry-daily', 'cgt-registry-changes-daily', 'cgt-news-signals', 'cgt-news-link-daily', 'cgt-ous-registry-daily', 'cgt-trends-weekly') loop
    perform cron.unschedule(v_id);
  end loop;
end $$;
-- 6:00 Eastern: the week so far of new registrations (U.S. and outside), then status changes.
select cron.schedule('cgt-registry-daily', '0 11 * * *', $$ select public.tick_edge('capture-fit-brief', '{"mode":"daily"}'::jsonb); $$);
select cron.schedule('cgt-registry-changes-daily', '20 11 * * *', $$ select public.tick_edge('capture-fit-brief', '{"mode":"changes"}'::jsonb); $$);
-- Every 3 hours: press releases and 8-K filings.
select cron.schedule('cgt-news-signals', '10 */3 * * *', $$ select public.tick_edge('capture-news-signals', '{}'::jsonb); $$);
-- 6:50 Eastern: relink announcements against the morning's new registrations.
select cron.schedule('cgt-news-link-daily', '50 11 * * *', $$ select public.link_news_signals(); $$);
-- 6:40 Eastern: EU CTIS decisions.
select cron.schedule('cgt-ous-registry-daily', '40 11 * * *', $$ select public.tick_edge('capture-ous-registry', '{}'::jsonb); $$);
-- Monday 9:30 Eastern, after the weekly fit brief.
select cron.schedule('cgt-trends-weekly', '30 14 * * 1', $$ select public.refresh_trends(); $$);

-- An item from a quarterly results release mentions the event among other
-- updates; a dedicated announcement is about the event itself.
alter table public.cgt_news_signals add column if not exists kind text not null default 'announcement';
