# H0：試し用のSupabaseを作る・2つの確認（守谷さん用、約30〜40分）

Phase 3 H0では、PRごとの**試し版**を、本番とは別の**試し用のSupabase**（2つ目の無料プロジェクト）につなぎます。作りかけの版に不具合があっても、本物のフレーズに触れないようにするためです（設計文書 `docs/phase3-design.md` §6）。

上から順に1つずつ進めてください。画面が説明と違う・分からない所があれば、そこで止めてスクリーンショットをスレッドに送ってください。

| パート | 中身 | 時間 | いつ |
| --- | --- | --- | --- |
| A | 試し用のSupabaseを作り、URLと公開してよい鍵を送る | 約10分 | いつでも（早いほど助かります） |
| B | Googleのログインを試し用にもつなぐ | 約10分 | Aの後 |
| C | 試し版でログインして、自分を許可リストに入れる・自己テスト | 約10分 | ClaudeがPRの試し版のURLを送った後 |
| D | GitHubのDependabot（部品の弱点の知らせ）を有効にする | 約3分 | いつでも |
| E | Cloudflareの鍵の権限を確かめる | 約5〜10分 | いつでも |
| F | 本番のSupabaseから、試し版の戻り先を消す | 約2分 | H0のPRをマージした後 |

### 送ってよいもの・送らないもの（POC-09と同じ約束）

| 名前 | 見た目 | スレッドに送ってよいか |
| --- | --- | --- |
| Project URL | `https://（英字20文字）.supabase.co` | **送ってよい**（アプリに書く公開の値） |
| publishable key | `sb_publishable_…` | **送ってよい**（公開してよい鍵） |
| secret key | `sb_secret_…` | **送らない**（使いません） |
| Googleの Client secret | `GOCSPX-…` | **送らない**。Supabaseの画面に貼るだけ |
| データベースのパスワード | 自動で作ったもの | **送らない**。パスワード管理アプリなどに保存 |
| Cloudflareの鍵 | 長い英数字 | **送らない**（画面にも二度と出ません） |

---

## パートA　試し用のSupabaseを作る（約10分）

1. PCのChromeで <https://supabase.com/dashboard> を開く（いつものGitHubアカウントでログイン済みのはずです）。
2. 本番のプロジェクト **jazz-phrase-lab** が見えている一覧の画面で、**New project** を押す。
   - 組織（Organization）を聞かれたら、本番と同じもの（POC-09で作った `moriya` など）を選ぶ。
3. 次のように入れる。
   - **Project name**：`jpl-test`
   - **Database Password**：**Generate a password** を押して自動で作り、パスワード管理アプリなどに保存（今回は使いません）
   - **Region**：**Northeast Asia (Tokyo)**
   - ほかの項目は、最初に選ばれているままでよい
   - 「無料プランは2つまで」などの説明が出ても、そのまま進めてかまいません（本番と合わせて2つ目です）
4. **Create new project** を押し、2分ほど待つ。
5. 左の列の **SQL Editor**（`>_` の形の印）を開き、上の **+**（または **New query**）で空の入力欄を出す。
6. 別のタブで <https://github.com/y2whjfhdrp-ux/jazz-phrase-lab/blob/main/app/supabase/schema.sql> を開き、右上の **Raw** を押す → 全部選んでコピー（Ctrl+A → Ctrl+C）。
7. SQL Editorに貼り付け（Ctrl+V）、右下の **Run** を押す。
   - 「**Potential issue detected**」の確認が出たら **Run this query** を押す（`drop … if exists` に反応しているだけで、空のプロジェクトなので消えるものはありません）。
   - 下に **Success. No rows returned** と出れば成功。
8. 左下の歯車 **Project Settings** → **API Keys** を開き、**Publishable key**（`sb_publishable_` で始まる）の横のコピーボタンを押す。
9. 画面上の **Connect** ボタン（または **Project Settings** → **Data API**）で **Project URL**（`https://….supabase.co`）をコピーする。
10. **8と9の2つをこのスレッドに貼って送ってください。** Claudeがアプリの「試し用」の接続先に書き込みます。
11. 左の **Authentication** → **Sign In / Providers** → **Google** を開き、**Callback URL (for OAuth)**（`https://….supabase.co/auth/v1/callback`）をコピーしてメモしておく（パートBで使います。まだ閉じてかまいません）。

## パートB　Googleのログインを試し用にもつなぐ（約10分）

POC-09で作ったGoogle Cloudの設定（本番で使っているもの）に、試し用の戻り先を1行足して、同じものを使います。

### B-1　Google Cloudに戻り先を足す

1. <https://console.cloud.google.com> を開き、上のプロジェクト選択で **Jazz Phrase Lab** が選ばれていることを確かめる。
2. 上の検索欄に `Google Auth Platform` と入れて開き、左の **クライアント（Clients）** を押す。
3. 一覧の **Jazz Phrase Lab web** を押す。
4. **承認済みのリダイレクト URI** の **＋ URI を追加** を押し、パートAの11でメモした試し用の **Callback URL** を貼る。
   - 本番の行（`https://zzfbnzvrrbmnmujxytji.supabase.co/auth/v1/callback`）は**消さない**でください。2行並べば正しいです。
5. 下の **保存** を押す（反映まで数分かかることがあります）。
6. 同じ画面の右側（または下）の **クライアント ID**（`….apps.googleusercontent.com`）をコピーしておく。
7. **クライアント シークレット**（`GOCSPX-…`）が見えて、コピーできるならコピーしておく。
   - 伏せ字で見えない・コピーできないときは、**＋ Add secret**（シークレットを追加）を押して新しいシークレットを作り、それをコピーする。**古いシークレットは無効にしない・消さない**でください（本番のログインが使っています）。

### B-2　試し用のSupabaseにGoogleを入れる

1. Supabaseで **jpl-test** を開き、**Authentication** → **Sign In / Providers** → **Google** を開く。
2. **Enable Sign in with Google** をオンにする。
3. **Client IDs** にB-1の6のクライアントID、**Client Secret (for OAuth)** にB-1の7のシークレットを貼る。
4. **Save** を押す。
5. 同じ **Sign In / Providers** の画面で、**Email**（メールでのログイン）を開いて**オフ**にして **Save**。**Allow anonymous sign-ins** がオフであることも確かめる。
   - **Allow new users to sign up** は、パートCが終わるまで**オンのまま**にしてください（最初の1回のログインで、自分のアカウントを作るため）。

### B-3　戻り先のURLを登録する

1. **Authentication** → **URL Configuration** を開く。
2. **Redirect URLs** の **Add URL** を押し、次の1行を入れて保存する。

   ```
   https://*-jpl-app.y2whjfhdrp.workers.dev/**
   ```

   （`*` は「何でもよい」の印です。`pr-52-jpl-app…` のような試し版のURLがすべて当てはまります）
3. **Site URL** は今のままで変えません。

**→ ここまで終わったら、スレッドで「パートBまでできた」と知らせてください。**

---

## パートC　試し版でログインして、自己テスト（約10分）

ClaudeがH0のPRの試し版のURL（`https://pr-…-jpl-app.y2whjfhdrp.workers.dev`）を送ってから行います。

1. PCのChromeで試し版のURLを開く。画面の一番下の版の表示に **「試し用DB」** と出ていることを確かめる。
2. **Googleでログイン** を押し、いつものアカウントでログインする。
   - 「このアプリは Google で確認されていません」と出たら **続行**（自分で作ったテスト中のアプリなので問題ありません）。
   - アプリに戻って「**許可されていません**」と出ます。まだ許可リストに入っていないためで、正常です。
3. Supabaseの **jpl-test** の **SQL Editor** で、次の1行の `ここに本人のGmail` を自分のアドレスに書き換えて **Run**。

   ```sql
   insert into jpl_private.allowed_users (user_id, note)
   select id, 'owner' from auth.users where email = 'ここに本人のGmail';
   ```

   「Success. 1 row affected」のように出れば成功です。0 rows のときは、アドレスの綴りを確かめてください。
4. **Authentication** → **Sign In / Providers** で **Allow new users to sign up** を**オフ**にして **Save**（これで自分以外は入れません）。
5. アプリの画面に戻って再読み込みし、もう一度 **Googleでログイン** → 一覧（空）が出れば成功です。
6. アドレス欄のURLの最後に `#/selftest` を付けて開き、**自己テストを始める** を押す。「すべて合格」と出たら **結果をコピー** を押して、このスレッドに貼ってください（不合格があっても、そのまま送ってください）。
7. 一覧に**本番のフレーズが出ていないこと**も見てください（試し用は空から始まります）。

> 試し用のSupabaseは、**1週間使わないと休止**します。iPadで確かめる前などに、Supabaseで **jpl-test** を開き、**Restore project**（再開）を押してください（戻るまで数分）。休止中でも、アプリは「クラウドが休止中の可能性」と出すだけで、端末の中のフレーズは消えません。

---

## パートD　Dependabotを有効にする（約3分）

Dependabot（ディペンダボット）は、アプリが使っている部品（npmのパッケージなど）に弱点が見つかったとき、GitHubが知らせてくれる仕組みです。いまこのリポジトリでは**オフ**になっていました（Claudeが確かめたところ「Dependabot alerts are disabled」）。

1. <https://github.com/y2whjfhdrp-ux/jazz-phrase-lab/settings/security_analysis> を開く（リポジトリの **Settings** → 左の **Advanced Security**、または **Code security**）。
2. **Dependabot alerts** の行の **Enable** を押す（確認が出たら **Enable** をもう一度）。
   - **Dependabot security updates**（直しのPRを自動で作る機能）は、**オンにしない**でください。PRが勝手に増えて、マージのルール（1件ずつ了解）とぶつかるためです。
3. 数分たってから、上の **Security** タブ → 左の **Dependabot** を開き、出ている件数（0件なら「0件」）をこのスレッドで教えてください。中身はClaudeが読んで、直すかどうか提案します。

## パートE　Cloudflareの鍵の権限を確かめる（約5〜10分）

GitHubに登録した鍵（`CLOUDFLARE_API_TOKEN`）が、必要以上のことをできないかを確かめます。鍵の中身は表示されないので、**名前と権限の一覧を見るだけ**です。

1. <https://dash.cloudflare.com/profile/api-tokens> を開く（右上の人のアイコン → **My Profile** → **API Tokens**）。
2. **API Tokens** の一覧で、`jazz-phrase-lab GitHub`（Phase 1で作った名前）の行を探す。
3. 行の右の **…** → **Edit** を押す（**Roll** や **Delete** は押さない）。保存はしないので、見るだけです。
4. 次の3つを見て、スレッドに書いてください（スクリーンショットでもかまいません）。
   - **Permissions**：並んでいる行（`Account` / `Workers Scripts` / `Edit` など）
   - **Account Resources**：`Include` の右が自分のアカウント1つか、`All accounts` か
   - **Zone Resources**：`All zones` か、特定のドメインか
5. 最後に、Cloudflareの左の列の **Websites**（または **Domains**）を開き、ドメイン（独自のURL）が**1つも登録されていないか**も見てください。
6. 何も変えずに **Cancel** で閉じる。

Claudeが見て、狭めたほうがよければ作り直しの手順を送ります（作り直すときは、Phase 1の `app/docs/Deploy_Setup.md` と同じ流れで、GitHubの鍵を **Update** します）。

---

## パートF　本番のSupabaseから、試し版の戻り先を消す（H0のマージ後、約2分）

H0のマージ後は、試し版は本番のSupabaseを使いません。本番に残っている試し版用の戻り先を消して、入口を1つ減らします。

1. Supabaseで本番の **jazz-phrase-lab** を開き、**Authentication** → **URL Configuration** を開く。
2. **Redirect URLs** の一覧で `https://*-jpl-app.y2whjfhdrp.workers.dev/**` の行の右のゴミ箱を押して消す。
   - `https://jpl-app.y2whjfhdrp.workers.dev/**`（本番）の行は**消さない**でください。
3. 本番のアプリ <https://jpl-app.y2whjfhdrp.workers.dev> を開き、いつもどおりフレーズが出ること（ログイン中のまま）を確かめる。
