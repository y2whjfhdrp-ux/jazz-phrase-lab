-- Jazz Phrase Lab POC-09: access control for the verification tables.
-- Run this once in the Supabase dashboard (SQL Editor). It is also loaded by
-- test/run-rls.mjs against a local PostgreSQL that imitates Supabase.
-- Rule: only a signed-in user who owns the row AND is on the allow list can
-- read or write it. Nobody can add themselves to the allow list from the app.

-- 1. Private schema: not exposed through the Data API.
create schema if not exists poc09_private;
revoke all on schema poc09_private from public, anon, authenticated;
grant usage on schema poc09_private to authenticated;

-- 2. Allow list.
create table if not exists public.poc09_allowed_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);
alter table public.poc09_allowed_users enable row level security;
revoke all on table public.poc09_allowed_users from public, anon, authenticated;
grant select on table public.poc09_allowed_users to authenticated;

drop policy if exists "read own allow entry" on public.poc09_allowed_users;
create policy "read own allow entry" on public.poc09_allowed_users
  for select to authenticated
  using (user_id = (select auth.uid()));

-- 3. Allow-list check. SECURITY DEFINER so it can read the list regardless of
-- the caller's own policies; it only ever answers for the caller.
create or replace function poc09_private.is_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.poc09_allowed_users a
    where a.user_id = (select auth.uid())
  );
$$;
revoke all on function poc09_private.is_allowed() from public, anon;
grant execute on function poc09_private.is_allowed() to authenticated;

-- 4. Verification data.
create table if not exists public.poc09_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  updated_at timestamptz not null default now()
);
alter table public.poc09_items enable row level security;
revoke all on table public.poc09_items from public, anon, authenticated;
grant select, insert, update, delete on table public.poc09_items to authenticated;

drop policy if exists "owner select" on public.poc09_items;
drop policy if exists "owner insert" on public.poc09_items;
drop policy if exists "owner update" on public.poc09_items;
drop policy if exists "owner delete" on public.poc09_items;

create policy "owner select" on public.poc09_items
  for select to authenticated
  using (owner_id = (select auth.uid()) and (select poc09_private.is_allowed()));

create policy "owner insert" on public.poc09_items
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select poc09_private.is_allowed()));

create policy "owner update" on public.poc09_items
  for update to authenticated
  using (owner_id = (select auth.uid()) and (select poc09_private.is_allowed()))
  with check (owner_id = (select auth.uid()) and (select poc09_private.is_allowed()));

create policy "owner delete" on public.poc09_items
  for delete to authenticated
  using (owner_id = (select auth.uid()) and (select poc09_private.is_allowed()));
