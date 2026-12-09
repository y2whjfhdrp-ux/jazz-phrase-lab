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

部品の版は `package.json` に固定している。部品を足すのは、設計文書で決めた作業だけ（Phase 4ではV2のアイコン集）。

## 動かし方（Node.js 22。版はリポジトリ直下の `.nvmrc`）

```
cd app
npm ci             # package-lock.json のとおりに部品を入れる（CIと同じ）
npm run dev        # 開発用のサーバー。表示されたURLを開く
npm run check      # 型の検査 → Vitest → 組み立て → Playwright を全部
```

| コマンド | 中身 |
| --- | --- |
| `npm run typecheck` | 型の検査 |
| `npm test` | Vitest |
| `npm run build` | `dist/` に組み立てる |
| `npm run e2e` | Playwright（先に `npm run build` が必要）。画面の画像は `test-results/screens/` |
| `npm run test:sql` | 本番のSQLの検証（手元のPostgreSQLが要る。`DATABASE_URL` で場所を渡す） |
| `npm run test:sync` | 同期の乱数試験（2台・500通り。同じくPostgreSQLが要る） |
| `npm run test:musescore` | 書き出したMusicXMLをMuseScore 3で開けるか（MuseScore 3が要る） |
| `npm run shots` | 全画面の写真を撮る（Phase 4の見た目の見張り。先に `npm run build` が必要）。PC・iPad横・iPad縦 × ライト・ダークで `shots/` に保存。CIでは回さない |

## 公開

PRを出すとGitHub Actionsがテストを回し、通ればCloudflareに試し版を出してPRにURLを書く（下書きの間は画面の自動確認を休み、レビュー可にすると回る）。mainに入ると、checks（型・Vitest・SQL・同期・MuseScore）が通った後に本番 `https://jpl-app.y2whjfhdrp.workers.dev` を更新する。画面の自動確認はPRで済ませているのでmainでは回さない（マージの直前にPRへmainの最新を取り込むルール、`AGENTS.md`）。初回の設定は [docs/Deploy_Setup.md](docs/Deploy_Setup.md)。

## フォルダー

```
src/          画面とロジック（設計文書§4.1）
  core/model/   楽譜データの形（Zod）・約束の検査・Tick計算
  core/edit/    編集コマンド・処理表（A1〜A5が中身を書く）・分け直しの規則
  core/timeline/ 発音時刻の計算（POC-06の移植）
  render/ input/ storage/ audio/   各部品の約束（types.ts）と、S2の最小版の中身
  state/        画面全体で共有する状態（Zustand）
  screens/      画面の部品（編集タブの骨組み。配置はC3）
public/       そのまま配るファイル（_headers：iPadのキャッシュ対策、samples/：ピアノ音源）
test/unit/    Vitest
test/e2e/     Playwright
test/visual/  全画面の写真を撮る道具（npm run shots。e2eとは別で、CIでは回さない）
test/fixtures/scores/  POC-04の譜例（共通の検証データ）
docs/         この app/ 用の手順書。部品の境目は docs/Interfaces.md
```
