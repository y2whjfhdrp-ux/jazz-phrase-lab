# POC-12 PDF出力（方式A：ブラウザー印刷／方式B：jsPDF＋svg2pdf.js）

仕様は [POC-12_Verification_Spec.md](POC-12_Verification_Spec.md)。

## ファイル

| ファイル | 役割 |
|---|---|
| `index.html`・`app.js`・`style.css` | 確認用ページ（PDFを作る・検査する・実機確認を記入してJSONで保存） |
| `music.js`・`fixtures.js` | 検証データP01〜P05（仮の分析・メモを含む） |
| `render.js` | A4のページ割り付けと描画（両方式で共通。VexFlow 4.2.5） |
| `methods.js` | 方式A（印刷の準備）と方式B（jsPDFでPDFを作る） |
| `check.js` | 自動検査C1〜C7（pdf.jsでPDFを読む） |
| `font-tables.js` | 同じ字形の文字の対応表と𝄪・𝄫の図形（`test/make-font-tables.py` で生成） |
| `test/run-browser.mjs` | Chromiumでの全件検査。結果は `evidence/results-chromium.json`、見本PDFは `evidence/pdf/` |
| `vendor/` | VexFlow 4.2.5、jsPDF 4.2.1、svg2pdf.js 2.9.0、pdf.js 6.5.438（検査専用）、Noto Sans JP・Noto Music（OFL） |

## 自動検査（Chromium）

```
cd poc-12
npm install
node test/run-browser.mjs
```

## PC・iPadでの確認

1. PCで `poc-12` フォルダーを開き、`python -m http.server 8012` を実行する（**ポート8012**。他のPoCと取り違えないため）。
2. PCのChrome・Edgeは `http://localhost:8012/`、iPadのSafariは `http://<PCのIPアドレス>:8012/` を開く。
3. 「全件自動チェック（方式B・15件）」を押し、15件の結果を見る。
4. 方式A：データと形式を選んで「方式A：印刷する」→ 印刷画面からPDFとして保存。
5. 方式B：「方式B：PDFを保存」（iPadでは「共有から保存」も試す）。
6. 保存したPDFを「保存したPDFを検査」で読み込み、方式を選んで検査する。
7. 「実機での確認」にM1〜M7を記入し、「結果ファイル（JSON）を保存」。
- PCで配信する簡易サーバーが `.mjs` の種類を正しく返さないことがあるため、ページが読むファイルはすべて `.js` にしている（pdf.jsの `.mjs` も改名）。
