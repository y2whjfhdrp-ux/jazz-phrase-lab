# POC-05 移調・異名同音

検証の内容と判定基準は [POC-05_Verification_Spec.md](POC-05_Verification_Spec.md)、MuseScoreでの確認手順は [MuseScore_Guide.md](MuseScore_Guide.md) を参照。

## ファイル

| ファイル | 役割 |
|---|---|
| `transpose.js` | 移調処理（音名＋半音数の方式）、異名同音の規則、臨時記号の付け直し、手動の綴り直し、一時移調・上書き・別名保存、移調楽器の音程。ライブラリは使わない |
| `concert.js` | MusicXMLの移調楽器パートを実音に変換して読み込む（POC-04の `musicxml.js` を利用） |
| `index.html`・`app.js` | 確認用ページ。ファイルを選ぶとキーを変えて移調結果を表で見られ、`.musicxml` で保存できる |
| `test/phrases.mjs` | 自動テスト用のフレーズP01〜P07 |
| `test/oracle.mjs` | Tonal 6.4.2 だけで作った答え（テスト専用） |
| `test/transpose.test.mjs` | Node.jsの自動テスト（17項目）。結果は `evidence/results-node.json` |
| `test/make-fixtures.mjs` | X01から移調楽器のパートZ01〜Z09を作る（`fixtures/generated/`） |
| `test/run-browser.mjs` | Chromiumでの自動テスト（MusicXMLが関わる部分）。結果は `evidence/results-browser.json`、MuseScore確認用の書き出しは `evidence/musescore-check/` |

## 自動テスト

```
cd poc-05
npm install                 # Tonal（答え合わせ専用）を入れる
npm test                    # Node.jsのテスト
node test/run-browser.mjs   # Chromiumのテスト（Playwrightが必要）
```

## PCで開く

1. リポジトリの一番上のフォルダー（`poc-04` と `poc-05` が並んでいるところ）で `python -m http.server 8005` を起動する。
2. ブラウザーで `http://localhost:8005/poc-05/` を開き、ファイルを選ぶ。
