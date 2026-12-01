# POC-02 進捗

- 2026-12-02 引継ぎ用にPOC-01・02をまとめ、`docs/claude-handoff.md` に再開手順を記録。実機iPadは未実施。GitHubへの取込は未実施。
- 2026-12-02 再開時にファイルと照合。docs/progress.md は計画段階の記録で、POC-02専用の引継ぎ記録は見つからなかった。
- VexFlow 4.2.5、表示ページ、共通譜例、描画処理、検証コードを確認。Chromeは24ケース中23ケースが自動照合に合格。画像37点、座標119点、時間60回が保存済み。R09では段をまたぐ論理タイが2片に分かれ、描画片数と期待値が不一致。
- Edgeの証跡ディレクトリは空。iPad未実施。R09単独確認、Edgeの全ケース、画像レビュー、報告書と配布物が残る。

- Chrome R09単独再確認済み。1280 CSS pxの同一段でD4・F4のタイが各1本。結果は evidence/Chrome/results-R09.json。他23件は再計測していない。

- EdgeでR15を除く23ケースを実行し、全件の自動照合が合格。evidence/Edge/results-functional.json、SVG37点、座標119点を保存。Chromeの代表譜例を5枚のPNGにまとめ、音価、連桁、装飾、調号、改段を目視確認。

- Edge R15の実時間計測を保存。折返し最大49.8 ms、一段最大36.1 ms。両ブラウザーの最終判定を独立集計し、各24/24、ID照合各119/119、時間各60/60を確認。37組のSVGも照合済み。
- POC-02_Report.md と HANDOVER.md にケース別判定・実機再現手順を記録。ZIPに仕様書・コード・生値・SVG・PNG・引継ぎを収録。実機iPadは未実施。

- 2026-12-02 Claudeで再開。WindowsのPCから同一LANへ配信し、iPad Air（M2）13インチ・iPadOS 27.2.1のSafari（横向き、1366×892、DPR 2）で「全ケース実行」。24/24合格、座標照合119/119、R15は折返し・一段とも最大34 ms。結果は evidence/iPad/results.json。
- 同日、実指でR05（タイ両端・次の音符）、R06、R08、R05改段を確認し、すべて期待どおり。スクリーンショット8枚を evidence/iPad/screenshots/ に保存。倍率75/150%・R11x16・R12・R04afterの指での確認は未実施（自動照合は合格）。
- 3環境の結果からVexFlow 4.2.5の採用を決定。POC-02_Report.md、HANDOVER.md、docs/progress.md、docs/poc-plan.md を更新。POC-01・02の成果をGitHubのブランチに取り込んだ。
