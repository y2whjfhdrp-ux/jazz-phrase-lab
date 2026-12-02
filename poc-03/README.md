# POC-03 iPadタッチ入力・楽譜編集

検証の内容と判定基準は [POC-03_Verification_Spec.md](POC-03_Verification_Spec.md) を参照。

## ファイル

| ファイル | 役割 |
|---|---|
| `index.html`・`style.css` | 検証ページ |
| `model.js` | 編集モデル（上書き・挿入・小節再構成・削除・音価変更・小節の追加削除）。DOMに依存せず、Nodeからも読み込める |
| `render.js` | VexFlow 4.2.5での描画と、画面座標⇔音高・時間位置の対応 |
| `app.js` | 道具・指の操作・画面鍵盤・PCキー・Undo/Redo |
| `trial.js` | 入力課題100回・スクロール試験・確認項目・結果JSON |
| `vendor/` | VexFlow 4.2.5とライセンス（POC-02と同じもの） |
| `test/model.test.js` | 編集モデルの単体テスト（`node --test poc-03/test/model.test.js`） |
| `test/touch.mjs` | Chromiumでタッチを模擬した自動実行（`node poc-03/test/touch.mjs`。Playwrightが必要） |
| `evidence/emulation/` | 自動実行の結果と画面 |

## iPadで開く

1. PCで `poc-03` フォルダーに移り、`python -m http.server 8000` を起動する（`--bind` は付けない）。
2. iPadのSafariで `http://<PCのIPv4アドレス>:8000/` を開く。横向き、Safariのページ倍率100%。
3. 「検証」を開き、端末メモを入れてから「入力課題を開始」。終わったら「スクロール試験を開始」、確認項目F01〜F12を付け、「結果JSONを保存」。
