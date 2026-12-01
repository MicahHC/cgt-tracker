-- Require sign-in for every app table.
--
-- Before: anon (anyone holding the public key in the site bundle) could read,
-- add, edit and delete assets, companies, sources, ABM lists and user profiles.
-- After:
--   * reading needs an active profile in cgt_users (any role)
--   * writing needs an active admin or analyst
--   * cgt_users: you see your own row, admins see and manage all
--   * new self-made accounts start inactive until an admin activates them
-- Server code uses the service role and is not affected by these rules.

create or replace function public.cgt_is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cgt_users where id = auth.uid() and is_active);
$$;

create or replace function public.cgt_can_edit() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cgt_users where id = auth.uid() and is_active and role in ('admin', 'analyst'));
$$;

create or replace function public.cgt_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cgt_users where id = auth.uid() and is_active and role = 'admin');
$$;

revoke all on function public.cgt_is_member(), public.cgt_can_edit(), public.cgt_is_admin() from public, anon;
grant execute on function public.cgt_is_member(), public.cgt_can_edit(), public.cgt_is_admin() to authenticated;

-- New accounts are inactive viewers unless they are the very first user.
create or replace function public.cgt_ensure_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare existing_count integer;
begin
  select count(*) into existing_count from cgt_users;
  insert into cgt_users (id, email, name, role, is_active)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data->>'name', ''),
    case when existing_count = 0 then 'admin' else 'viewer' end,
    existing_count = 0)
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Replace every existing policy on the app tables.
do $$
declare
  t text;
  pol record;
  read_write text[] := array[
    'cgt_assets', 'cgt_companies', 'cgt_asset_sources', 'cgt_signals',
    'cgt_abm_audience_members', 'cgt_abm_client_domains', 'cgt_abm_engagement_brief', 'cgt_abm_weekly_engagement',
    'cgt_agent_assignments', 'cgt_agent_runs',
    'api_data_cache', 'companies', 'company_data_sources', 'funding_rounds', 'research_jobs', 'strategic_partnerships'];
  append_only text[] := array['cgt_change_log', 'cgt_score_history'];
  read_only text[] := array['cgt_trial_market_snapshots', 'cgt_market_snapshot_runs', 'cgt_market_snapshot_cursors', 'cgt_market_demand_observations'];
begin
  foreach t in array read_write || append_only || read_only || array['cgt_users'] loop
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', pol.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
  end loop;

  foreach t in array read_write || append_only || read_only loop
    execute format('create policy "members read" on public.%I for select to authenticated using (public.cgt_is_member())', t);
  end loop;

  foreach t in array read_write loop
    execute format('create policy "editors insert" on public.%I for insert to authenticated with check (public.cgt_can_edit())', t);
    execute format('create policy "editors update" on public.%I for update to authenticated using (public.cgt_can_edit()) with check (public.cgt_can_edit())', t);
    execute format('create policy "editors delete" on public.%I for delete to authenticated using (public.cgt_can_edit())', t);
  end loop;

  foreach t in array append_only loop
    execute format('create policy "editors insert" on public.%I for insert to authenticated with check (public.cgt_can_edit())', t);
  end loop;
end $$;

create policy "own profile or admin" on public.cgt_users for select to authenticated
  using (id = auth.uid() or public.cgt_is_admin());
create policy "admins manage users" on public.cgt_users for update to authenticated
  using (public.cgt_is_admin()) with check (public.cgt_is_admin());

-- Trial and market functions: signed-in members only.
revoke execute on function public.trial_start_trend(int), public.trial_market_summary(), public.trial_snapshot_movement(int) from anon;
grant execute on function public.trial_start_trend(int), public.trial_market_summary(), public.trial_snapshot_movement(int) to authenticated;
