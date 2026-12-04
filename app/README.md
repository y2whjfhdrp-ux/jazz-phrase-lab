# Jazz Phrase Lab 本体（Phase 1〜）

楽譜エディターの本実装。設計は [docs/phase1-editor-design.md](../docs/phase1-editor-design.md)。POCのフォルダー（`poc-0N/`）とは分けている。

## 使っている道具

| 道具 | 何をするか |
| --- | --- |
| Vite | 書いたコードをブラウザー用にまとめる。開発中は保存するとすぐ画面に反映 |
| React | 画面の部品を組み立てる |
| TypeScript | 型（データの形）を書いて、間違いを動かす前に見つける |
| Zod | データの形をチェックする（S1で使い始める） |
| Zustand | 画面全体で共有する状態を持つ |
| Dexie.js | 端末の中のデータベース（IndexedDB）を扱う |
| VexFlow 4.2.5 | 楽譜を描く（POCで確かめた版に固定） |
| Tone.js 15.1.22 | 音を鳴らす |
| Vitest | 計算の自動テスト（`test/unit/`） |
| Playwright | ブラウザーを自動で動かす画面のテスト（`test/e2e/`）。PC幅・iPad横・iPad縦の3つで回す |
| Wrangler | Cloudflareに公開する（GitHub Actionsから使う） |

部品の版は `package.json` に固定している。Phase 1の途中では足さない（設計文書§6.4）。

## 動かし方（Node.js 22以上）

```
cd app
npm install
npm run dev        # 開発用のサーバー。表示されたURLを開く
npm run check      # 型の検査 → Vitest → 組み立て → Playwright を全部
```

| コマンド | 中身 |
| --- | --- |
| `npm run typecheck` | 型の検査 |
| `npm test` | Vitest |
| `npm run build` | `dist/` に組み立てる |
| `npm run e2e` | Playwright（先に `npm run build` が必要）。画面の画像は `test-results/screens/` |

## 公開

PRを出すとGitHub Actionsが全部のテストを回し、通ればCloudflareに試し版を出してPRにURLを書く。mainに入ると本番 `https://jpl-app.y2whjfhdrp.workers.dev` を更新する。初回の設定は [docs/Deploy_Setup.md](docs/Deploy_Setup.md)。

## フォルダー

```
src/          画面とロジック（S1から core/ ・ render/ などを足す。設計文書§4.1）
public/       そのまま配るファイル（_headers：iPadのキャッシュ対策）
test/unit/    Vitest
test/e2e/     Playwright
docs/         この app/ 用の手順書
```
