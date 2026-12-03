# POC-09 設定手順書（守谷さんの手作業）

2026年12月3日 ／ v0.2（実施後に実際の画面に合わせて直した）

3つの無料サービスを設定して、確認用ページを動かします。**全部で30〜40分**の見込みです。画面の名前やボタンの位置が、ここに書いたものと少し違うことがあります。迷ったら、その画面のスクリーンショットをスレッドに送ってください。

| サービス | 何をするところ | 使うもの |
|---|---|---|
| Supabase | ログインの受付とデータベース | 無料プラン |
| Google Cloud | 「Googleでログイン」を使う許可をもらう | 無料（クレジットカード不要） |
| Cloudflare | 確認用ページを https の固定URLで公開する | 無料プラン |

### 大事な約束（鍵の扱い）

| 名前 | 見た目 | スレッドに送ってよいか |
|---|---|---|
| Project URL | `https://（英字20文字）.supabase.co` | **送ってよい**（ページに書く公開の値） |
| publishable key | `sb_publishable_…` | **送ってよい**（公開してよい鍵） |
| secret key | `sb_secret_…` | **送らない・どこにも貼らない**（今回は使いません） |
| Googleの Client secret | `GOCSPX-…` | **送らない**。Supabaseの画面に貼るだけ |
| データベースのパスワード | 自分で決めたもの | **送らない**。パスワード管理アプリなどに保存 |

---

## パートA　Supabaseのプロジェクトを作る（約10分）

### 手順1　アカウントを作る

1. PCのChromeで https://supabase.com を開き、右上の **Start your project** を押す。
2. **Continue with GitHub** を押し、いつものGitHubアカウントで続ける（メールアドレスで作ってもかまいません）。
3. 組織（Organization）の作成画面が出たら、名前は `moriya`（何でもよい）、種類は **Personal**、プランは **Free** を選んで作る。

### 手順2　プロジェクトを作る

1. **New project** を押す。
2. 次のように入れる。
   - Project name：`jazz-phrase-lab`
   - Database Password：**Generate a password** を押して自動で作り、パスワード管理アプリなどに保存（今回は使いませんが、後で必要になることがあります）
   - Region：**Northeast Asia (Tokyo)**
   - そのほかの項目は、最初に選ばれているままでよい
3. **Create new project** を押し、2分ほど待つ（画面が「Project is ready」のような表示になるまで）。

### 手順3　データベースに「守り」を入れる

1. 左の列の **SQL Editor**（`>_` のような印）を開く。
2. PCの作業フォルダーの `poc-09\sql\schema.sql` をメモ帳で開き、**全部コピー**して、SQL Editorの入力欄に貼る。
3. 右下の **Run** を押す。「Success. No rows returned」と出れば成功。
   - 「This query has destructive operations」のような確認が出たら、そのまま実行してかまいません（初回は消すものがありません）。

### 手順4　URLと公開の鍵をスレッドに送る

1. 左下の歯車 **Project Settings** → **API Keys** を開く。
2. **Publishable key**（`sb_publishable_` で始まる）の横のコピーボタンを押す。
3. **Project Settings** → **Data API**（または画面上部の **Connect** ボタン）で **Project URL**（`https://….supabase.co`）をコピーする。
4. この2つを**スレッドに貼って送る**。こちらで確認用ページの `config.js` に書き込み、PCの `poc-09\app\` に置きます。
5. ついでに、左の **Authentication** → **Sign In / Providers** → **Google** を開き、**Callback URL (for OAuth)**（`https://….supabase.co/auth/v1/callback`）をメモしておく。手順7で使います（まだ有効にはしないで、閉じてかまいません）。

**→ ここまで終わったら、スレッドで知らせてください。パートBの準備をします。**

---

## パートB　確認用ページを公開する（約5分）

### 手順5　Cloudflareのアカウントを作る

1. https://dash.cloudflare.com/sign-up を開き、メールアドレスとパスワードで登録する。
2. 届いたメールの確認リンクを押す。
3. ドメイン（独自のURL）の購入や追加を勧められても、**飛ばしてかまいません**。

### 手順6　ページをアップロードする

1. 左の列の **Workers & Pages**（「Compute」の中にあることもあります）を開く。
2. **Create application** を押し、出てきたメニューの一番下 **Upload your static files** を選ぶ（2026年12月3日の画面。これでWorkersの静的配信になる）。
3. 名前に `jpl-poc09` と入れる。
   - 使われている名前だった場合は `jpl-poc09-moriya` などにして、**実際の名前をスレッドで教えてください**。
5. PCのエクスプローラーで作業フォルダーの `poc-09\app` フォルダーを開き、**中のファイルとフォルダーを全部**（`index.html` などが見える状態で、全部選んで）枠の中へドラッグする。
6. **Deploy** を押す。`https://jpl-poc09.（アカウント名）.workers.dev` のようなURLが出たら成功（2026年12月3日の実施では `https://jpl-poc09.y2whjfhdrp.workers.dev`）。以下の `https://jpl-poc09.pages.dev` は、このURLに読み替える。開いて「POC-09 ログイン確認」と出ることを確かめる（この時点ではログインはまだ使えません）。

> ページを直したときは、同じ `jpl-poc09` を開き、ファイルを上げ直します。

---

## パートC　Googleログインを使えるようにする（約15分）

### 手順7　Google Cloudでログイン用の設定を作る

1. https://console.cloud.google.com を開き、いつものGoogleアカウント（**本人として使うアカウント**）でログインする。初めてなら利用規約に同意する。
2. 画面上部のプロジェクト選択 → **新しいプロジェクト** → 名前 `Jazz Phrase Lab` → **作成**。作成後、そのプロジェクトが選ばれていることを確かめる。
3. 上の検索欄に `Google Auth Platform` と入れて開き、**開始（Get started）** を押す。
   - アプリ名：`Jazz Phrase Lab`
   - ユーザーサポートメール：自分のアドレス
   - 対象（Audience）：**外部（External）**
   - 連絡先メール：自分のアドレス
   - ポリシーに同意して **作成**
4. 左の **対象（Audience）** を開く。
   - 公開ステータスが **テスト中（Testing）** になっていることを確かめる（**「アプリを公開」は押さない**）。
   - **テストユーザー** の **＋ Add users** で、**本人のGmailアドレスだけ**を追加して保存。
5. 左の **クライアント（Clients）** → **＋ クライアントを作成**。
   - アプリケーションの種類：**ウェブ アプリケーション**
   - 名前：`Jazz Phrase Lab web`
   - 承認済みの JavaScript 生成元：手順6のURL（例：`https://jpl-poc09.pages.dev`。最後の `/` は付けない）
   - 承認済みのリダイレクト URI：手順4-5でメモした **Supabaseの Callback URL**
   - **作成** を押す。
6. 表示された **クライアントID**（`….apps.googleusercontent.com`）と **クライアント シークレット**（`GOCSPX-…`）をコピーして、次の手順で使う（シークレットはスレッドに送らない）。

### 手順8　SupabaseにGoogleの情報を入れる

1. Supabaseの **Authentication** → **Sign In / Providers** → **Google** を開く。
2. **Enable Sign in with Google** をオンにする。
3. **Client IDs** にクライアントID、**Client Secret (for OAuth)** にクライアント シークレットを貼る。
4. **Save** を押す。

### 手順9　戻り先のURLを登録する

1. Supabaseの **Authentication** → **URL Configuration** を開く。
2. **Site URL** に手順6のURL（例：`https://jpl-poc09.pages.dev`）を入れて **Save**。
3. **Redirect URLs** の **Add URL** で `https://jpl-poc09.pages.dev/**` を追加して保存（名前を変えた場合は、その名前で）。

---

## パートD　確認する（約15分。結果はページが記録します）

PCのChromeと、iPadのSafariで手順6のURLを開きます。ページ上の「この端末」で、使っている端末を選んでから始めます。

### 手順10　本人でログインし、許可リストに入れる（PCで1回だけ）

1. PCで **Googleでログイン** を押し、本人のアカウントを選ぶ。「このアプリは Google で確認されていません」と出たら、**続行** を押す（自分で作ったテスト中のアプリなので問題ありません）。
2. ページに戻り「ログイン中」「**未許可**」と出る（まだ許可リストに入っていないため。正常です）。
3. Supabaseの **SQL Editor** で、次の1行の `ここに本人のGmail` を自分のアドレスに書き換えて **Run**。

   ```sql
   insert into public.poc09_allowed_users (user_id, note)
   select id, 'owner' from auth.users where email = 'ここに本人のGmail';
   ```

   「Success. 1 row affected」のように出れば成功。
4. ページを再読み込みし、「**許可済み**」に変わることを確かめる。

### 手順11　本人の確認（PC、そのあとiPad）

ページの「目で見る確認」の各行は、確かめたら **できた／できなかった** を押します。

1. **R1**：名前・伏せたメール・「許可済み」が出ている → R1を記録。
2. **R3**：**R3 本人テスト** を押し、記録に「合格」と出る。
3. **R2**：再読み込みする。タブを閉じて、もう一度URLを開く。どちらもログイン中のまま → R2を記録。
4. **R5**：**ログアウト** を押す →「未ログイン」。再読み込みしても未ログイン → R5を記録。
5. **R6**：未ログインのまま **R6・R7 拒否テスト** を押し、「合格」と出る。
6. **R4**：**Googleでログイン** を押し、Googleの画面で **キャンセル**（アカウント選択画面で戻る・閉じる）→ ページに赤い文字の説明が出る → R4を記録。
7. もう一度ログインしておく。

iPadでも1〜7を同じように行います（iPadでは許可リストの登録は不要です）。

### 手順12　別アカウントの確認（PC）

1. Google Cloudの **対象（Audience）** → テストユーザーに**2つ目のアカウント**を追加して保存。
2. ページで **ログアウト** → **Googleでログイン** → アカウント選択で「別のアカウントを使用」から2つ目でログイン。
3. **R7a**：「未許可」と出る → 記録。
4. **R6・R7 拒否テスト** を押し、「合格」と出る（R7として記録されます）。

### 手順13　新規登録を止めて確かめる（PC）

1. Supabaseの **Authentication** → **Sign In / Providers** で、
   - **Allow new users to sign up** を**オフ**
   - **Email**（メールでのログイン）を開いて**オフ**
   - **Allow anonymous sign-ins** がオフであることを確かめる
   - それぞれ **Save**
2. ページの **R10 新規登録の試し** を押し、「合格」と出る。
3. Google Cloudの **対象（Audience）** で、2つ目のアカウントをテストユーザーから**削除**。
4. **R9**：ページで **ログアウト** → 2つ目のアカウントでログインを試す → **Googleの画面で止められる**（「アクセスをブロック」など）→ 本人に戻ってR9を記録。

### 手順14　最後に本人で見張り確認（PC）

1. 本人でログインし、**R8 見張り確認** を押して「合格」と出る。
2. PC・iPadそれぞれで **結果を保存（JSON）** を押し、ファイルをスレッドに送る（iPadは「ファイル」アプリに保存されます）。
3. ログイン中の画面のスクリーンショットも1枚ずつあると助かります。

---

## 後片付け（検証が終わってから）

1. Supabaseの **Authentication** → **Users** で、2つ目のアカウントの行の **…** → **Delete user**。
2. 2つ目のGoogleアカウントで https://myaccount.google.com/connections を開き、「Jazz Phrase Lab」があれば **アクセス権を削除**。
3. 本人のアカウント、Supabaseのプロジェクト、Cloudflareのページは、POC-10でも使うので**残します**。

## 知っておくこと

- 無料のSupabaseは、**1週間使わないと休止**します。データは消えません。休止したら、Supabaseの管理画面でプロジェクトを開き **Restore**（再開）を押します（確定事項Q18）。休止の前にメールが届きます。
- Google Cloudのアプリは「テスト中」のままで使います。テストユーザー以外はログインできません。これも守りの一つです。
