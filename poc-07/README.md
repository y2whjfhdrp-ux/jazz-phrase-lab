# POC-07 度数・ディグリー分析

検証の内容と判定基準は [POC-07_Verification_Spec.md](POC-07_Verification_Spec.md) を参照。

## ファイル

| ファイル | 役割 |
|---|---|
| `analysis.js` | 分析処理。音符ごとのコード基準の度数（単純音程・テンション）、キー基準の度数、コードのディグリー、分析用調性の名前、一時移調中の表示（元の度数）。POC-05の `transpose.js` の音程計算を使い、ライブラリは使わない |
| `index.html`・`app.js` | 確認ページ。譜例かMusicXMLを選ぶと度数・ディグリーを表で表示。表示の切替、小節ごとの分析用調性の変更、一時移調、自動チェック（A01〜A08） |
| `fixtures/cases.json` | 確認ページの自動チェック用（`test/make-cases.mjs` が作る） |
| `fixtures/musicxml-scores.json` | X01〜X05・T01〜T03を読み込んだ内部データ（`test/run-browser.mjs` が作り、Node.jsのテストで使う） |
| `test/cases.mjs` | 手で期待値を書いたフレーズA01〜A08 |
| `test/oracle.mjs` | Tonal 6.4.2 だけで作った答え（テスト専用） |
| `test/analysis.test.mjs` | Node.jsの自動テスト。結果は `evidence/results-node.json` |
| `test/run-browser.mjs` | Chromiumでの確認（MusicXMLの読み込み、ページの操作）。結果は `evidence/results-browser.json` |

## 自動テスト

```
cd poc-07
npm install                 # Tonal（答え合わせ専用）を入れる
node test/run-browser.mjs   # Chromiumでの確認（Playwrightが必要）。MusicXMLの内部データも作る
npm test                    # Node.jsのテスト
```

## PC・iPadで開く

1. リポジトリの一番上のフォルダー（`poc-04`・`poc-05`・`poc-07` が並んでいるところ）で `python -m http.server 8007` を起動する。
2. PCは `http://localhost:8007/poc-07/`、iPadは `http://（PCのIPアドレス）:8007/poc-07/` を開く。
