-- Companies and upcoming catalysts, rebuilt around ClinicalTrials.gov.
-- Both read the latest complete registry snapshot, nine PFM modalities only,
-- the same scope as pfm_overview(). Read-only.

-- A sponsor or company name reduced to a matching key: lower case, punctuation
-- removed, legal and generic suffixes dropped. "Novartis Pharmaceuticals" and
-- "Novartis AG" both become "novartis".
create or replace function public.pfm_company_key(p_name text)
returns text
language sql
immutable
as $$
  select nullif(trim(regexp_replace(
    regexp_replace(
      regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9 ]', ' ', 'g'),
      '\m(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|plc|ag|sa|sas|spa|gmbh|bv|nv|ab|as|aps|kk|pty|pte|holdings|group|pharmaceuticals?|pharma|therapeutics|biosciences|biotherapeutics|biotech|biotechnology|bio|research and development|r d|usa|us|the)\M', ' ', 'g'),
    '\s+', ' ', 'g')), '')
$$;

create or replace function public.pfm_companies()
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
  b as (select (now() at time zone 'America/New_York')::date as today),
  s as (
    select t.*, pfm_company_key(t.sponsor_name) as k,
      t.overall_status in ('RECRUITING', 'NOT_YET_RECRUITING', 'ENROLLING_BY_INVITATION', 'ACTIVE_NOT_RECRUITING') as active
    from cgt_trial_market_snapshots t join run r on r.snapshot_week = t.snapshot_week
    where t.sponsor_class = 'INDUSTRY'
      and t.modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic',
        'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy',
        'Radiopharmaceutical', 'Peptide & oligonucleotide')
  ),
  sp as (
    select s.k,
      mode() within group (order by s.sponsor_name) as sponsor_display,
      array_agg(distinct s.sponsor_name) as sponsor_names,
      count(*)::int as studies,
      count(*) filter (where s.active)::int as active,
      count(*) filter (where s.overall_status = 'RECRUITING')::int as recruiting,
      count(*) filter (where s.overall_status = 'NOT_YET_RECRUITING')::int as not_yet,
      count(*) filter (where s.active and s.phase in ('EARLY_PHASE1', 'PHASE1', 'PHASE1, PHASE2'))::int as p1,
      count(*) filter (where s.active and s.phase in ('PHASE2', 'PHASE2, PHASE3'))::int as p2,
      count(*) filter (where s.active and s.phase = 'PHASE3')::int as p3,
      count(*) filter (where s.study_start_date >= (b.today - interval '12 months')::date and s.study_start_date <= b.today)::int as starts12,
      count(*) filter (where s.active and s.primary_completion_date >= b.today and s.primary_completion_date < (b.today + interval '12 months')::date)::int as due12,
      min(s.primary_completion_date) filter (where s.active and s.primary_completion_date >= b.today) as next_completion,
      count(*) filter (where s.active and s.rare_disease)::int as rare,
      mode() within group (order by s.modality) filter (where s.active) as top_modality,
      coalesce(array_agg(distinct s.modality) filter (where s.active), '{}') as modalities
    from s, b
    where s.k is not null
    group by s.k
  ),
  tc as (
    select pfm_company_key(c.company_name) as k, min(c.id::text)::uuid as company_id, min(c.company_name) as company_name,
      (select count(*) from cgt_assets a where a.company_id = any(array_agg(c.id)))::int as tracked_assets
    from cgt_companies c
    where coalesce(c.status, '') <> 'excluded' and pfm_company_key(c.company_name) is not null
    group by 1
  ),
  rows as (
    select coalesce(sp.k, tc.k) as k,
      coalesce(tc.company_name, sp.sponsor_display) as name,
      tc.company_id, coalesce(tc.tracked_assets, 0) as tracked_assets,
      coalesce(sp.sponsor_names, '{}') as sponsor_names,
      coalesce(sp.studies, 0) as studies, coalesce(sp.active, 0) as active, coalesce(sp.recruiting, 0) as recruiting,
      coalesce(sp.not_yet, 0) as not_yet, coalesce(sp.p1, 0) as p1, coalesce(sp.p2, 0) as p2, coalesce(sp.p3, 0) as p3,
      coalesce(sp.starts12, 0) as starts12, coalesce(sp.due12, 0) as due12, sp.next_completion,
      coalesce(sp.rare, 0) as rare, sp.top_modality, coalesce(sp.modalities, '{}') as modalities
    from sp full outer join tc on tc.k = sp.k
  )
  select jsonb_build_object(
    'snapshot_week', (select snapshot_week from run),
    'today', (select today from b),
    'companies', coalesce((select jsonb_agg(to_jsonb(r) order by r.active desc, r.studies desc, r.name) from rows r), '[]'::jsonb)
  );
$$;

-- Trial events in the next 12 months: primary completions of active studies
-- (the readout that precedes the next study) and planned starts of studies
-- not yet recruiting. Dates are as registered and often sponsor estimates.
create or replace function public.trial_catalysts()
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
  b as (select (now() at time zone 'America/New_York')::date as today),
  s as (
    select t.* from cgt_trial_market_snapshots t join run r on r.snapshot_week = t.snapshot_week
    where t.modality in ('Cell therapy', 'AAV & viral vector gene therapy', 'mAb & large-molecule biologic',
        'Checkpoint inhibitor / IO', 'Antibody-drug conjugate', 'Biosimilar', 'Small molecule targeted therapy',
        'Radiopharmaceutical', 'Peptide & oligonucleotide')
  ),
  ev as (
    select 'completion' as kind, s.primary_completion_date as event_date, s.* from s, b
    where s.overall_status in ('RECRUITING', 'NOT_YET_RECRUITING', 'ENROLLING_BY_INVITATION', 'ACTIVE_NOT_RECRUITING')
      and s.primary_completion_date >= b.today and s.primary_completion_date < (b.today + interval '12 months')::date
    union all
    select 'start' as kind, s.study_start_date as event_date, s.* from s, b
    where s.overall_status = 'NOT_YET_RECRUITING'
      and s.study_start_date >= b.today and s.study_start_date < (b.today + interval '12 months')::date
  )
  select jsonb_build_object(
    'snapshot_week', (select snapshot_week from run),
    'today', (select today from b),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', e.kind, 'date', e.event_date, 'nct_id', e.nct_id, 'study_title', e.study_title,
        'sponsor_name', e.sponsor_name, 'sponsor_class', e.sponsor_class, 'modality', e.modality,
        'phase', e.phase, 'status', e.overall_status, 'area', e.therapeutic_area_group,
        'rare', e.rare_disease, 'source_url', e.source_url) order by e.event_date, e.nct_id) from ev e), '[]'::jsonb)
  );
$$;

revoke all on function public.pfm_companies() from public, anon;
revoke all on function public.trial_catalysts() from public, anon;
grant execute on function public.pfm_companies() to authenticated;
grant execute on function public.trial_catalysts() to authenticated;
