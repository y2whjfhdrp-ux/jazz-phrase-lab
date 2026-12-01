# POC-02 引継ぎ（2026年12月2日）

## 完了した作業

Claudeで再開するときの入口は `docs/claude-handoff.md`。GitHub取込用の配布物はプロジェクト直下の `Jazz_Phrase_Lab_Claude_Handoff.zip`。

WindowsのChrome・Edgeで各24ケースの最終判定が合格。各119点の座標／ID対応、各60回の描画時間、各37点のSVGを保存。図版5枚、報告書、ローカル表示・再実行用コードを同梱。成果は POC-02_Report.md を起点に確認できる。ローカル作業フォルダーは Jazz Phrase Lab/poc-02。配布物は親フォルダーの Jazz_Phrase_Lab_POC-02.zip。

## 証跡・履歴

- Chromeの基本記録は evidence/Chrome/results.json。R09だけは evidence/Chrome/results-R09.json の後続結果を使う。初回のR09は段をまたいだタイの描画片数を数えたため不一致。同一段条件でD4・F4のタイを確認済み。
- Edgeの機能は evidence/Edge/results-functional.json、性能は evidence/Edge/results-R15.json。SVG自動IDを除く図形・属性は両ブラウザーで全37組一致。
- index.html が対話画面、fixtures.js が入力、render.js がVexFlow描画と位置対応、verify.js が照合・時間測定、run.mjs がWindowsバッチ。vendor にVexFlow 4.2.5とライセンスを同梱。

## 未完了と再開方法

1. iPad実機Safari（iPad Air M2 13インチ、iPadOS 27.2.1）は2026-12-02に完了。全24ケース合格、座標119/119、最大34 ms、実指での符頭選択も確認。結果は evidence/iPad/。これによりVexFlow 4.2.5を採用した。倍率75/150%・長い譜面・スクロール後の指での選択はPOC-03で入力操作と合わせて確認する。
2. Windowsの完了済みケースはコードや測定条件を変えたときに対象を絞って再実行できる。poc-02フォルダーで Node.js 24 を使用。例は node run.mjs Chrome R09、node run.mjs Edge functional、node run.mjs Edge R15。全件再測定が必要なときのみ node run.mjs。既存の同名証跡が必要なら先にフォルダーを複製して実行する。
3. Windowsはヘッドレス・GPU無効で計測した。iPad実機の結果と合わせて採用を判断済み。成果はGitHubのブランチ `poc-02-ipad-safari` に取り込んだ。
