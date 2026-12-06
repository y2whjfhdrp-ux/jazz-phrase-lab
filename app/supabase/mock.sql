-- Supabaseのうち schema.sql が頼る部分だけのまね（手元のPostgreSQL 16で使う。本物には実行しない）。
-- POC-09の test/supabase-mock.sql と同じ。
-- 本物のSupabaseでは、APIが "anon"（未ログイン）か "authenticated"（ログイン中）の役になり、
-- auth.uid() はトークンの "sub" を request.jwt.claims から読む。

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
