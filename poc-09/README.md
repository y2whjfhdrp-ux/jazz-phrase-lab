# POC-09 認証（Googleログイン・アクセス制御）

- [検証仕様書](POC-09_Verification_Spec.md)、[設定手順書](Setup_Guide.md)
- `sql/schema.sql`：Supabaseに入れるテーブルとRLS（行単位のアクセス制限）
- `app/`：確認用ページ（Cloudflare Pagesに置く）。`config.js` にSupabaseのURLとpublishable keyを書く
- 自動検証
  - `npm install` のあと `node test/run-rls.mjs`：ローカルのPostgreSQL 16でRLSを検査（`DATABASE_URL` で接続先を指定）
  - `node test/run-page.mjs`：確認用ページをChromiumで検査（Playwrightが必要）
  - 結果は `evidence/` に保存
