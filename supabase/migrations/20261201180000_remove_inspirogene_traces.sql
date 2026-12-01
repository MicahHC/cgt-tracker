-- Remove InspiroGene traces before PFM users get access.
-- 1. Back up every row this touches into cleanup_backup (not exposed to the API).
-- 2. Strip "Won InspiroGene Services: …." from asset and change-log text. Most
--    values are "No", but eight assets name won services (Hub, 3PL, SP, SD).
-- 3. Strip the two CRM-reconciliation sentences that name InspiroGene.
-- 4. Make the InspiroGene ABM tables admin-only. No ABM rows are deleted.
-- 5. Merge the duplicate anito-cel record (Kite) into the Arcellx record.
--    Gilead acquired Arcellx; the Arcellx record has the reviewed launch window
--    and three sources. Kite's source, change log, score history and signals move
--    to it, then the Kite record is deleted.

create schema if not exists cleanup_backup;
revoke all on schema cleanup_backup from public, anon, authenticated;

create table cleanup_backup.assets_20261201 as
  select * from public.cgt_assets a
  where to_jsonb(a)::text ilike '%inspiro%' or a.id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b';
create table cleanup_backup.change_log_20261201 as
  select * from public.cgt_change_log c
  where to_jsonb(c)::text ilike '%inspiro%' or c.asset_id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b';
create table cleanup_backup.asset_sources_20261201 as
  select * from public.cgt_asset_sources where asset_id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b';
create table cleanup_backup.score_history_20261201 as
  select * from public.cgt_score_history where asset_id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b';
create table cleanup_backup.signals_20261201 as
  select * from public.cgt_signals where asset_id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b';

-- 2. The won-services flag
update public.cgt_assets set
  commercial_readiness_signals = regexp_replace(commercial_readiness_signals, '\s*Won InspiroGene Services: [^.\n]*\.?', '', 'g'),
  latest_material_update = regexp_replace(latest_material_update, '\s*Won InspiroGene Services: [^.\n]*\.?', '', 'g')
where commercial_readiness_signals ilike '%Won InspiroGene Services%' or latest_material_update ilike '%Won InspiroGene Services%';

update public.cgt_change_log set
  previous_value = regexp_replace(previous_value, '\s*Won InspiroGene Services: [^.\n]*\.?', '', 'g'),
  new_value = regexp_replace(new_value, '\s*Won InspiroGene Services: [^.\n]*\.?', '', 'g')
where previous_value ilike '%Won InspiroGene Services%' or new_value ilike '%Won InspiroGene Services%';

-- 3. CRM-reconciliation notes
update public.cgt_change_log set why_it_matters = regexp_replace(regexp_replace(why_it_matters,
    '\s*Separately reconcile the announced InspiroGene distribution relationship with CRM rather than assuming closed-won\.', '', 'g'),
    '\s*Sponsor announced an InspiroGene agreement: reconcile against CRM before targeting; do not infer closed-won status from press coverage alone\.', '', 'g')
where why_it_matters ilike '%inspiro%';

-- 4. ABM tables: admins only
drop policy if exists "members read" on public.cgt_abm_audience_members;
drop policy if exists "editors insert" on public.cgt_abm_audience_members;
drop policy if exists "editors update" on public.cgt_abm_audience_members;
drop policy if exists "editors delete" on public.cgt_abm_audience_members;
create policy "admins all" on public.cgt_abm_audience_members for all to authenticated using (public.cgt_is_admin()) with check (public.cgt_is_admin());

drop policy if exists "members read" on public.cgt_abm_client_domains;
drop policy if exists "editors insert" on public.cgt_abm_client_domains;
drop policy if exists "editors update" on public.cgt_abm_client_domains;
drop policy if exists "editors delete" on public.cgt_abm_client_domains;
create policy "admins all" on public.cgt_abm_client_domains for all to authenticated using (public.cgt_is_admin()) with check (public.cgt_is_admin());

drop policy if exists "members read" on public.cgt_abm_engagement_brief;
drop policy if exists "editors insert" on public.cgt_abm_engagement_brief;
drop policy if exists "editors update" on public.cgt_abm_engagement_brief;
drop policy if exists "editors delete" on public.cgt_abm_engagement_brief;
create policy "admins all" on public.cgt_abm_engagement_brief for all to authenticated using (public.cgt_is_admin()) with check (public.cgt_is_admin());

drop policy if exists "members read" on public.cgt_abm_weekly_engagement;
drop policy if exists "editors insert" on public.cgt_abm_weekly_engagement;
drop policy if exists "editors update" on public.cgt_abm_weekly_engagement;
drop policy if exists "editors delete" on public.cgt_abm_weekly_engagement;
create policy "admins all" on public.cgt_abm_weekly_engagement for all to authenticated using (public.cgt_is_admin()) with check (public.cgt_is_admin());

-- 5. anito-cel merge (survivor 0fabaacc… Arcellx, duplicate e9202d4d… Kite)
update public.cgt_asset_sources s set asset_id = '0fabaacc-84a7-422f-a8f5-46d6d84d2411'
where s.asset_id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b'
  and not exists (select 1 from public.cgt_asset_sources t where t.asset_id = '0fabaacc-84a7-422f-a8f5-46d6d84d2411' and t.source_url = s.source_url);
update public.cgt_change_log set asset_id = '0fabaacc-84a7-422f-a8f5-46d6d84d2411' where asset_id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b';
update public.cgt_score_history set asset_id = '0fabaacc-84a7-422f-a8f5-46d6d84d2411' where asset_id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b';
update public.cgt_signals set asset_id = '0fabaacc-84a7-422f-a8f5-46d6d84d2411' where asset_id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b';
insert into public.cgt_change_log (asset_id, run_date, change_type, field_changed, previous_value, new_value, why_it_matters, confidence_level)
values ('0fabaacc-84a7-422f-a8f5-46d6d84d2411', current_date, 'duplicate_merge', 'asset_record',
  'Duplicate record: anitocabtagene autoleucel (Kite Pharma Inc), score 95, Watchlist',
  'Merged into Anito-cel (BCMA CAR-T), Arcellx Inc',
  'The same therapy was tracked twice after Gilead acquired Arcellx. History and sources from the Kite record now sit on this record. Commercial infrastructure was rated 5 on the Kite record and 3 here; confirm on review.',
  'High');
delete from public.cgt_assets where id = 'e9202d4d-62f2-4714-b82f-8db14b5c4d8b';
