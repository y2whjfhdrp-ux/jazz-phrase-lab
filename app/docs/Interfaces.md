# 部品の境目（S1で決めた約束）

設計文書 [§1の①](../../docs/phase1-editor-design.md#-部品の境目) の6つの境目を、コードでどう書いたかの案内。A・B・C・Dの作業はここを入口にする。

| 境目 | ファイル | 中身を作る作業 |
| --- | --- | --- |
| 楽譜データ `Score` | `src/core/model/score.ts`（形）・`check.ts`（約束）・`tick.ts`（時間） | S1で完成 |
| 編集コマンド `Command` | `src/core/edit/commands.ts`（種類）・`apply.ts`（入口）・`handlers/a1〜a5.ts`（処理表） | A1〜A5 |
| 描画 `render` | `src/render/types.ts` | S2・B1・B2 |
| 入力 `InputSource` | `src/input/types.ts`（POC-03の指の数値 `TOUCH` もここ） | S2・C1・C2 |
| 保存 `PhraseStore` | `src/storage/types.ts` | S2・D1 |
| 再生 `Player` | `src/audio/types.ts` | S2 |

## 楽譜データ

- 時間はすべてTick（四分音符＝960）の整数で、曲の頭からの位置。
- 記譜どおりに持つ：書いた音符1つ＝1イベント。小節をまたぐ音はタイの印でつなぐ（POC-04の形）。
- POC-04の形に足したもの：コードの `id`、調号の区間 `keys`、分析用調性の区間 `analysisKeys`、移調の基準キー `referenceKey`、データの版 `version: 1`、小節ごとの拍のまとめ方 `beams`。
- 外から来たデータ（保存データ・テストの譜例）は `parseScore` で、形（Zod）と約束（`checkScore`）の両方を確かめてから使う。

## 編集コマンドと処理表

```
入力（タップ・キー・画面鍵盤）→ Command → apply(楽譜, コマンド) → { 新しい楽譜, 次の選択位置 }
                                             └ handlers/a1〜a5.ts の処理表から、種類ごとの処理を呼ぶ
```

- コマンドの種類は27。どの作業が中身を書くかは `commands.ts` の `A1_COMMANDS`〜`A5_COMMANDS` で分けてある。
- **A1〜A5の作業は、自分の `handlers/aN.ts`（と、必要なら新しい `handlers/aN-*.ts`）だけを書き換える。** `apply.ts`・`commands.ts` は触らない（並行作業でぶつからないため）。種類を足すときだけ `commands.ts` に1行足す。
- 処理表に種類の抜けがあると、型の検査（`npm run typecheck`）が失敗する。
- `apply` は結果の楽譜を `checkScore` で確かめ、約束を破っていたら断る（正本を壊さない安全装置）。
- Undo/Redo・選択・コピーはコマンドにしない（楽譜を変えないため。state側で扱う）。

## 分け直しの規則（設計文書§4.3）

`src/core/edit/renotate.ts`。編集は「鳴る音の列」の上で行い、`renotate` で正本に戻す。中身が変わった小節だけ書き直し、触っていない小節はMuseScoreから読んだ書き方を残す。

1. 小節線で必ず分けてタイでつなぐ
2. 拍のまとまり（4/4は2拍＋2拍、7/8は2＋2＋3など）の境目をまたぐ音は分ける。まとまりの頭から始まる音は分けない。4/4・3/4などで拍の頭から小節の終わりまで続く音も分けない
3. 4分（x/8は8分）より短い音が拍の頭をまたぐときは、拍の頭で分ける
4. 1つの音符（付点1つまで）で書けなければ長い順に分ける
5. 休符も同じ（タイなし）。小節全体の休みは全休符
6. 連符は分け直さない（A2）

POC-04の譜例X01〜X05（38小節）を全部この規則で書き直すと、MuseScoreの書き方と全小節で一致する（`test/unit/core/renotate.test.ts`）。

## 共通の検証データ

`test/fixtures/scores/X01〜X05.json`：POC-04のMuseScore譜例を新しい形に変換したもの。作り直すときは `node test/tools/poc04-to-score.mjs`。テストでは `test/unit/core/fixtures.ts` の `loadFixture` で読む。
