# POC-04 MusicXML往復

検証の内容と判定基準は [POC-04_Verification_Spec.md](POC-04_Verification_Spec.md)、検証譜の作り方は [MuseScore_Guide.md](MuseScore_Guide.md) を参照。

## ファイル

| ファイル | 役割 |
|---|---|
| `index.html`・`app.js` | 検証ページ。ファイルを選ぶと往復（A→内部データ→B）と比較を行い、Bを保存できる |
| `musicxml.js` | 変換処理。MusicXML・.mxlの読み込み（拒否・警告を含む）と書き出し |
| `compare.js` | 意味比較。変換処理とは別に、MusicXMLから比較用の項目を直接取り出す |
| `vendor/fflate.js` | ZIP処理（fflate 0.8.2、MITライセンス。`LICENSE-fflate`） |
| `test/make-fixtures.mjs` | 自動検証用のファイルY01〜Y11を `fixtures/generated/` に作る |
| `test/make-b.mjs` | MuseScoreのファイルから B（`fixtures/roundtrip/X0n_B.musicxml`）を作る |
| `test/run.mjs` | Chromiumでページを開いて全件を自動実行し、`evidence/results-auto.json` に保存する（Playwrightが必要） |

## 自動検証

```
node poc-04/test/run.mjs                      # 自動生成のファイルだけ
node poc-04/test/run.mjs generated,musescore  # MuseScoreのファイルも（fixtures/musescore/manifest.json が必要）
```

## PCやiPadで開く

1. PCで `poc-04` フォルダーに移り、`python -m http.server 8000` を起動する。
2. PCのブラウザーなら `http://localhost:8000/`、iPadのSafariなら `http://<PCのIPv4アドレス>:8000/` を開く。
3. ファイルを選ぶと結果が出る。「Bを.musicxmlで保存」でBを保存できる。
