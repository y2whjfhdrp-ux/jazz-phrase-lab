# 部品の境目（S1で決めた約束）

設計文書 [§1の①](../../docs/phase1-editor-design.md#-部品の境目) の6つの境目を、コードでどう書いたかの案内。A・B・C・Dの作業はここを入口にする。

| 境目 | ファイル | 中身を作る作業 |
| --- | --- | --- |
| 楽譜データ `Score` | `src/core/model/score.ts`（形）・`check.ts`（約束）・`tick.ts`（時間） | S1で完成 |
| 編集コマンド `Command` | `src/core/edit/commands.ts`（種類）・`apply.ts`（入口）・`handlers/a1〜a5.ts`（処理表）・`selection.ts`（選択の計算、A5） | A1〜A5 |
| 描画 `render` | `src/render/types.ts`（約束・位置の対応表 `HitMap`）・`score-render.ts`（B1）・`hit.ts`（対応表を引く道具）・`marks.ts`（選択・カーソル・再生位置の表示、B2） | B1・B2で完成 |
| 入力 `InputSource` | `src/input/types.ts`（POC-03の指の数値 `TOUCH` もここ）・`keyboard.ts`・`piano.tsx`（C2）・`touch.ts`・`touch-input.ts`（C1）・`pitch.ts` | C1・C2で完成 |
| 保存 `PhraseStore` | `src/storage/types.ts`・`local.ts`（端末内、S2で完成）。一覧・新規作成・複製は `src/library/phrases.ts`（D1） | Phase 2でクラウド同期に差し替え |
| 再生 `Player` | `src/audio/types.ts`・`player.ts`（S2）、時間計算 `src/core/timeline/timeline.ts`（POC-06の移植） | Phase 3 |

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
- Undo/Redo・選択・コピーはコマンドにしない（楽譜を変えないため。state側で扱う。下の「Undo/Redo・コピー・区間の選択」）。

## 分け直しの規則（設計文書§4.3）

`src/core/edit/renotate.ts`。編集は「鳴る音の列」の上で行い、`renotate` で正本に戻す。中身が変わった小節だけ書き直し、触っていない小節はMuseScoreから読んだ書き方を残す。

1. 小節線で必ず分けてタイでつなぐ
2. 拍のまとまり（4/4は2拍＋2拍、7/8は2＋2＋3など）の境目をまたぐ音は分ける。まとまりの頭から始まる音は分けない。4/4・3/4などで拍の頭から小節の終わりまで続く音も分けない
3. 4分（x/8は8分）より短い音が拍の頭をまたぐときは、拍の頭で分ける
4. 1つの音符（付点1つまで）で書けなければ長い順に分ける
5. 休符も同じ（タイなし）。小節全体の休みは全休符
6. 連符の音は分け直さない。正本の音符のまま鳴る音の列に入れ（`SoundingNote.fixed`）、そのまま戻す。連符の中の1音の入れ直し・削除、組ごとずらす挿入・削除はできるが、組の一部だけにかかる編集は断る（A2。`handlers/a1-core.ts` の `TUPLET`）。連符の音とのタイは `tieIn`・`tieOut` の印で持つ

POC-04の譜例X01〜X05（38小節）を全部この規則で書き直すと、MuseScoreの書き方と全小節で一致する（`test/unit/core/renotate.test.ts`）。

## 共通の検証データ

`test/fixtures/scores/X01〜X05.json`：POC-04のMuseScore譜例を新しい形に変換したもの。作り直すときは `node test/tools/poc04-to-score.mjs`。テストでは `test/unit/core/fixtures.ts` の `loadFixture` で読む。

## 最小の一本道（S2でつないだもの）

```
PCキー・仮の音名ボタン（input/keyboard.ts）
  → state/editor.ts（Zustand：今のフレーズ・カーソル・音価・保存状態・再生中か）
  → apply（note.enter：S2は上書きだけ。handlers/a1-enter.ts）
  → screens/ScoreView.tsx → render/score-render.ts（VexFlow）
  → 2秒止まったら storage/local.ts（IndexedDB）に保存
  → 再生ボタン → audio/player.ts（Tone.js）← core/timeline/timeline.ts
```

| ファイル | 中身 | 仕上げる作業 |
| --- | --- | --- |
| `screens/EditTab.tsx` | 編集タブの骨組み（上のバー・入力ツールバー・楽譜・画面鍵盤の場所）。**並べ方を書き換えるのはC3だけ**。ほかの作業は決まった `<section>` に部品を差し込む | C3 |
| `state/editor.ts` | 状態と操作（`open`・`close`・`rename`（D1）、`run`・`dispatch`・`save`・`togglePlay`、A5の `undo`・`redo`・`copy`・`paste`・`startRange`）。自動保存は `AUTOSAVE_MS`（2秒）。`close` は2秒を待たずに保存し、失敗したら閉じない | — |
| `core/edit/handlers/a1-enter.ts` | `note.enter` の上書き。楽譜の終わりで切る。挿入モード・連符の上は断る | A1 |
| `input/keyboard.ts` | MuseScore 4と同じ割り当て一式（ファイルの頭の表）。A5でShift＋←→・Ctrl＋V・区間のDeleteを足した | — |
| `input/pitch.ts` | 音名→音高（直前の音にいちばん近いオクターブ、調号の♯♭。前に音がなければト音記号はC4〜B4） | C2 |
| `render/score-render.ts` | 折り返し／一段表示・倍率・音部記号・調号・拍子・臨時記号・タイ（段頭の弧）・連符・前打音・奏法・コードネーム・スラー。位置の対応表も返す | — |
| `audio/player.ts` | ピアノで再生（BPM 120固定）。**iPadの決まり**：`play()` の最初の行で、何も待たずに `unlockAudio()`（音の出口を起こして無音を1つ鳴らす・`audioSession.type='playback'`で消音モードでも鳴らす）。Tone.jsはその後で読み込む。ボタンを押した流れの中で `play()` を呼ぶこと | Phase 3 |
| `public/samples/` | ピアノ音源22個（POC-06と同じ。`CREDITS.md`） | — |

再生まわりを変えたら、iPadで一度鳴らして確かめる（自動テストのブラウザーはSafariの決まりを再現できない。POC-14）。

## Undo/Redo・コピー・区間の選択（A5）

```
編集（run）が成功 → その前の楽譜と選択を past に積む（上限 HISTORY_LIMIT＝100）、future は空に
undo：past の最後に戻し、今を future へ　／　redo：その逆。戻すのも「楽譜の変更」なので自動保存が動く
```

- 履歴は楽譜をまるごと持つ（設計文書§2。16小節は数KBなので軽い。差分より間違いにくい）。フレーズを開き直すと空になる。
- コピー：`copyClip`（`handlers/a5-clip.ts`）で、選んだ区間（音を選んでいればその音の端から端）の鳴る音とコードを取り出し、state の `clip` に持つ。連符の組の一部だけにかかる区間は断る。
- 貼り付け：`clip.paste` コマンド。選択の頭に貼り、貼った区間を選んだ状態にする。区間の削除は `range.delete`。上書きは区間の中のコードも消す・貼る。挿入は今あるコードを動かさない（§8の5）。スラーはコピーしない。
- 区間の選び方：PCはShift＋←→（`selection.ts` の `extendBy`）とShift＋クリック（`select` の `extend: true`）。iPadは音を選んで下のシートの「ここから区間」（`startRange`）→ 次に選んだ音まで。
- 画面：上のバーの↶↷と、右パネル・下のシートの区間の操作は `screens/EditTools.tsx`。Inspector の中の部品は `editor`（store）を受け取り、`data-slot="note-tools"` に1行ずつ並べる。

## 簡易ライブラリと画面の切り替え（D1）

```
#/              一覧（screens/Library.tsx）── 新規作成・開く・複製・削除
#/phrase/<id>   編集タブ（screens/EditTab.tsx）── 「← 一覧」・ブラウザーの戻る → editor.close()（保存してから閉じる）
```

- 画面の切り替えは `src/library/route.ts`（URLの「#」の後ろ）。サーバーの設定はいらず、再読み込みで同じ画面に戻る。`App.tsx` が #の変化を見て `editor.open(id)`／`close()` を呼ぶ。
- 新規作成は `library/phrases.ts` の `createPhrase`。楽譜は `newScore` に `score.setClef`・`score.setPickup` の編集コマンドを当てて作る（編集画面と同じ規則）。最初の値は `DEFAULT_NEW`（4/4・ハ長調・ト音・弱起なし・4小節）。
- 一覧（`listPhrases`）は1件ずつ中身を確かめ、読めないものは理由（`problem`）つきで出す。開く・複製はできず、削除だけできる。
- フレーズ名は編集画面の上のバーで押して変える（`screens/TitleEditor.tsx`）。入力欄の中の文字キーは楽譜の入力に使われない。
- e2eで編集画面から始めるテストは `test/e2e/helpers.ts` の `newPhrase(page)` で新しいフレーズを作って入る。
