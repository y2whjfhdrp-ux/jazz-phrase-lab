# POC-10 保存・同期（POC-11の簡易測定、POC-13の未同期の編集の保護を含む）

- [検証仕様書](POC-10_Verification_Spec.md)、[設定と実機確認の手順書](Setup_Guide.md)
- `sql/schema.sql`：Supabaseに入れるテーブル・関数・RLS（POC-09の `schema.sql` の後に入れる）
- `app/`：確認用ページの元。`sync.js` が同期の部品（ページと自動テストで同じものを使う）、`remote.js` がSupabaseとのつなぎ
- `site/`：Cloudflareに上げるフォルダー（`node tools/build-site.mjs` で `app/` から作る。`v1/` は更新前、`v2/` は更新後の役）
- 自動検証（`npm install` の後。ローカルのPostgreSQL 16を `DATABASE_URL` で指定）
  - `node test/run-sql.mjs`：データベースの関数とRLS（D1〜D10、壊したSQL7種）
  - `node test/run-sync.mjs 500`：2台の端末と通信の失敗をまねた500通り（S1〜S5、壊した同期の部品4種）
  - `node test/run-page.mjs`：ページをChromiumで（P1〜P6。Supabaseの代わりにローカルのPostgreSQLにつなぐ）
  - 結果は `evidence/` に保存
- `tools/make-fixtures.mjs`：POC-04の検証譜X01〜X05から `app/fixtures/phrases.js` を作る（作成済み）
