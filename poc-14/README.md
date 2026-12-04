# POC-14 統合検証

各POCの部品（`app/lib/` にそのままコピー）をつないで、読み込み→表示→編集→移調→再生→分析→保存・同期→PDF→.mxlを一続きで確かめる。仕様は [POC-14_Verification_Spec.md](POC-14_Verification_Spec.md)、実機の手順は [Device_Check_Guide.md](Device_Check_Guide.md)。

| ファイル | 中身 |
| --- | --- |
| `app/edit.js` | 編集の試作（設計文書§4.3の3段の方式。POC-03の `model.js` をそのまま使う） |
| `app/chain.js` | 一連の流れと検査 C1〜C12 |
| `app/pdf.js` | 楽譜データ → POC-12のPDF組版へのつなぎ（描けないものは一覧にして止める） |
| `app/app.js` | 確認ページ（自動検査・編集・再生・同期・PDF・書き出し） |
| `test/run-chain.mjs` | 自動検査（Chromium＋手元のPostgreSQLで同期）と感度の確認 → `evidence/results-auto.json` |
| `test/run-perf.mjs` | 起動時間・読み込む量 → `evidence/results-perf.json` |
| `test/run-ui.mjs` | 画面のボタンの確認 |
| `tools/build-site.mjs` | Cloudflareに上げる `site/` を作る（POC-10のv1・v2も入れる） |

```
cd poc-14
npm install
node test/run-chain.mjs 500   # PostgreSQLが必要（poc-10と同じ）
node test/run-perf.mjs
node test/run-ui.mjs
node tools/build-site.mjs
```

ピアノ音源はSalamander Grand Piano V3（CC BY 3.0、`app/samples/CREDITS.md`）。
