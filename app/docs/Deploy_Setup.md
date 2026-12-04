# Cloudflareへの自動公開の初回設定（約10分・1回だけ）

PRを出すたびに、GitHub Actions（GitHubがPRごとに自動で作業を回してくれる仕組み）が `app/` を組み立てて、Cloudflareに**試し版**を出します。URLはPRのコメントに自動で書かれるので、iPadではそれを開くだけになります。mainに入ると**本番** `https://jpl-app.y2whjfhdrp.workers.dev` も更新されます。

そのために、GitHubがCloudflareに公開してよいことを示す「鍵」を2つ登録します。

| 鍵の名前 | 中身 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Cloudflareで作るAPIトークン（Workersを公開してよい、という許可証） |
| `CLOUDFLARE_ACCOUNT_ID` | CloudflareのアカウントID（32文字の英数字） |

> 鍵はGitHubの中に暗号化して保存され、登録した後は守谷さんにもClaudeにも中身は見えません。チャットには貼らないでください。

## 1. CloudflareでAPIトークンを作る（5分）

1. https://dash.cloudflare.com/profile/api-tokens を開く（右上の人のアイコン → **My Profile** → **API Tokens** でも同じ）。
2. **Create Token** を押す（画面が「Create token」になる）。
3. **Token name** に `jazz-phrase-lab GitHub` など分かる名前を入れる。
4. **Policies** の一覧から **Edit Cloudflare Workers**（13 permissions）を選ぶ。
5. 「Edit Zone policy」の欄で「Choose a zone resource」と赤く出たら、真ん中の「Specific zone」を **All zones** に変える（選べなければ、その Edit Zone policy だけ右上のゴミ箱で消す。独自ドメイン用の設定で、今回は使わない）。次の「Edit Account policy」で「Choose an account resource」と出たら、**Select...** を押して自分のアカウントを選ぶ（下の権限の数はそのまま）。有効期限（TTL）の欄は空欄でよい。
6. 一番下の作成ボタン（**Create token** や **Continue to summary** → **Create**）を押す。
7. 表示されたトークン（長い英数字）をコピーする。**この画面を閉じると二度と表示されない**ので、次の手順3が終わるまで閉じない。

## 2. アカウントIDを確かめる（1分）

別のタブで https://dash.cloudflare.com を開き、左の **Workers & Pages** を押す。右側（または下）にある **Account ID** の横のコピーボタンを押す。
（見つからないとき：ブラウザーのアドレス欄の `dash.cloudflare.com/` の直後の32文字がアカウントIDです）

## 3. GitHubに登録する（3分）

1. https://github.com/y2whjfhdrp-ux/jazz-phrase-lab/settings/secrets/actions を開く（リポジトリの **Settings** → 左の **Secrets and variables** → **Actions**）。
2. **New repository secret** を押す。**Name** に `CLOUDFLARE_API_TOKEN`、**Secret** に手順1でコピーしたトークンを貼って **Add secret**。
3. もう一度 **New repository secret**。**Name** に `CLOUDFLARE_ACCOUNT_ID`、**Secret** に手順2のアカウントIDを貼って **Add secret**。
4. 一覧に2つ並んでいれば完了。Claudeに「登録した」と伝えてください。テストを回し直して、試し版のURLが出ることを確かめます。

## うまくいかないとき

- PRのChecksで **app / deploy** が赤い：Actionsの記録の「PRの試し版を公開」を開き、`Authentication error` なら手順1のトークン、`account` を含むエラーなら手順2のアカウントIDを登録し直す（同じ名前で **Update**）。
- 試し版のURLを開くと古い画面：画面に出る版の表示（`版 0.0.1・abc1234・日時`）がPRのコメントの番号と同じか確かめ、違えばSafariを再読み込み。
