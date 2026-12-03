-- Jazz Phrase Lab POC-10: save and sync between devices.
-- Run this once in the Supabase dashboard (SQL Editor), AFTER poc-09/sql/schema.sql
-- (it reuses the POC-09 allow list and poc09_private.is_allowed()).
-- It is also loaded by test/run-sql.mjs, test/run-sync.mjs and test/run-page.mjs
-- against a local PostgreSQL that imitates Supabase.
--
-- Rules
--  * The app never writes the tables directly. All writes go through the functions
--    below (security definer), which check "signed in AND on the allow list" and
--    only ever touch the caller's own rows.
--  * Reading goes through RLS: owner = caller AND on the allow list (same as POC-09).
--  * Every phrase has a version (1, 2, 3 ...). A save says which version it was
--    based on. If that is not the current version, the save is NOT applied; it is
--    kept as a conflict copy instead, so both versions survive.
--  * Every save carries an op id made by the device. A repeated op id returns the
--    first answer again, so a resend never creates a duplicate or a self-conflict.
--  * Every change gets a number from one sequence (change_seq). Devices fetch
--    "changes after the number I saw last". Saves of one user are serialized with
--    an advisory lock, so numbers commit in order and none is skipped.

-- 0. Private schema (not exposed through the Data API).
create schema if not exists poc10_private;
revoke all on schema poc10_private from public, anon, authenticated;

create sequence if not exists poc10_private.change_seq;

-- 1. Phrases (the current version of each phrase).
create table if not exists public.poc10_phrases (
  id uuid primary key,                     -- made by the device
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 200),
  body jsonb not null,                     -- score + memo
  deleted boolean not null default false,  -- deletion is recorded, the body is kept
  version integer not null check (version >= 1),
  change_seq bigint not null,
  updated_at timestamptz not null default now(),
  updated_by text check (char_length(updated_by) <= 40)
);
create index if not exists poc10_phrases_owner_seq on public.poc10_phrases (owner_id, change_seq);

-- 2. Conflict copies (a save that was based on an old version).
create table if not exists public.poc10_conflicts (
  id uuid primary key,                     -- = the op id of the save
  phrase_id uuid not null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  base_version integer not null,           -- the version the device had
  server_version integer not null,         -- the version the cloud had (0 = none)
  title text not null default '',
  body jsonb not null,
  deleted boolean not null default false,
  device text,
  created_at timestamptz not null default now(),
  resolved boolean not null default false,
  resolved_at timestamptz,
  resolution text,                         -- 'current' | 'conflict'
  change_seq bigint not null
);
create index if not exists poc10_conflicts_owner_seq on public.poc10_conflicts (owner_id, change_seq);

-- 3. Answers already given (for resends). Never readable from the app.
create table if not exists poc10_private.ops (
  op_id uuid primary key,
  owner_id uuid not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);

-- 4. Privileges and RLS.
alter table public.poc10_phrases enable row level security;
alter table public.poc10_conflicts enable row level security;
revoke all on table public.poc10_phrases, public.poc10_conflicts from public, anon, authenticated;
grant select on table public.poc10_phrases, public.poc10_conflicts to authenticated;
revoke all on table poc10_private.ops from public, anon, authenticated;
revoke all on sequence poc10_private.change_seq from public, anon, authenticated;

drop policy if exists "owner select" on public.poc10_phrases;
create policy "owner select" on public.poc10_phrases
  for select to authenticated
  using (owner_id = (select auth.uid()) and (select poc09_private.is_allowed()));

drop policy if exists "owner select" on public.poc10_conflicts;
create policy "owner select" on public.poc10_conflicts
  for select to authenticated
  using (owner_id = (select auth.uid()) and (select poc09_private.is_allowed()));

-- 5. Shared checks.
create or replace function poc10_private.require_user()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not poc09_private.is_allowed() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return uid;
end;
$$;
revoke all on function poc10_private.require_user() from public, anon, authenticated;

-- 6. Save one phrase.
create or replace function public.poc10_push(
  p_op_id uuid,
  p_id uuid,
  p_base_version integer,
  p_title text,
  p_body jsonb,
  p_deleted boolean default false,
  p_device text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := poc10_private.require_user();
  cur public.poc10_phrases;
  has_cur boolean;
  prev jsonb;
  seq bigint;
  res jsonb;
begin
  if p_op_id is null or p_id is null or p_base_version is null or p_base_version < 0 or p_body is null then
    raise exception 'bad request' using errcode = '22023';
  end if;
  if pg_column_size(p_body) > 262144 then
    raise exception 'phrase too large' using errcode = '22023';
  end if;

  -- One save at a time per user: change numbers commit in order.
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 10));

  -- A resend: give the first answer again.
  select o.result, o.owner_id = uid into prev, has_cur from poc10_private.ops o where o.op_id = p_op_id;
  if prev is not null then
    if not has_cur then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    return prev || jsonb_build_object('replay', true);
  end if;

  select * into cur from public.poc10_phrases p where p.id = p_id for update;
  has_cur := found;
  if has_cur and cur.owner_id <> uid then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  seq := nextval('poc10_private.change_seq');

  if not has_cur and p_base_version = 0 then
    insert into public.poc10_phrases (id, owner_id, title, body, deleted, version, change_seq, updated_by)
    values (p_id, uid, coalesce(p_title, ''), p_body, coalesce(p_deleted, false), 1, seq, left(p_device, 40));
    res := jsonb_build_object('status', 'applied', 'version', 1, 'seq', seq);
  elsif has_cur and cur.version = p_base_version then
    update public.poc10_phrases p
       set title = coalesce(p_title, ''), body = p_body, deleted = coalesce(p_deleted, false),
           version = cur.version + 1, change_seq = seq, updated_at = now(), updated_by = left(p_device, 40)
     where p.id = p_id;
    res := jsonb_build_object('status', 'applied', 'version', cur.version + 1, 'seq', seq);
  else
    insert into public.poc10_conflicts
      (id, phrase_id, owner_id, base_version, server_version, title, body, deleted, device, change_seq)
    values
      (p_op_id, p_id, uid, p_base_version, case when has_cur then cur.version else 0 end,
       coalesce(p_title, ''), p_body, coalesce(p_deleted, false), left(p_device, 40), seq);
    res := jsonb_build_object('status', 'conflict', 'conflict_id', p_op_id,
                              'version', case when has_cur then cur.version else 0 end, 'seq', seq);
  end if;

  insert into poc10_private.ops (op_id, owner_id, result) values (p_op_id, uid, res);
  -- Keep the list of answers small.
  delete from poc10_private.ops o where o.owner_id = uid and o.created_at < now() - interval '30 days';
  return res;
end;
$$;
revoke all on function public.poc10_push(uuid, uuid, integer, text, jsonb, boolean, text) from public, anon;
grant execute on function public.poc10_push(uuid, uuid, integer, text, jsonb, boolean, text) to authenticated;

-- 7. Settle a conflict.
--  p_keep = 'current'  : keep the cloud version, mark the conflict copy as settled.
--  p_keep = 'conflict' : make the conflict copy the new version. Only if the cloud
--                        is still at p_base_version (otherwise 'stale': look again).
create or replace function public.poc10_resolve(
  p_op_id uuid,
  p_conflict_id uuid,
  p_keep text,
  p_base_version integer,
  p_device text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := poc10_private.require_user();
  c public.poc10_conflicts;
  cur public.poc10_phrases;
  has_cur boolean;
  prev jsonb;
  mine boolean;
  seq bigint;
  res jsonb;
begin
  if p_op_id is null or p_conflict_id is null or p_keep not in ('current', 'conflict') then
    raise exception 'bad request' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 10));

  select o.result, o.owner_id = uid into prev, mine from poc10_private.ops o where o.op_id = p_op_id;
  if prev is not null then
    if not mine then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    return prev || jsonb_build_object('replay', true);
  end if;

  select * into c from public.poc10_conflicts x where x.id = p_conflict_id and x.owner_id = uid for update;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if c.resolved then
    res := jsonb_build_object('status', 'already', 'resolution', c.resolution);
    insert into poc10_private.ops (op_id, owner_id, result) values (p_op_id, uid, res);
    return res;
  end if;

  select * into cur from public.poc10_phrases p where p.id = c.phrase_id and p.owner_id = uid for update;
  has_cur := found;

  if p_keep = 'conflict' then
    if coalesce(cur.version, 0) <> coalesce(p_base_version, -1) then
      -- Something changed since the person looked. Not recorded as an op: they may try again.
      return jsonb_build_object('status', 'stale', 'version', coalesce(cur.version, 0));
    end if;
    seq := nextval('poc10_private.change_seq');
    if has_cur then
      update public.poc10_phrases p
         set title = c.title, body = c.body, deleted = c.deleted, version = cur.version + 1,
             change_seq = seq, updated_at = now(), updated_by = left(p_device, 40)
       where p.id = c.phrase_id;
    else
      insert into public.poc10_phrases (id, owner_id, title, body, deleted, version, change_seq, updated_by)
      values (c.phrase_id, uid, c.title, c.body, c.deleted, 1, seq, left(p_device, 40));
    end if;
  end if;

  seq := nextval('poc10_private.change_seq');
  update public.poc10_conflicts x
     set resolved = true, resolved_at = now(), resolution = p_keep, change_seq = seq
   where x.id = p_conflict_id;
  res := jsonb_build_object('status', 'resolved', 'resolution', p_keep,
                            'version', case when p_keep = 'conflict' then coalesce(cur.version, 0) + 1
                                            else coalesce(cur.version, 0) end,
                            'seq', seq);
  insert into poc10_private.ops (op_id, owner_id, result) values (p_op_id, uid, res);
  return res;
end;
$$;
revoke all on function public.poc10_resolve(uuid, uuid, text, integer, text) from public, anon;
grant execute on function public.poc10_resolve(uuid, uuid, text, integer, text) to authenticated;

-- 8. Fetch changes after a number. Runs as the caller, so RLS applies.
create or replace function public.poc10_pull(p_after bigint, p_limit integer default 100)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with ch as (
    select x.change_seq, x.k, x.row from (
      select p.change_seq, 'p' as k, to_jsonb(p) - 'owner_id' as row
        from public.poc10_phrases p where p.change_seq > p_after
      union all
      select c.change_seq, 'c' as k, to_jsonb(c) - 'owner_id' as row
        from public.poc10_conflicts c where c.change_seq > p_after
    ) x
    order by x.change_seq
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
  )
  select jsonb_build_object(
    'phrases', coalesce(jsonb_agg(ch.row order by ch.change_seq) filter (where ch.k = 'p'), '[]'::jsonb),
    'conflicts', coalesce(jsonb_agg(ch.row order by ch.change_seq) filter (where ch.k = 'c'), '[]'::jsonb),
    'cursor', coalesce(max(ch.change_seq), p_after),
    'more', count(*) >= least(greatest(coalesce(p_limit, 100), 1), 500)
  )
  from ch;
$$;
revoke all on function public.poc10_pull(bigint, integer) from public, anon;
grant execute on function public.poc10_pull(bigint, integer) to authenticated;

-- 9. Sizes for the free-plan estimate (POC-11, simple). Own rows only, plus the
--    total size of the three tables.
create or replace function public.poc10_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := poc10_private.require_user();
  res jsonb;
begin
  select jsonb_build_object(
    'phrases', (select count(*) from public.poc10_phrases where owner_id = uid),
    'phrases_body_bytes', (select coalesce(sum(pg_column_size(body)), 0) from public.poc10_phrases where owner_id = uid),
    'phrases_row_bytes', (select coalesce(sum(pg_column_size(p.*)), 0) from public.poc10_phrases p where owner_id = uid),
    'conflicts', (select count(*) from public.poc10_conflicts where owner_id = uid),
    'conflicts_row_bytes', (select coalesce(sum(pg_column_size(c.*)), 0) from public.poc10_conflicts c where owner_id = uid),
    'ops', (select count(*) from poc10_private.ops where owner_id = uid),
    'table_bytes', jsonb_build_object(
      'phrases', pg_total_relation_size('public.poc10_phrases'),
      'conflicts', pg_total_relation_size('public.poc10_conflicts'),
      'ops', pg_total_relation_size('poc10_private.ops')),
    'database_bytes', pg_database_size(current_database())
  ) into res;
  return res;
end;
$$;
revoke all on function public.poc10_usage() from public, anon;
grant execute on function public.poc10_usage() to authenticated;
