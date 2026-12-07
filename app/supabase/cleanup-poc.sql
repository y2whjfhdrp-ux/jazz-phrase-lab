-- POCの表の片付け（Phase 2の受入のあと、2026-12-08 守谷さんの了解）。
-- POC-09（認証）とPOC-10（保存・同期）で作った表・関数・非公開の置き場を消す。本番の表（phrases・phrase_conflicts・jpl_*）には触らない。
-- 消すと戻せない。SupabaseのSQL Editorで1回だけ実行する（手順は app/docs/POC_Cleanup.md）。
-- 安全のため、本番の許可リスト（jpl_private.allowed_users）が空のときは、何も消さずに止まる。

begin;

do $$
begin
  if to_regclass('jpl_private.allowed_users') is null then
    raise exception '本番の表がありません（app/supabase/schema.sql が未実行）。何も消していません';
  end if;
  if (select count(*) from jpl_private.allowed_users) = 0 then
    raise exception '本番の許可リストが空です。何も消していません';
  end if;
end $$;

-- POC-10（関数 → 表 → 非公開の置き場の順）
drop function if exists public.poc10_push(uuid, uuid, integer, text, jsonb, boolean, text);
drop function if exists public.poc10_resolve(uuid, uuid, text, integer, text);
drop function if exists public.poc10_pull(bigint, integer);
drop function if exists public.poc10_usage();
drop table if exists public.poc10_conflicts;
drop table if exists public.poc10_phrases;
drop schema if exists poc10_private cascade;

-- POC-09
drop table if exists public.poc09_items;
drop table if exists public.poc09_allowed_users;
drop schema if exists poc09_private cascade;

commit;

-- 確かめ：0 が出れば、POCの表・関数・置き場はすべて消えている
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename like 'poc%')
  + (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'poc%')
  + (select count(*) from pg_namespace where nspname like 'poc%') as poc_left;
