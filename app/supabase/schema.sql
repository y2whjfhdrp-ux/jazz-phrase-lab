-- Jazz Phrase Lab 本番の表・関数・RLS（Phase 2 F1。設計文書 docs/phase2-design.md §3.5）
-- SupabaseのSQL Editorに全部を貼って1回実行する（何度実行しても同じ結果になるように書いてある）。
-- 自動テスト（app/test/sql/）とPlaywrightの偽のクラウドも、このファイルを手元のPostgreSQLに読み込んで使う。
--
-- 約束
--  * アプリは表に直接書かない。書き込みはすべて下の関数（security definer）を通す。関数は
--    「ログイン中・許可リストにいる」を確かめ、本人の行だけを触る。
--  * 読み取りはRLS（行ごとの許可）：持ち主＝本人、かつ許可リストにいる。
--  * フレーズには版（rev：1, 2, 3…）がある。送るときに「どの版をもとに直したか」を付ける。
--    今の版と違えば正本は変えず、送られた中身を競合の版として残す（両方残る）。
--  * 送信には端末が作った送信番号を付ける。同じ番号の再送には最初の答えを返す（重複しない）。
--  * 変更には1本の通し番号（change_seq）を付ける。端末は「前回見た番号より後」だけ取り込む。
--  * 古い版のアプリからの上書き（保存されている形の版 schema より小さい版）は断る（§3.3の③）。
--  * 自己テスト（#/selftest）の行は doc の "selftest": true で見分け、ふつうの取り込みには出さない。
--    最後に jpl_selftest_cleanup() で本当に消す。

-- 0. 非公開のスキーマ（Data APIからは見えない）
create schema if not exists jpl_private;
revoke all on schema jpl_private from public, anon, authenticated;
grant usage on schema jpl_private to authenticated;

create sequence if not exists jpl_private.change_seq;
revoke all on sequence jpl_private.change_seq from public, anon, authenticated;

-- 1. 許可リスト（本番用）。アプリからは追加できない。
create table if not exists jpl_private.allowed_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);
revoke all on table jpl_private.allowed_users from public, anon, authenticated;

-- POC-09の許可リストがあれば、その人たちを写す（POCの表を後で消しても本番は困らない）
do $$
begin
  if to_regclass('public.poc09_allowed_users') is not null then
    insert into jpl_private.allowed_users (user_id, note)
    select a.user_id, coalesce(a.note, 'POC-09から') from public.poc09_allowed_users a
    on conflict (user_id) do nothing;
  end if;
end $$;

create or replace function jpl_private.is_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from jpl_private.allowed_users a where a.user_id = (select auth.uid()));
$$;
revoke all on function jpl_private.is_allowed() from public, anon;
grant execute on function jpl_private.is_allowed() to authenticated;

create or replace function jpl_private.require_user()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not jpl_private.is_allowed() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return uid;
end;
$$;
revoke all on function jpl_private.require_user() from public, anon, authenticated;

-- 2. フレーズ（各フレーズの今の版）。doc は1件の中身（同期の記録 sync を除く全部：title・meta・score・日時・知らない項目も）
create table if not exists public.phrases (
  id uuid primary key,                       -- 端末で作る
  owner_id uuid not null references auth.users (id) on delete cascade,
  schema integer not null check (schema >= 1),
  title text not null default '' check (char_length(title) <= 200),
  doc jsonb not null,
  deleted boolean not null default false,    -- ゴミ箱の印。中身は残す
  rev integer not null check (rev >= 1),
  change_seq bigint not null,
  selftest boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text check (char_length(updated_by) <= 40)
);
create index if not exists phrases_owner_seq on public.phrases (owner_id, change_seq);

-- 3. 競合の版（古い版をもとに直して送られたもの）
create table if not exists public.phrase_conflicts (
  id uuid primary key,                       -- ＝その送信の送信番号
  phrase_id uuid not null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  base_rev integer not null,                 -- 端末が持っていた版
  server_rev integer not null,               -- そのときのクラウドの版（0＝まだない）
  schema integer not null,
  title text not null default '',
  doc jsonb not null,
  deleted boolean not null default false,
  selftest boolean not null default false,
  device text,
  created_at timestamptz not null default now(),
  resolved boolean not null default false,
  resolved_at timestamptz,
  resolution text,                           -- 'current' | 'conflict'
  change_seq bigint not null
);
create index if not exists phrase_conflicts_owner_seq on public.phrase_conflicts (owner_id, change_seq);

-- 4. 返した答え（再送のため）。アプリからは読めない。30日で消す
create table if not exists jpl_private.ops (
  op_id uuid primary key,
  owner_id uuid not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);
revoke all on table jpl_private.ops from public, anon, authenticated;

-- 5. 権限とRLS
alter table public.phrases enable row level security;
alter table public.phrase_conflicts enable row level security;
revoke all on table public.phrases, public.phrase_conflicts from public, anon, authenticated;
grant select on table public.phrases, public.phrase_conflicts to authenticated;

drop policy if exists "owner select" on public.phrases;
create policy "owner select" on public.phrases
  for select to authenticated
  using (owner_id = (select auth.uid()) and (select jpl_private.is_allowed()));

drop policy if exists "owner select" on public.phrase_conflicts;
create policy "owner select" on public.phrase_conflicts
  for select to authenticated
  using (owner_id = (select auth.uid()) and (select jpl_private.is_allowed()));

-- 6. だれでログインしているか・許可されているか（ログイン画面で「未許可」を出すため）
create or replace function public.jpl_whoami()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('user', (select auth.uid()), 'allowed', jpl_private.is_allowed());
$$;
revoke all on function public.jpl_whoami() from public, anon;
grant execute on function public.jpl_whoami() to authenticated;

-- 7. 1件を送る
--  答え：{status:'applied', rev, seq} ／ {status:'conflict', conflict_id, rev, seq}
--        ／ {status:'outdated', schema}（古い版のアプリ：保存も競合の版も作らない）
create or replace function public.jpl_push(
  p_op_id uuid,
  p_id uuid,
  p_base_rev integer,
  p_doc jsonb,
  p_device text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := jpl_private.require_user();
  cur public.phrases;
  has_cur boolean;
  prev jsonb;
  mine boolean;
  seq bigint;
  res jsonb;
  v_schema integer;
  v_title text;
  v_deleted boolean;
  v_selftest boolean;
begin
  if p_op_id is null or p_id is null or p_base_rev is null or p_base_rev < 0
     or p_doc is null or jsonb_typeof(p_doc) <> 'object' then
    raise exception 'bad request' using errcode = '22023';
  end if;
  if pg_column_size(p_doc) > 262144 then
    raise exception 'phrase too large' using errcode = '22023';
  end if;
  if jsonb_typeof(p_doc -> 'schema') <> 'number' then
    raise exception 'bad request: schema' using errcode = '22023';
  end if;
  v_schema := (p_doc ->> 'schema')::integer;
  v_title := left(coalesce(p_doc ->> 'title', ''), 200);
  v_deleted := coalesce((p_doc -> 'deleted') = 'true'::jsonb, false);
  v_selftest := coalesce((p_doc -> 'selftest') = 'true'::jsonb, false);

  -- 1人の送信は1つずつ（通し番号が順に確定する）
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 11));

  -- 再送：最初の答えを返す
  select o.result, o.owner_id = uid into prev, mine from jpl_private.ops o where o.op_id = p_op_id;
  if prev is not null then
    if not mine then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    return prev || jsonb_build_object('replay', true);
  end if;

  select * into cur from public.phrases p where p.id = p_id for update;
  has_cur := found;
  if has_cur and cur.owner_id <> uid then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- 古い版のアプリからの上書きは断る（§3.3の③）。答えは記録しない（更新したアプリで送り直せる）
  if has_cur and v_schema < cur.schema then
    return jsonb_build_object('status', 'outdated', 'schema', cur.schema);
  end if;

  seq := nextval('jpl_private.change_seq');

  if not has_cur and p_base_rev = 0 then
    insert into public.phrases (id, owner_id, schema, title, doc, deleted, rev, change_seq, selftest, updated_by)
    values (p_id, uid, v_schema, v_title, p_doc, v_deleted, 1, seq, v_selftest, left(p_device, 40));
    res := jsonb_build_object('status', 'applied', 'rev', 1, 'seq', seq);
  elsif has_cur and cur.rev = p_base_rev then
    update public.phrases p
       set schema = v_schema, title = v_title, doc = p_doc, deleted = v_deleted, rev = cur.rev + 1,
           change_seq = seq, selftest = v_selftest, updated_at = now(), updated_by = left(p_device, 40)
     where p.id = p_id;
    res := jsonb_build_object('status', 'applied', 'rev', cur.rev + 1, 'seq', seq);
  else
    insert into public.phrase_conflicts
      (id, phrase_id, owner_id, base_rev, server_rev, schema, title, doc, deleted, selftest, device, change_seq)
    values
      (p_op_id, p_id, uid, p_base_rev, case when has_cur then cur.rev else 0 end,
       v_schema, v_title, p_doc, v_deleted, v_selftest, left(p_device, 40), seq);
    res := jsonb_build_object('status', 'conflict', 'conflict_id', p_op_id,
                              'rev', case when has_cur then cur.rev else 0 end, 'seq', seq);
  end if;

  insert into jpl_private.ops (op_id, owner_id, result) values (p_op_id, uid, res);
  delete from jpl_private.ops o where o.owner_id = uid and o.created_at < now() - interval '30 days';
  return res;
end;
$$;
revoke all on function public.jpl_push(uuid, uuid, integer, jsonb, text) from public, anon;
grant execute on function public.jpl_push(uuid, uuid, integer, jsonb, text) to authenticated;

-- 8. 競合を片付ける（画面はG2）
--  p_keep = 'current'  ：クラウドの今の版を残し、競合の版を片付け済みにする
--  p_keep = 'conflict' ：競合の版を新しい版にする。クラウドが p_base_rev のままのときだけ（違えば 'stale'）
create or replace function public.jpl_resolve(
  p_op_id uuid,
  p_conflict_id uuid,
  p_keep text,
  p_base_rev integer,
  p_device text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := jpl_private.require_user();
  c public.phrase_conflicts;
  cur public.phrases;
  has_cur boolean;
  prev jsonb;
  mine boolean;
  seq bigint;
  res jsonb;
begin
  if p_op_id is null or p_conflict_id is null or p_keep is null or p_keep not in ('current', 'conflict') then
    raise exception 'bad request' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 11));

  select o.result, o.owner_id = uid into prev, mine from jpl_private.ops o where o.op_id = p_op_id;
  if prev is not null then
    if not mine then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    return prev || jsonb_build_object('replay', true);
  end if;

  select * into c from public.phrase_conflicts x where x.id = p_conflict_id and x.owner_id = uid for update;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if c.resolved then
    res := jsonb_build_object('status', 'already', 'resolution', c.resolution);
    insert into jpl_private.ops (op_id, owner_id, result) values (p_op_id, uid, res);
    return res;
  end if;

  select * into cur from public.phrases p where p.id = c.phrase_id and p.owner_id = uid for update;
  has_cur := found;

  if p_keep = 'conflict' then
    if coalesce(cur.rev, 0) <> coalesce(p_base_rev, -1) then
      return jsonb_build_object('status', 'stale', 'rev', coalesce(cur.rev, 0));
    end if;
    if has_cur and c.schema < cur.schema then
      return jsonb_build_object('status', 'outdated', 'schema', cur.schema);
    end if;
    seq := nextval('jpl_private.change_seq');
    if has_cur then
      update public.phrases p
         set schema = c.schema, title = c.title, doc = c.doc, deleted = c.deleted, rev = cur.rev + 1,
             change_seq = seq, selftest = c.selftest, updated_at = now(), updated_by = left(p_device, 40)
       where p.id = c.phrase_id;
    else
      insert into public.phrases (id, owner_id, schema, title, doc, deleted, rev, change_seq, selftest, updated_by)
      values (c.phrase_id, uid, c.schema, c.title, c.doc, c.deleted, 1, seq, c.selftest, left(p_device, 40));
    end if;
  end if;

  seq := nextval('jpl_private.change_seq');
  update public.phrase_conflicts x
     set resolved = true, resolved_at = now(), resolution = p_keep, change_seq = seq
   where x.id = p_conflict_id;
  res := jsonb_build_object('status', 'resolved', 'resolution', p_keep,
                            'rev', case when p_keep = 'conflict' then coalesce(cur.rev, 0) + 1 else coalesce(cur.rev, 0) end,
                            'seq', seq);
  insert into jpl_private.ops (op_id, owner_id, result) values (p_op_id, uid, res);
  return res;
end;
$$;
revoke all on function public.jpl_resolve(uuid, uuid, text, integer, text) from public, anon;
grant execute on function public.jpl_resolve(uuid, uuid, text, integer, text) to authenticated;

-- 9. 番号より後の変更を取り込む。呼んだ人として動く（RLSが効く）。
--    p_selftest = false（ふつう）：自己テストの行は出さない。true：自己テストの行だけ
create or replace function public.jpl_pull(p_after bigint, p_limit integer default 100, p_selftest boolean default false)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with ch as (
    select x.change_seq, x.k, x.row from (
      select p.change_seq, 'p' as k, to_jsonb(p) - 'owner_id' as row
        from public.phrases p where p.change_seq > p_after and p.selftest = coalesce(p_selftest, false)
      union all
      select c.change_seq, 'c' as k, to_jsonb(c) - 'owner_id' as row
        from public.phrase_conflicts c where c.change_seq > p_after and c.selftest = coalesce(p_selftest, false)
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
revoke all on function public.jpl_pull(bigint, integer, boolean) from public, anon;
grant execute on function public.jpl_pull(bigint, integer, boolean) to authenticated;

-- 10. 1件を読む（競合になったとき、クラウドの今の版を見るため）。呼んだ人として動く（RLSが効く）
create or replace function public.jpl_get(p_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select to_jsonb(p) - 'owner_id' from public.phrases p where p.id = p_id;
$$;
revoke all on function public.jpl_get(uuid) from public, anon;
grant execute on function public.jpl_get(uuid) to authenticated;

-- 11. 自己テストの後片付け：本人の自己テストの行だけを本当に消す
create or replace function public.jpl_selftest_cleanup()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := jpl_private.require_user();
  n_p integer;
  n_c integer;
begin
  delete from public.phrase_conflicts c where c.owner_id = uid and c.selftest;
  get diagnostics n_c = row_count;
  delete from public.phrases p where p.owner_id = uid and p.selftest;
  get diagnostics n_p = row_count;
  return jsonb_build_object('phrases', n_p, 'conflicts', n_c);
end;
$$;
revoke all on function public.jpl_selftest_cleanup() from public, anon;
grant execute on function public.jpl_selftest_cleanup() to authenticated;
