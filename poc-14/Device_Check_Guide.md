# POC-14 実機確認の手順（iPadだけ・約15分）

PC側の確認（M1・M2・M4・M5・M6）は、Claudeがブラウザーを自動で操作して済ませました（結果は `evidence/pc/`）。残りは、**本物のiPad Safari・指・音・Googleログインでの同期**だけです。

## 準備（PC、5分）

1. **GitHub Desktop** で **Current branch** を `claude/project-thread-s0xtpb` にして、**Fetch origin** → **Pull origin**。
2. https://dash.cloudflare.com → **Workers & Pages** → **jpl-poc10** を開き、ファイルを上げ直すボタン（**Upload**・**Deploy**・**Create deployment** など）を押す。`C:\Users\hoyu-\Documents\GitHub\jazz-phrase-lab\poc-14\site` フォルダーそのものをドラッグして **Deploy**。
   - ボタンが見つからないとき：**Create application** → **Upload your static files** → 名前 `jpl-poc14` で同じフォルダーを上げる。Supabaseの **Authentication** → **URL Configuration** → **Redirect URLs** に `https://jpl-poc14.y2whjfhdrp.workers.dev/**` を足す。以下の `jpl-poc10` は `jpl-poc14` に読み替える。

## iPad Safari（10分）

ページ：`https://jpl-poc10.y2whjfhdrp.workers.dev/poc14/`

| # | やること | 合格の目安 |
|---|---|---|
| I1 | 「この端末」で **iPad Safari** を選び、**Googleでログイン** | 「ログイン中」になる |
| I2 | **全部の検査を実行**（1〜2分） | 「不合格0」。今回はC9（本物のSupabaseでの同期）も行われる |
| I3 | X01で音符を**指でタップ** → **▲** → **▶ 再生** | 選んだ音が青くなり半音上がる。ピアノの音が鳴り、変な音・途切れがない |
| I4 | 「一時移調」を+2、「分析を表示」にチェック | 楽譜が移調され、表が出る |
| I5 | 楽譜で **X02** を選び **PDF（分析付き）** → 開く | PDFが開き、欠けがない |
| I6 | ページを閉じて開き直し、自動検査の表の「S2 起動」を見る（テザリング中に） | 3秒以内 |
| I7 | （できれば）PCのChromeで同じページにログインし、X02の音を1つ▲ → 2秒待つ → iPadで **今すぐ同期** → 一覧の新しいフレーズを開く | 同じ楽譜になっている |

終わったら、ページ下の「実機の確認」で **合格／不合格** を押し、**記録を保存（JSON）** を押して、できたファイル（「ダウンロード」の中）をこのスレッドに送ってください。iPadの番号（M2〜M6）とI1〜I7の対応は気にしなくて大丈夫です。メモ欄に「I3 音OK」のように書いてもらえれば十分です。
