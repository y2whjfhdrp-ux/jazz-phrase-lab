-- Minimal imitation of the parts of Supabase that schema.sql relies on.
-- Used only by test/run-rls.mjs against a local PostgreSQL 16.
-- Real Supabase: the API connects as "authenticator" and switches to the role
-- "anon" (no login) or "authenticated" (signed in), and auth.uid() reads the
-- "sub" claim of the user's token from request.jwt.claims.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
end $$;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated;

create table if not exists auth.users (
  id uuid primary key,
  email text
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(
    coalesce(
      current_setting('request.jwt.claim.sub', true),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    ),
    ''
  )::uuid
$$;
grant execute on function auth.uid() to anon, authenticated;

-- Supabase grants usage on public to both roles and, by default, privileges on
-- new tables. schema.sql must revoke what it does not want, so imitate that.
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
