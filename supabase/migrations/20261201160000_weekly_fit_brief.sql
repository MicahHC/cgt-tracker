-- Weekly fit brief: every interventional study first posted on
-- ClinicalTrials.gov in a Monday-to-Sunday week, classified into the nine PFM
-- modality records and screened against the fit and caution signals in
-- "Precision for Medicine: Target Therapeutic Areas and Modalities".
-- The capture-fit-brief edge function writes these tables; the Weekly brief
-- page reads them through fit_brief().

create table if not exists public.cgt_fit_brief_runs (
  week_start date primary key,
  week_end date not null,
  pulled_at timestamptz not null default now(),
  registrations_total int not null default 0,   -- every interventional study first posted in the week
  in_scope int not null default 0,              -- classified into one of the nine modalities
  status text not null default 'succeeded',
  error text
);

create table if not exists public.cgt_fit_brief_trials (
  week_start date not null references public.cgt_fit_brief_runs(week_start) on delete cascade,
  nct_id text not null,
  first_posted date,
  study_title text not null default '',
  sponsor_name text not null default '',
  sponsor_class text,
  phase text,
  enrollment int,
  countries text[] not null default '{}',
  site_count int not null default 0,
  conditions text[] not null default '{}',
  interventions text[] not null default '{}',
  modality text not null,
  modality_detail text,
  therapeutic_area_group text,
  oncology_type text,
  rare_disease boolean not null default false,
  disposition text not null check (disposition in ('lead', 'caution', 'aside')),
  reason text,          -- caution text, or the set-aside reason key
  grade text,           -- leads only
  rule text,            -- the fit signal from the PFM document that matched
  checks text[] not null default '{}',
  classification_basis text,
  source_url text,
  primary key (week_start, nct_id)
);
create index if not exists cgt_fit_brief_trials_week_idx on public.cgt_fit_brief_trials (week_start, disposition);

alter table public.cgt_fit_brief_runs enable row level security;
alter table public.cgt_fit_brief_trials enable row level security;
drop policy if exists "members read" on public.cgt_fit_brief_runs;
drop policy if exists "members read" on public.cgt_fit_brief_trials;
create policy "members read" on public.cgt_fit_brief_runs for select to authenticated using (public.cgt_is_member());
create policy "members read" on public.cgt_fit_brief_trials for select to authenticated using (public.cgt_is_member());

-- One issue: the requested week (default the latest), its trials, the list of
-- stored weeks, and in-scope counts by modality for every stored week so the
-- page can compare against a trailing average.
create or replace function public.fit_brief(p_week date default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with wk as (
    select coalesce(p_week, (select max(week_start) from cgt_fit_brief_runs where status = 'succeeded')) as week_start
  )
  select jsonb_build_object(
    'run', (select to_jsonb(r) from cgt_fit_brief_runs r, wk where r.week_start = wk.week_start),
    'weeks', coalesce((select jsonb_agg(week_start order by week_start desc) from cgt_fit_brief_runs where status = 'succeeded'), '[]'::jsonb),
    'trials', coalesce((select jsonb_agg(to_jsonb(t) order by t.disposition, t.enrollment desc nulls last) from cgt_fit_brief_trials t, wk where t.week_start = wk.week_start), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('week_start', h.week_start, 'modality', h.modality, 'n', h.n, 'leads', h.leads))
      from (select week_start, modality, count(*)::int as n, count(*) filter (where disposition = 'lead')::int as leads
            from cgt_fit_brief_trials group by 1, 2) h
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.fit_brief(date) from public, anon;
grant execute on function public.fit_brief(date) to authenticated;

-- Every Monday at 13:00 UTC (8:00 Eastern), capture the week that just ended.
create or replace function public.tick_fit_brief()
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
    url := 'https://xftbvoxvrosqitzwimbk.functions.supabase.co/capture-fit-brief',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_anon_key, 'apikey', v_anon_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end
$$;
revoke all on function public.tick_fit_brief() from public, anon, authenticated;

do $$
declare v_id bigint;
begin
  for v_id in select jobid from cron.job where jobname = 'cgt-fit-brief-weekly' loop
    perform cron.unschedule(v_id);
  end loop;
end
$$;
select cron.schedule('cgt-fit-brief-weekly', '0 13 * * 1', $$ select public.tick_fit_brief(); $$);
