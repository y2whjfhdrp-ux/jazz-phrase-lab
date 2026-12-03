# POC-14 実機確認の手順

所要時間：30〜40分（PCとiPad）。順番どおりに進めてください。

## 準備1　最新のファイルを取り込む（PC）

1. **GitHub Desktop** を開く。
2. 上の **Current branch** を押し、`claude/project-thread-s0xtpb` を選ぶ。
3. **Fetch origin** → **Pull origin** を押す。
4. エクスプローラーで `C:\Users\hoyu-\Documents\GitHub\jazz-phrase-lab\poc-14\site` があることを確かめる（中に `poc14`・`v1`・`v2` フォルダーがある）。

## 準備2　Cloudflareにページを上げる

POC-10と同じ公開先 `jpl-poc10` に、新しい版として上げます。`site` には POC-10のページ（v1・v2）も入っているので、POC-10の確認ページも残ります。

1. https://dash.cloudflare.com → 左の **Workers & Pages**（**Compute** の中の場合あり）→ 一覧の **jpl-poc10** を押す。
2. 画面の中で、ファイルを上げ直すボタン（**Upload**、**Deploy**、**Create deployment**、**新しいバージョン** のような名前）を探して押す。
3. `poc-14\site` フォルダーそのものを枠にドラッグし、**Deploy** を押す。
4. `https://jpl-poc10.y2whjfhdrp.workers.dev/` を開き、「POC-14 統合検証」のリンクが出たら成功。

**手順2のボタンが見つからないとき**は、新しい公開先を作ります（POC-10のときと同じ操作です）。

1. **Create application** → 一番下の **Upload your static files** → 名前に `jpl-poc14` → `poc-14\site` フォルダーをドラッグ → **Deploy**。
2. Supabaseの **Authentication** → **URL Configuration** → **Redirect URLs** の **Add URL** に `https://jpl-poc14.y2whjfhdrp.workers.dev/**` を入れて保存。
3. 以下の `jpl-poc10` を `jpl-poc14` に読み替える。

## 確認（PCのChrome → iPadのSafari）

ページ：`https://jpl-poc10.y2whjfhdrp.workers.dev/poc14/`

1. ページを開いたら、「この端末」で **PC Chrome**（iPadでは **iPad Safari**）を選び、**Googleでログイン** を押す。
2. **M1 自動検査**：「全部の検査を実行」を押す（1〜2分）。最後に「不合格0」と出ればOK。「制限」はPDFが描けない譜面で、理由が出ていれば正常です。
3. **M6 起動時間**：一度ページを閉じて開き直し、自動検査の欄の上の表「S2 起動」を見る（iPadはテザリングで、初回と2回目）。
4. **M2**：楽譜で **X01** を選ぶ → 音符をタップ → **▲** や **上書き** を試す → 一時移調を「+2半音」 → **▶ 再生** → 「分析を表示」にチェック。
5. **M3**：PCで直した後、2秒待って「同期済み」になったら、iPadで「今すぐ同期」→ 一覧の同じフレーズを開いて同じか見る（逆向きも）。
6. **M4**：楽譜で **X02** または **TD26** を選び、**PDF（分析付き）** を押して開く。X01（ヘ音記号）は「PDFにできません」と理由が出るのが今の正しい動きです。
7. **M5**（PCだけ）：**.mxlを書き出す** で保存したファイルを MuseScore 4.7.7 で開き、見た目を確かめる（X01と、何か編集したもの1つ）。
8. 確認ごとに、ページ下の「実機の確認」で **合格／不合格** を押す（気づいたことはメモ欄へ）。
9. 最後に各端末で **記録を保存（JSON）** を押し、できたファイルをこのスレッドに送ってください（iPadは「ダウンロード」の中）。

困ったときは、画面の写真かメモをそのまま送ってください。
