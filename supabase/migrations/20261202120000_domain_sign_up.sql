-- Self sign-up for approved email domains, by Google or by email and password.
-- New accounts from an allowed domain become active viewers. Any other domain
-- is refused when the account is created. Existing accounts are unchanged.

create table if not exists public.cgt_allowed_domains (
  domain text primary key check (domain = lower(domain)),
  label text not null default '',
  default_role text not null default 'viewer' check (default_role in ('viewer', 'analyst')),
  created_at timestamptz not null default now()
);
alter table public.cgt_allowed_domains enable row level security;
drop policy if exists "admins manage" on public.cgt_allowed_domains;
create policy "admins manage" on public.cgt_allowed_domains for all to authenticated using (public.cgt_is_admin()) with check (public.cgt_is_admin());

insert into public.cgt_allowed_domains (domain, label) values
  ('precisionmedicinegrp.com', 'Precision for Medicine'),
  ('supremeopti.com', 'Supreme Optimization')
on conflict (domain) do nothing;

-- Before a new auth user is saved: refuse addresses outside the allowed domains.
create or replace function public.cgt_check_sign_up_domain()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from cgt_allowed_domains d where d.domain = lower(split_part(coalesce(new.email, ''), '@', 2))) then
    raise exception 'Sign-up is limited to approved organization email addresses' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists cgt_before_auth_user_created on auth.users;
create trigger cgt_before_auth_user_created before insert on auth.users
  for each row execute function public.cgt_check_sign_up_domain();

-- After a new auth user is saved: create the profile, active, with the
-- domain's default role.
create or replace function public.cgt_ensure_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_role text;
begin
  select default_role into v_role from cgt_allowed_domains where domain = lower(split_part(coalesce(new.email, ''), '@', 2));
  insert into cgt_users (id, email, name, role, is_active)
  values (new.id, coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'full_name', ''),
    coalesce(v_role, 'viewer'), v_role is not null)
  on conflict (id) do nothing;
  return new;
end
$$;
