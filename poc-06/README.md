# POC-06 音声再生・Swing

検証の内容と判定基準は [POC-06_Verification_Spec.md](POC-06_Verification_Spec.md)、素材のライセンスは [CREDITS.md](CREDITS.md) を参照。

## ファイル

| ファイル | 役割 |
|---|---|
| `timeline.js` | 再生の時間計算（Tick→秒、Swing、連符、タイ、前打音、カウントイン、メトロノーム、ループ）。音は出さない。ブラウザーとNode.jsの両方で動く |
| `audio.js` | 音源の読み込みと頭の無音の除去、実時間の再生（先読みで予約）、オフライン描画、立ち上がりの検出 |
| `onset-worklet.js` | 再生中の信号から立ち上がりの時刻を記録する（AudioWorklet） |
| `render.js` | VexFlowでの楽譜表示と再生位置の強調 |
| `phrases.js` | 検証用フレーズQ01〜Q10 |
| `index.html`・`app.js` | 確認ページ（再生・設定・全自動測定・結果の保存） |
| `samples/` | ピアノ音源22音（約0.9 MB） |
| `vendor/` | Tone.js 15.1.22 |
| `test/timeline.test.mjs` | 時間表のテスト（Node.js）。結果は `evidence/results-node.json` |
| `test/run-browser.mjs` | オフライン描画と実時間の測定（Chromium）。結果は `evidence/results-browser.json`（`--long` で5分再生も） |

## 自動テスト

```
cd poc-06
npm test                        # 時間表（ライブラリ不要）
node test/run-browser.mjs       # Chromiumでの測定（Playwrightが必要）
node test/run-browser.mjs --long
```

## PCとiPadで開く

1. リポジトリの一番上のフォルダー（`poc-02`・`poc-04`・`poc-06` が並んでいるところ）で `python -m http.server 8016` を起動する。
2. PCは `http://localhost:8016/poc-06/`、iPadは `http://（PCのIPアドレス）:8016/poc-06/` を開く。
3. 「準備完了」と出たら、▶ 再生をタップする（iPadでは最初のタップで音が有効になる）。
