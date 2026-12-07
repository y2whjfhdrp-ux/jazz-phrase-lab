> この文書は Phase 0（POC）の時点の引継ぎです。今の段階と進め方はリポジトリ直下の `AGENTS.md` を見てください。

# Jazz Phrase Lab ｜ Claudeへの引継ぎ

2026年12月2日。対象は非公開リポジトリ `y2whjfhdrp-ux/jazz-phrase-lab` のPhase 0。**2026年12月3日、POC-07（度数・ディグリー分析）が合格した。自前の関数で度数・ディグリーがTonalと全件一致、一時移調中は正本の度数を表示する。POC-05（移調・異名同音）も同日に合格した。独自の移調関数で音符・コード・調号・分析用調性・基準キーが整合し、Tonalの答えと全件一致。移調楽器パートは読み込み時に実音へ変換する。POC-06（音声再生・Swing）も同日に合格し、Tone.js 15.1.22と自前の時間計算で、Swing・ループ・カウントインを揺れなく再生できた（発音間隔の誤差は最大0.014 ms）。** **同日、POC-12のPDF部分も合格し、PDF出力は方式B（jsPDF＋svg2pdf.jsでアプリ内で作成）を採用した。バックアップ部分は保存・同期の後。** **同日、POC-09（認証）も合格し、Supabase Auth＋Googleログイン＋RLS（持ち主＋許可リスト）を採用した。POC-10（保存・同期）も2026年12月4日に合格し、端末先保存（Dexie.js）＋版番号での競合検知＋送信番号での再送判定を採用した（Supabaseの本物の休止と再開でも消失0件）。POC-14（統合検証）も2026年12月4日に完了し、「条件付きで進める」と判定した（データの崩れなし。PDFの描けない記譜と連符の編集は持ち越し）。Phase 0はこれで締め、次はPhase 1（[設計文書](phase1-editor-design.md)のS0から）。**

## 現在地

| 工程 | 保存された結果 | 最初に読むファイル |
|---|---|---|
| POC-01 音楽データモデル | 有理数・整数Tickとも14/14。後続検証では四分音符＝960 Tickを使用 | [報告書](../poc-01/POC-01_Report.md)、[元データ](../poc-01/fixtures.mjs) |
| POC-02 楽譜描画・Windows | Chrome・Edgeとも24/24。音符ID照合は各119/119、16小節描画の最大は37.3 ms・49.8 ms | [報告書](../poc-02/POC-02_Report.md)、[仕様書](../poc-02/POC-02_Verification_Spec.md) |
| POC-02 実機iPad Safari | iPad Air（M2）13インチ・iPadOS 27.2.1で24/24、座標119/119、最大34 ms。実指選択も確認。**VexFlow 4.2.5を採用** | [報告書](../poc-02/POC-02_Report.md)、[結果](../poc-02/evidence/iPad/results.json)、[進捗](../poc-02/PROGRESS.md) |
| POC-03 タッチ入力・編集 | iPad実機4回。v0.4（拡大鏡＋長押しで上下・左右の微調整）で97/100、応答最大68 ms、確認項目13/13。75%は全体を見る倍率とし、編集は150%を基本に | [報告書](../poc-03/POC-03_Report.md)、[仕様書](../poc-03/POC-03_Verification_Spec.md)、[結果](../poc-03/evidence/iPad/) |
| POC-04 MusicXML往復 | MuseScore 4.7.4の検証譜X01〜X05で比較640項目の不一致0件、R2・R3・iPadも合格。拒否・警告・安全の検査、感度確認79件も合格。DOMParser・XMLSerializer・fflateで実現 | [報告書](../poc-04/POC-04_Report.md)、[仕様書](../poc-04/POC-04_Verification_Spec.md)、[結果](../poc-04/evidence/results-auto.json) |
| POC-05 移調・異名同音 | 独自の移調関数（音名の文字＋半音数）。Node.js 5,580点・Chromium 13,688点で不一致0、Tonalと全件一致。12キーの既定綴り、ダブル♯♭と調号8個以上の区間の規則を決定。移調楽器パートは読み込み時に実音へ変換（MuseScoreのT01〜T03で確認）。MuseScoreで見た目も確認 | [報告書](../poc-05/POC-05_Report.md)、[仕様書](../poc-05/POC-05_Verification_Spec.md)、[結果](../poc-05/evidence/) |
| POC-06 音声再生・Swing | Tone.js 15.1.22（発音予約・サンプラー）＋自前の `timeline.js`。時間計算1,989点一致、20通りで発音間隔の誤差最大0.014 ms、5分再生で音飛び0・ずれ0 ms。タイ・ループ・停止の誤発音0件。PC Chrome・iPad Safari・iPad版Chromeで合格。ピアノ音源はSalamander（CC BY 3.0）22音約1 MB。**Tone.jsを採用**、途中の拍子変更でも四分音符の速さを保つ | [報告書](../poc-06/POC-06_Report.md)、[仕様書](../poc-06/POC-06_Verification_Spec.md)、[結果](../poc-06/evidence/) |
| POC-07 度数・ディグリー分析 | 自前の関数（音名の文字の距離＋半音数）。手書き115点・Tonalとの答え合わせ約3.3万点・移調後の一致15,409点で不一致0。綴りどおりの判定、短調も長音階基準、タイは最初の発音のコード、一時移調中は正本の度数を表示。iPad 115/115、利用者の確認も合格 | [報告書](../poc-07/POC-07_Report.md)、[仕様書](../poc-07/POC-07_Verification_Spec.md)、[結果](../poc-07/evidence/) |
| POC-09 認証 | Supabase Auth＋Google（PKCE）＋RLS。ローカルPostgreSQLでRLS 35/35・感度7/7。PC Chrome・iPad Safariでログイン・維持・ログアウト・キャンセル表示、本人のCRUD、未ログイン・別アカウントの全拒否が合格。守りは3重（Googleテストユーザー・新規登録停止・RLS）。Supabaseは無料・東京、確認用ページはCloudflare Workersの静的配信 | [報告書](../poc-09/POC-09_Report.md)、[仕様書](../poc-09/POC-09_Verification_Spec.md)、[設定手順書](../poc-09/Setup_Guide.md) |
| POC-12 PDF出力 | 方式A（印刷CSS）と方式B（jsPDF 4.2.1＋svg2pdf.js 2.9.0、Noto Sans JP埋め込み）を比較。方式BがChrome・Edge・iPad Safariで15/15、感度確認8/8、保存4操作。**方式Bを採用**。A4縦・1段4小節・分析行は画面の表示切替に合わせる。𝄪・𝄫は図形で描く。バックアップは未実施 | [報告書](../poc-12/POC-12_Report.md)、[仕様書](../poc-12/POC-12_Verification_Spec.md)、[結果](../poc-12/evidence/) |
| POC-10 保存・同期 | 端末先保存（Dexie.js 4.4.7）＋版番号で競合検知＋送信番号で再送判定。SQL 41項目・感度7/7、2台×500通りで消失・重複0、PC・iPadで本物のSupabaseの休止と再開も消失0。POC-11簡易（5,000件で約12 MB）・POC-13の未同期データ保護を含む | [報告書](../poc-10/POC-10_Report.md)、[仕様書](../poc-10/POC-10_Verification_Spec.md)、[設定手順書](../poc-10/Setup_Guide.md) |
| POC-14 統合検証 | 全部品をつないで131項目・ランダム500回・感度7/7合格、重さも目安以内（iPad起動1.8秒）。編集は§4.3の3段の試作。PC側の実機確認は自動化（`test/run-device-pc.mjs`）、iPadは本物の同期を含め合格。iPadで音が鳴らない件を修正。**条件付きで進める**（PDFは11譜面中8つ描けない→Phase 5、連符の編集→Phase 1 A2） | [報告書](../poc-14/POC-14_Report.md)、[仕様書](../poc-14/POC-14_Verification_Spec.md)、[手順書](../poc-14/Device_Check_Guide.md) |

Chromeの当初の結果JSONにはR09の不一致が残っている。幅1280で同一段のタイとして確認した [R09の再検証結果](../poc-02/evidence/Chrome/results-R09.json) がこのケースの最終結果。改段時のタイはR14で検証済み。Edgeは機能と性能の2ファイルに分かれる。生値の対応表はPOC-02報告書にある。

## Claudeが再開するとき

1. 上のPOC-02報告書・引継ぎ・進捗を読み、追加の実機結果が既にあるか確認する。不整合があれば、取得条件を特定できる実際の成果を優先する。
2. iPad結果が未取得なら、報告書の「iPad Safariの再現手順」に沿って利用者を案内する。PCから `poc-02/index.html` を同一LAN上で配信し、iPadのSafariで「全ケース実行」後にJSONを保存する。R05のタイ両端、R06の小音符、R08の連桁、R14の改段・スクロール後の指での選択は実機で確認し、画像を残す。
3. 結果を受け取ったら、機種・iPadOS・ブラウザー・向き・幅とともに、例えば `poc-02/evidence/iPad/` に記録する。ケース24件、座標照合119点、折返し・一段各30回の時間を確認する。欠測と不合格を分け、問題があったケースだけ原因を切り分ける。
4. 報告書の採用判断と `poc-02/PROGRESS.md`、`poc-02/HANDOVER.md` を更新する。各工程で証跡と記録を保存する。実機の操作・結果が得られない間はiPadを未実施と記録する。GitHubへの書き込みは利用者の明示許可を受けてから行う。

要件の正本はリポジトリにある [要件定義書](requirements.md)、[確定事項](requirements-decisions.md)、[受入基準](acceptance-criteria.md)、[検証データ計画](test-data-plan.md)。共通検証データ計画のTD-01〜19は補完案。利用枠の節約のため、通常は報告書から読み、SVGやJSONは該当ケースを調べるときに開く。
