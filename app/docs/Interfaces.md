# 部品の境目（S1で決めた約束）

設計文書 [§1の①](../../docs/phase1-editor-design.md#-部品の境目) の6つの境目を、コードでどう書いたかの案内。A・B・C・Dの作業はここを入口にする。

| 境目 | ファイル | 中身を作る作業 |
| --- | --- | --- |
| 楽譜データ `Score` | `src/core/model/score.ts`（形）・`check.ts`（約束）・`tick.ts`（時間） | S1で完成 |
| 編集コマンド `Command` | `src/core/edit/commands.ts`（種類）・`apply.ts`（入口）・`handlers/a1〜a5.ts`（処理表）・`selection.ts`（選択の計算、A5） | A1〜A5 |
| 描画 `render` | `src/render/types.ts`（約束・位置の対応表 `HitMap`）・`score-render.ts`（B1）・`hit.ts`（対応表を引く道具）・`marks.ts`（選択・カーソル・再生位置の表示、B2） | B1・B2で完成 |
| 入力 `InputSource` | `src/input/types.ts`（POC-03の指の数値 `TOUCH` もここ）・`keyboard.ts`・`piano.tsx`（C2）・`touch.ts`・`touch-input.ts`（C1）・`pitch.ts` | C1・C2で完成 |
| 保存 `PhraseStore` | `src/storage/types.ts`（版2の約束、F0）・`migrate.ts`（読み替え）・`local.ts`（端末のDB）。一覧・新規作成・複製は `src/library/phrases.ts`（D1） | 同期の中身はF1・G1・G2（下の「Phase 2の境目」） |
| 再生 `Player` | `src/audio/types.ts`（Phase 3の項目はH0で全部決めた）・`player.ts`（S2）、時間計算 `src/core/timeline/timeline.ts`（POC-06の移植） | Phase 3のP1（下の「Phase 3の境目」） |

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
- 一覧（`listPhrases`）は要約の表（`heads`）だけを読む（Phase 2 F0）。読めないものは理由（`problem`）つきで出し、開く・複製はできず、ゴミ箱にだけ入れられる。新しい版のデータは「🔒 読むだけ」。
- フレーズ名は編集画面の上のバーで押して変える（`screens/TitleEditor.tsx`）。入力欄の中の文字キーは楽譜の入力に使われない。
- e2eで編集画面から始めるテストは `test/e2e/helpers.ts` の `newPhrase(page)` で新しいフレーズを作って入る。

## Phase 2の境目（F0で決めた約束）

設計文書 [Phase 2設計](../../docs/phase2-design.md) の§3・§4.4・§6.4・§7をコードにしたもの。波1・波2の作業（G1・L1・X1・G2・L2・X2）はここを入口にする。

### 保存データの形（版2）

| 項目 | 中身 |
| --- | --- |
| `schema` | 形の版番号。今は `SCHEMA = 2`（`storage/types.ts`） |
| `title`・`score`・`createdAt`・`updatedAt` | Phase 1のまま（登録日＝`createdAt`） |
| `meta` | 演奏者・出典曲・アルバム・スケール・技法・タグ・参考音源（URL・開始の秒・メモ）・コード進行。**コード進行（`progression`）は `save` のたびに楽譜から作り直す**（`core/chord/progression.ts`）。手で書いても上書きされる |
| `deleted` | ゴミ箱の印。中身は消さない |
| `sync` | 端末だけの同期の記録：`rev`（クラウドの版、未送信は0）・`dirty`（送信待ち）・`pendingOp`（送りかけの送信番号）・`conflict`。`save`・`trash`・`restore` は `dirty: true` にする。それ以外はF1・G1が書く |
| `origin`（任意） | X1から：MusicXMLから取り込んだときだけ。`kind: 'musicxml'`・ファイル名・元のパート名・書き出したソフト、移調楽器を実音にしたときは `transpose`（記譜→実音）と楽器の呼び名。X2の書き出しで元のパート名と「(in C)」に使う。項目を足しただけなので形の版は2のまま |

- 外側と `meta`・`sync` は **知らない項目を落とさない**（Zodの `looseObject`）。新しい版のアプリが足した項目は、古いアプリで保存し直しても残る。楽譜（`Score`）は今までどおり厳密（`strictObject`）。
- 見本：`test/fixtures/stored/v1.json`（Phase 1の形）・`v2.json`。

### 保存データの形を変えるとき（Phase 3以降も同じ）

1. `SCHEMA` を1つ上げ、`storage/types.ts` の形を変える。
2. `storage/migrate.ts` の `STEPS` に「前の版→新しい版」の1段を足す（読み替えはここの1か所だけ）。
3. `test/fixtures/stored/v<新しい版>.json` を足し、`test/unit/storage/helpers.ts` の `STORED_VERSIONS` に加える（「どの古い版を読んでも今の版になる」テストが自動で回る）。
4. 索引や表を足すときだけ、`storage/local.ts` の Dexie の版（`this.version(n)`）を上げる。項目を足すだけなら上げなくてよい。
5. クラウドの表の `schema` 列と、古いアプリからの上書きを断る関数（F1）も合わせる。

### 新しい版のデータ・壊れたデータ（§3.3の①②）

| データ | `migrate` の答え | 一覧 | 開くと |
| --- | --- | --- | --- |
| 知っている版 | `ok`（今の版に読み替え済み） | ふつう | 編集できる |
| 自分より新しい版 | `newer` | 「🔒 読むだけ（アプリを更新してください）」。複製・ゴミ箱はなし | 楽譜は見える（読める範囲で）。編集・名前変更・保存はしない（`editor.readOnly`）。帯に「再読み込みして更新」 |
| 壊れている | `broken`（理由つき） | 理由を出す。開く・複製はできず、ゴミ箱には入れられる | 「開けません（理由）」 |

`save`・`trash`・`restore` は、新しい版のデータには `ReadOnlyError` で断る（端末の守り。クラウドの守りはF1）。

### 端末のDB（`storage/local.ts`）

- 名前は `jpl-device`（`DEVICE_DB`）。Phase 1のDB（`jazz-phrase-lab`、`LEGACY_DB`）は **書き換えない**。最初に開いたときに中身を版2へ読み替えて写し、`meta` の表に `legacyImported` の印を付ける（2回目は写さない。写し済みのidは上書きしない）。ログイン後の本人ごとのDBへの引っ越し（F1）は、同じ写し方を使う。
- 表：`phrases`（1件の全部）・`heads`（一覧用の要約）・`outbox`（送信待ち、G1）・`conflicts`（競合の版、G2）・`meta`（印など）。`phrases` と `heads` は1回の書き込みで一緒に更新する。
- Dexieはトランザクションの中で投げたエラーを包み直すので、断るときは印を返して外で投げる（`save` の書き方）。

### 保存の窓口（`PhraseStore` 版2）

| 操作 | F0の中身 | 中身を書く作業 |
| --- | --- | --- |
| `heads()` | 要約を全部（ゴミ箱の中も、新しい順）。楽譜は読まない | L1（遅延描画・プレビュー。済み、下の「一覧とプレビュー」） |
| `get(id)` | `{ phrase, readOnly }`。壊れていれば `BrokenPhraseError` | — |
| `save(phrase)` | 検査→コード進行を作る→送信待ちで保存。保存したものを返す | G1（送信） |
| `trash(id)`・`restore(id)` | 削除の印を付ける・外す | L3（ゴミ箱の画面） |
| `subscribe(id か null, 関数)` | Dexieの `liveQuery`。同じタブ・**別のタブ**の書き込みで呼ぶ（自分の保存でも呼ばれる）。一覧は `null` で受けて読み直している | G2（編集画面が受け取る：§4.2） |
| `status()` | F1から：同期の部品の状態（`synced`・`pending`〈理由つき〉・`conflict`）。`sync/store.ts` の `withSync` が端末のDBの窓口に同期をかぶせる | G1（理由・次に送り直す時刻・「今すぐ送る」。済み） |
| `conflicts(id)`・`resolve(...)` | 空・「まだ作っていません」 | G2 |

### 開く・閉じるの順番（不具合7、§4.4）

- `editor.open(id)` は開くたびに通し番号を進め、読み終わったときに番号が変わっていたら結果を捨てる（`false` を返す）。`close()` も番号を進める。
- 前のフレーズの保存に失敗したら、`open`・`close` は閉じずに `false` を返し、理由と「もう一度保存」を出す。`App.tsx` はURLをそのフレーズに戻す（黙って捨てない）。

### 画面と差し込み口（各作業は自分のファイルだけを書く）

| URL・場所 | ファイル | 作業 |
| --- | --- | --- |
| 画面の登録 | `library/route.ts`・`App.tsx`（F0で全部登録済み。触らない） | — |
| 全画面の上：新しい版の帯 | `screens/UpdateBanner.tsx`（`App.tsx` に1行。決めた例外） | G1 |
| `?demo=5000`：試験用のDBで開く | `library/demo.ts`（`App.tsx` で切り替えとお知らせ） | L1 |
| `#/login` | `screens/settings/Login.tsx` | F1・L3 |
| `#/selftest` | `screens/settings/SelfTest.tsx` | F1 |
| `#/trash`・`#/settings` | `screens/settings/Trash.tsx`・`Settings.tsx` | L3 |
| `#/phrase/<id>/conflict` | `screens/conflict/Conflict.tsx` | G2 |
| 一覧の行 | `screens/library/PhraseList.tsx`（`Library.tsx` は store を渡す1行だけ足した） | L1 |
| 検索欄・絞り込み・並べ替え | `screens/library/SearchBox.tsx`（`onFilter` で結果を返す） | L2 |
| 「MusicXMLを読み込む」 | `screens/library/ImportButton.tsx` | X1 |
| 上のバー：同期の状態 | `screens/phrase/slots.tsx` の `SyncStatus` | F1 |
| 上のバー：情報（メタデータ） | 同 `InfoButton` | L2 |
| 上のバー：書き出し | 同 `ExportButton` | X2 |
| 競合の帯 | 同 `ConflictBanner` | G2 |

`screens/phrase/slots.tsx` の部品は、1つの作業が中身を大きく書くなら同じフォルダーに自分のファイル（例：`SyncStatus.tsx`）を作り、`slots.tsx` はそこから読み込む1行だけに直す。`EditTab.tsx`・`Library.tsx` はF0の後は書き換えない。

### クラウドと同期（F1で作ったもの）

- **クラウドの表と関数**：`app/supabase/schema.sql`（SupabaseのSQL Editorで実行。何度実行しても同じ）。表 `phrases`（`doc` に1件の中身〈同期の記録 `sync` を除く全部、知らない項目も〉・`schema`・`title`・`deleted`・`rev`〈版〉・`change_seq`〈変更の通し番号〉）、`phrase_conflicts`（競合の版）。関数 `jpl_push`・`jpl_pull`・`jpl_get`・`jpl_resolve`・`jpl_whoami`・`jpl_selftest_cleanup`。許可リストは本番用の `jpl_private.allowed_users`（POC-09のリストから写す）。
  - `jpl_push` は、保存されている `schema` より小さい版の中身を `{status:'outdated'}` で断る（設計§3.3の③）。競合の版も作らない。
  - 自己テストの行は中身の `"selftest": true` で見分け、ふつうの取り込み（`jpl_pull` の `p_selftest=false`）には出さない。
- **検証**：`npm run test:sql`（手元のPostgreSQL。`DATABASE_URL` で接続先を変えられる）。57項目と、わざと壊したSQL 13種を見抜くこと。GitHubの自動テストではPostgreSQLを横に立てて回す。
- **同期の部品**：`sync/remote.ts`（クラウドとの約束 `Remote`・送れない理由の分け方 `classify`・理由の言葉 `REASON_TEXT`）、`sync/engine.ts`（送る・取り込む。送りかけは `outbox` に中身ごと覚えて同じ送信番号で送り直す。送信待ちのフレーズは取り込みで上書きしない）、`sync/store.ts`（`withSync`：保存の後に送るよう知らせる）。
  - 送るときに「もとにした版」を付ける。保存（`local.save`）は端末のDBの同期の記録を使う（`mergeSync`）。ただし画面を開いた後に取り込みで版が変わっていたら（`sync.from === 'cloud'`）、画面の古い版をもとにする（送ると競合になり、黙って上書きしない）。
  - 時機：起動・タブに戻ったとき・通信が戻ったとき・保存の1秒後、それと画面が見えている間は30秒ごとに取り込む（裏のタブでは止める）。
  - 送り直し（G1）：失敗したら2秒→4秒→…→60秒（`backoff`）。成功・通信の復帰・上のバーの「今すぐ送る」で最初に戻す。ログイン切れ・未許可・アプリの更新が必要（`NO_AUTO_RETRY`）は、何度送っても同じなので自動では送り直さない。上のバーの理由は、送れたと分かるまで消さない。
  - 送りかけの競合の片付け（G1）：打っている途中に送った版が競合になり、続きを送ってまた競合になったら、古いほうの競合を `jpl_resolve` の `keep='current'` で自動で片付ける（`conflicts` の表に `retireOp` を覚えて、送り直しても同じ番号）。SQLは変えていない。
  - 中身が同じ競合の自動の片付け（G2）：送った版が競合になっても、保存日時以外がクラウドの今の版と同じなら（2台で同じ操作をしたときなど）、その競合の版は同じ仕組み（`retireOp`）で自動で片付ける。
  - 送り直しの後の読み直し（PR #43）：同じ送信番号で送り直して「採用済み」（`replay`）と返ったら、待っている間に別の端末が直したかもしれないので、そのフレーズ1件を `jpl_get` でクラウドから読み直す。読み直しも届かないことがあるので、端末のDBの `meta` の `recheck`（フレーズのidの一覧）に同じ書き込みで印を残し、読めるまで毎回の同期で試す。
  - 競合の採用（G2）：`PhraseStore.resolve` → `sync/engine.ts` の `resolve(競合のid, 'current' | 'other', 見ていた版)`。まず送って取り込み、つながっていて送信待ちがないときだけ `jpl_resolve` で選ぶ。見ている間に今の版が変わっていたら断る。今の版を作った端末名は同期の記録 `sync.by` に覚える。
  - 新しい版の知らせ（G1、§3.3の④）：組み立てのときに `build-info.json` を書き出し（`vite.config.ts`、`public/_headers` で毎回確かめる）、タブに戻ったときと新しい版のデータを取り込んだとき（`onNewer`）に `sync/app-version.ts` が比べる。違えば `UpdateBanner` の帯。「再読み込み」は編集中のフレーズを保存してから。
- **ログインとだれのDBか**：`auth/auth.ts`（Supabaseの接続、ログインの記録のキー `jpl-auth`、最後にログインした人 `jpl.lastUser`）、`auth/boot.ts`（起動のときに本人のDB `jpl-user-<id>` を開いて同期をつなぐ。初めて開くときは `jpl-device`〈F0〉と `jazz-phrase-lab`〈Phase 1〉から写し、全部を送信待ちにする。別の人がログインしたら許可を確かめて読み込み直す）。接続先は `auth/config.ts`（公開してよい値だけ）。
  - 一度もログインしていない端末は、どの画面を開いてもログイン画面（`App.tsx`）。
- **画面**：ログイン `screens/settings/Login.tsx`（最小版。L3で作り込む）、自己テスト `screens/settings/SelfTest.tsx`（12項目、結果をコピー）、上のバーの同期の状態 `screens/phrase/SyncStatus.tsx`。
- **2台の乱数試験**（G1）：`npm run test:sync`（`vitest.sync.config.ts`・`test/sync/random-sync.test.ts`）。手元のPostgreSQLの本番のSQLに2台をつなぎ、打つ・送る・通信が切れる・取り込むを乱数で500通り。わざと壊した部品5種（取り込みで上書き・新しい番号で送り直し・送信中の編集を送った扱い・古い競合を片付けない・送り直しの後に読み直さない〈PR #43〉）を見抜くこと。フレーズのidは乱数の種から作るので、同じ番号なら毎回同じ流れになり、落ちたら必ず再現できる（PR #43）。「二重送信」の判定は同じ端末が送った版に限る（G2）。GitHubの自動テストでも回る（約2分）。
- **画面の自動確認**：ふだんのテストは「前にログインした人がいて、ログインの記録はない」端末で始まる（`test/e2e/signed-in.json`。端末のDBは `jpl-user-00000000-0000-4000-8000-00000000000a`）。同期のテストは `test/e2e/fake-cloud.ts`：アプリがSupabaseへ送る通信を横取りし、手元のPostgreSQLの本番のSQLにつなぐ（作業者ごとに別のDB）。管理者のSQLは `cloud.query`（アプリの通信と混ざらないよう順番待ち）。

### 一覧とプレビュー（L1で作ったもの）

- **遅延描画**：`library/virtual.ts` の `visibleRange`。見えている行と上下6行だけを作る。行の高さは96pxにそろえる（高さの違う行を足すときはここを直す）。
- **プレビュー**：`library/preview.ts`。幅で2〜4小節（`previewMeasures`）、先頭を切り出して一段で描く（`headOfScore`。切り口に残る終わりのタイの印は外し、楽譜の約束を守る）。描いた絵は `PreviewCache` に「id＋更新日時＋明暗＋小節数」（`previewKey`）で覚える。描くのは1つずつ順番に、見えなくなった行は飛ばす。
- **行の同期の印**：「↑ 送信待ち」「⚠ 競合あり」「🔒 読むだけ」だけ（同期済みは出さない）。
- **試験データ**：URLに `?demo=5000` で、同期しない試験用のDB `jpl-demo`（`DEMO_DB`、最大 `DEMO_MAX` 件）に作って開く。本人のDB・クラウドには入らない。`?perf` の「一覧」（起動から一覧の行が出るまで、基準2秒）と合わせて使う。
- L2（検索・絞り込み・並べ替え）は `SearchBox.tsx` の `onFilter` で結果の並びを返し、`Library.tsx` がその結果を `PhraseList.tsx` に渡して描く（F0で配線済み）。

### MusicXML読込（X1で作ったもの）

- **入口は1つ**：`io/musicxml/import.ts` の `importMusicXml(ファイル名, バイト列)`。答えは「楽譜・名前・警告・`origin`」か「断る理由（J01〜J15）」のどちらか。途中までの楽譜は返さない。保存は `saveImported(store, 結果)`（名前は曲名、なければファイル名。曲名は「出典曲」にも入れる）。
- **中身**：`read.ts`（POC-04の読み込み）→ `concert.ts`（移調楽器を実音に。POC-05）→ `to-score.ts`（アプリの楽譜にして `parseScore` を通す）。断る理由は `reject.ts` の `ImportReject`。どれもPOCの規則を変えずに移したもの（POCの元のコードと61ファイルで結果が同じことを `test/unit/io/musicxml.test.ts` で確かめている）。
- **J15**（X1で足した）：ト音・ヘ音以外の音部記号、8va/8vb付きの音部記号、途中の音部記号の変更、楽譜の検査に通らない内容。
- **比較の道具**：`io/musicxml/compare.ts` の `extract`・`diff`・`silentDrops`（640項目）。X2の書き出しの往復試験はこれを使う。
- 画面：`screens/library/ImportButton.tsx`。読み込まなかった記号があるか実音にしたときだけ知らせの窓→「開く」、何もなければすぐ開く。

### 検索とメタデータ（L2で作ったもの）

- **情報（メタデータ）の画面**：`screens/phrase/InfoPanel.tsx`（`slots.tsx` の `InfoButton` は読み込みの1行）。演奏者・出典曲・アルバム・スケール・技法・タグ・参考音源。PCは右のパネル、iPadは下のシート。コード進行は楽譜から自動（表示だけ）。
  - 変更は欄を離れたときに保存し、Undoの対象にしない。`state/editor.ts` の `setMeta` で入れ、保存後の比べ方に `meta` も入れてある（保存中に情報を変えても消えない）。
- **参考音源の開始時刻**：`library/references.ts`（`parseStart`・`formatStart`・`openTarget`・`listenLabel`）。「1:23」「83」「1:02:03」「1分23秒」を受け付ける。YouTube（`isYouTube`）は `t=秒` を付け替え、ほかのサイトはURLのまま開く。http/https以外は開かない。
- **検索・絞り込み・並べ替え**：`library/search.ts`（画面なし）の `search(一覧, 条件)`・`facetValues`。部分一致・空白区切りはすべて含む・全角半角／大小は同じ（`fold`）・ひらがなとカタカナは区別。コードは種類で比べる（`chordKey`：Dm7＝D-7＝Dmi7、Cmaj7＝C△7）。絞り込みはタグ・演奏者・スケール・技法、並べ替えは更新日・登録日・名前・演奏者。条件は同じタブの間残す（sessionStorage）。画面は `screens/library/SearchBox.tsx`。
- 一覧の行に演奏者・タグ（3つまで）。`?demo=5000` の試験データにタグ・スケール・技法・コード進行が入る（前の試験DBは自動で作り直す）。

### 競合の見比べと外からの変更（G2で作ったもの）

- **外からの変更の取り込み**（`state/editor.ts`）：開いているフレーズの知らせ（`store.subscribe`）を受け取る。
  - 未保存の編集がない → 入れ替える。選んでいた音が残っていれば選んだまま。Undoの履歴は空にしてお知らせ。
  - 未保存の編集がある → 入れ替えない（保存して送ると競合になり、どちらも消えない）。
  - 文字の欄にカーソルがある間は待つ。中身が同じで同期の記録だけ変わったときは、記録だけ直して履歴は残す。
- **競合の帯**：`screens/phrase/ConflictBanner.tsx`。「⚠ 競合あり」と「見比べる」。競合中も編集できる。
- **見比べの画面**：`#/phrase/<id>/conflict`（`screens/conflict/Conflict.tsx`）。今の版と別の版の楽譜を並べる（PC・iPad横は左右、iPad縦は上下）。違う小節を番号で（`diff.ts` の `differentMeasures`）、名前・メタデータの違いを表で（`differentFields`）。競合の版が複数なら古い順に1つずつ。選ばなかった版もクラウドに残る。
- 競合の版の読み出しは `storage/local.ts` の `conflicts(id)`（片付いていないものを古い順に）。採用の中身は上の「クラウドと同期」。SQLは変えていない。

### MusicXML書き出し（X2で作ったもの）

- **入口は1つ**：`io/musicxml/export.ts` の `exportMusicXml(フレーズ, 'mxl' | 'musicxml')` → ファイル名・バイト列。中身は `write.ts`（`writeMusicXml`・`toMxl`。POC-04の書き出しを規則を変えずに移したもの）。
- **規則**：ファイル名は英数字（日本語などを含むと `phrase-YYYYMMDD-HHMM`、`exportBaseName`）。UTF-8を明記、曲名は `work-title`。パート名は取り込んだフレーズなら元のパート名、アプリで作ったものは空、実音にして取り込んだものは「(in C)」付き（`exportPartName`）。書き出しは実音のまま。複縦線はデータ（`barRight`）にあるときだけ。タグ・メモ・基準キー・分析用調性・連桁のまとめ方などアプリだけの情報は書かない。
- **画面**：`screens/phrase/ExportButton.tsx`（`slots.tsx` は1行）。`.mxl`（おすすめ）と `.musicxml`。画面に出ている今の楽譜（保存前の直しも含む）を書き出す。iPadは共有シート、それ以外はダウンロード。
- **往復の約束**：X01〜X05で「読込→書出→読込」の楽譜データが完全一致し、`compare.ts` の640項目も一致すること（除外なし）。

### 共通の道具の置き場所（同じものを別々に作らない）

作業の方針案には「使う共通の道具」の欄を入れる。新しく共通の道具を作ったら、この表に1行足す。

| 道具 | 場所 |
| --- | --- |
| 選択→位置（選んだものの頭・区間） | `core/edit/selection.ts` の `selectionStart`・`selectionSpan` |
| コードネームの文字（表示・検索の両方） | `render/chord-text.ts` の `chordText` |
| コードネームの読み取り（`Dm7`・`D-7` を同じ形に） | `core/chord/parse.ts` の `parseChord` |
| コード進行の文字（メタデータ・検索） | `core/chord/progression.ts` の `progressionOf` |
| 音名→音高（オクターブの決め方・調号） | `input/pitch.ts` |
| 拍子・小節の長さ・16小節の上限 | `core/model/tick.ts` |
| 楽譜の検査（外から来たデータは必ず通す） | `core/model/check.ts` の `parseScore` |
| 保存データの読み替え・版の判定 | `storage/migrate.ts` の `migrate`・`schemaOf` |
| 新しいフレーズの作成・複製 | `library/phrases.ts` の `createPhrase`・`duplicatePhrase` |
| MusicXMLの読み込み（外から来た楽譜はここを通す） | `io/musicxml/import.ts` の `importMusicXml` |
| MusicXML同士の比べ方（往復試験） | `io/musicxml/compare.ts` の `extract`・`diff` |
| 移調楽器→実音 | `io/musicxml/concert.ts`（音程の計算は `core/transpose` を使う、T1） |
| 楽譜の移調・キーの間の音程（Phase 3） | `core/transpose/index.ts` の `transposeScore`・`intervalBetween`・`intervalOfSemitones`・`referenceKeyOf`（T1） |
| 音名と音程の計算（音程を足す・調号を7個以内に・ダブル♯♭を簡単に・既定の綴り） | `core/transpose/spell.ts`（T1） |
| 音符の列の移調・臨時記号の表示の付け直し（アプリの楽譜とMusicXML読込の途中の形の両方） | `core/transpose/notes.ts` の `moveNotes`・`refreshAccidentals`（T1） |
| ファイルを保存させる（PCはダウンロード、iPadは共有シート） | `io/save-file.ts` の `useShareSheet`・`download`（K1でX2から切り出した） |
| 小節ごとに鳴らす予定（再生中の変更を次の小節から） | `core/timeline/schedule.ts` の `Schedule`（P1） |
| 再生の設定（端末ごと・フレーズごと、Phase 3） | `practice/settings.ts` の `loadPractice`・`savePractice`・`loadDefaults`・`saveDefaults`（中身はP2） |
| バックアップのファイル名・形（Phase 3） | `backup/format.ts` の `backupFileName`・`BackupFile`、書き出し `backup/export.ts`、読み込み・戻す `backup/restore.ts`（K1） |
| 版の表示の「試し用DB」 | `build-info.ts` の `dbLabel` |
| 楽譜の先頭の切り出し（プレビュー） | `library/preview.ts` の `headOfScore` |
| 長い一覧の見えている範囲 | `library/virtual.ts` の `visibleRange` |
| 送り直しの間隔・自動で送り直さない理由 | `sync/engine.ts` の `backoff`・`NO_AUTO_RETRY` |
| 新しい版のアプリの確認 | `sync/app-version.ts` の `checkForUpdate`・`onUpdate` |
| 検索の文字のそろえ方・コードの種類での比べ方 | `library/search.ts` の `fold`・`chordKey` |
| 参考音源の開始時刻・開き先 | `library/references.ts` の `parseStart`・`openTarget` |
| MusicXMLの書き出し（アプリから外へ出す楽譜はここを通す） | `io/musicxml/export.ts` の `exportMusicXml` |
| 2つの楽譜の違う小節・項目 | `screens/conflict/diff.ts` の `differentMeasures`・`differentFields` |
| 日時の表示（日本時間） | `screens/library/PhraseList.tsx` の `when`（2か所目で使うときに共通の場所へ移す） |

### 練習の記録を後から足すときの規則（§3.6）

- 練習の記録（再生した・12キー練習をした・◯△×の自己評価など）は、**フレーズの1件（`phrases`）の中に書かない**。書き換えのたびに版が上がり、PCとiPadで練習しただけで競合になるため。
- 別の表に「起きたことを足していくだけ」の形で持つ（例：`practice_events`：id・フレーズのid・日時・種類・値・キー・BPM・時間・端末）。同期は送るだけ・取り込むだけで、版番号の仕組みはいらない。文字の入力はさせない前提。
- Phase 2では作らない（Phase 3の再生・Phase 5の12キー練習で足す）。

### テスト（Phase 2で常設にしたもの）

- **編集の芯への乱数テスト**：`test/unit/core/fuzz.test.ts`。27種類すべてのコマンドを空の楽譜とX01〜X05に約2万手（約4秒）。例外・約束破り・元の楽譜の書き換え・理由のない断りがないこと。F0で見つけた小さな食い違い2件（音を選んだ選択が分け直しの後に消えた音を指すことがある／楽譜の終わりで挿入するとカーソルが終わりより後ろになる）は、楽譜は壊れないので数えるだけにしてある。
- **WebKit（Safariのエンジン）**：`PW_WEBKIT=1` のときだけ、iPad横の大きさ（`webkit-ipad-landscape`）で全部の画面テストを回す。GitHubの自動テストでは毎回回る。Claudeの作業場所には入れられないので、WebKitだけで落ちたらGitHubの結果を見て直す。WebKitで回さないもの（理由はテストの中に書いた）：指の操作のまね（CDPはChromiumだけ：`touch*.spec.ts`）、音源の再生（Linuxの自動テストのWebKitでは鳴らない）、速さの基準（仮想マシンのWebKitはiPadの目安にならない）、コード欄の記号・根音ボタンのタップ（デスクトップ版WebKitではタップのclickが届かない。実機では確認済み）。これらはChromiumと実機のiPadで確かめる。
- **同期の乱数試験**：`npm run test:sync`（上の「クラウドと同期」）。
- **波1の画面テスト**：`test/e2e/phase2-l1.spec.ts`（5,000件の一覧）・`phase2-x1.spec.ts`（読み込み）・`phase2-g1.spec.ts`（送り直し・30秒の見回り・新しい版の帯）。単体は `test/unit/library/l1.test.ts`・`test/unit/io/musicxml.test.ts`。
- **MuseScore 3で開けるか**（X2）：`npm run test:musescore`（`vitest.musescore.config.ts`・`test/musescore/x2-musescore.test.ts`）。Ubuntuの `musescore3`（3.2.3）で、7通り×2形式を開いてPNGにでき、MuseScore 3が保存し直したものを読むと同じ楽譜であること。MuseScore 3.2.3はコードの表示文字（sus4の「4」など）を一部書かないので、元のファイルをMuseScore 3に通したものと比べる。`REQUIRE_MUSESCORE=1` のとき（GitHubの自動テスト）は飛ばさない。
- **波2の画面テスト**：`test/e2e/phase2-l2.spec.ts`（情報・検索、5,000件の検索の速さ）・`phase2-g2.spec.ts`（2つのブラウザーで競合→見比べ→採用、通信は `context.route` で切る）・`phase2-x2.spec.ts`（書き出し）。単体は `test/unit/library/l2.test.ts`・`test/unit/sync/engine-g2.test.ts`・`test/unit/io/musicxml-export.test.ts`。
- **保存**：`test/unit/storage/`（読み替え・端末のDB・引っ越し・読むだけ・別のタブの知らせ）、`test/unit/state/editor.test.ts`（開く・閉じるの順番と失敗）、`test/e2e/phase2-f0.spec.ts`（画面のURL・読むだけ・別のタブ）。


## Phase 3の境目（H0で決めた約束）

設計文書 [Phase 3設計](../../docs/phase3-design.md) の§2〜§7をコードにしたもの。波1（P1・T1・K1）・波2（P2・T2）の作業はここを入口にする。波の途中では、このファイルと `docs/progress.md` を触らない（波の終わりに1本でまとめる）。

### 試し版と本番のSupabase（§6）

| 組み立て | つながる先 | どこで決まるか |
| --- | --- | --- |
| `JPL_DB=prod npm run build`（GitHubでmainから本番を公開するときだけ） | 本番 `jazz-phrase-lab` | `src/auth/db-target.ts` の `resolveDbTarget`・`vite.config.ts` |
| それ以外（PRの試し版・`npm run dev`・自動テスト） | 試し用 `jpl-test` | 同上。書き間違い（`production` など）は組み立てを止める |

- 接続先の値は `src/auth/config.ts` の `SUPABASE_TARGETS`（どちらも公開してよいURLとpublishable keyだけ）。画面の版の表示に、試し用なら「・試し用DB」と出る（`build-info.ts` の `dbLabel`、`build-info.json` の `db`）。
- GitHubの流れ（`app-ci.yml`）：まず試し用で組み立てて全部のテストを回し、mainのときだけ、その後で本番用に組み立て直して公開する（`build-info.json` の `db` が `prod` か確かめる）。テストが本番のSupabaseを触ることはない。
- 試し用のSupabaseの作り方・休止からの戻し方は `app/docs/H0_Setup.md`。

### 画面と差し込み口（各作業は自分のファイルだけを書く）

| URL・場所 | ファイル | 作業 |
| --- | --- | --- |
| `#/phrase/<id>/practice` | `library/route.ts`（`practice`）・`App.tsx`（H0で登録済み。触らない） | — |
| 上のバーの「編集｜練習」 | `screens/phrase/PhraseTabs.tsx`（`EditTab.tsx` に1行足した。決めた例外） | — |
| 練習タブの枠（楽譜は見るだけ、PCは右のパネル・iPadは楽譜の下） | `screens/practice/PracticeTab.tsx`（H0の後は書き換えない） | — |
| 練習タブ：再生の操作 | `screens/practice/slots.tsx` の `PlayControls`（`PlayControls.tsx`） | P2 |
| 練習タブ：移調の操作 | 同 `TransposeControls`（`TransposeControls.tsx`） | T2 |
| 設定：既定の練習設定 | `screens/settings/PracticeDefaults.tsx` | P2 |
| 設定：バックアップ・復元 | `screens/settings/Backup.tsx` | K1 |

- 編集タブと練習タブは同じフレーズを開いたまま切り替える（`App.tsx` の `id` は両方のURLで同じ）。編集の状態 `state/editor.ts` は共通なので、タブを切り替えても未保存の編集を失わない。
- 画面（タブ）が変わったら再生を止める（`App.tsx`、AT-22）。
- 練習タブの部品が受け取るもの（`PracticeSlotProps`）：`editor`（編集の状態）・`phrases`（保存の窓口）・`player`（再生）。

### 約束（型）と中身を書く作業

| 約束 | ファイル | 中身 |
| --- | --- | --- |
| 再生の設定 `PlayOptions`（BPM・Swingの比率・メトロノーム・カウントイン・ループ・音色の切り替え）、再生中の変更 `update`（次の小節の頭から）、始まり・終わりの知らせ `onSession`（Phase 5の練習の記録の差し込み口） | `audio/types.ts` | P1が `audio/player.ts` に書く（H0は `onSession` の最小と、何もしない `update`） |
| 端末ごとの再生の設定 `PracticeSettings`・既定値 `DEFAULT_PRACTICE`（BPM 120・Even・メトロノームあり・カウントイン1小節・ループなし）・覚える場所 `jpl.practice.v1`（直近500件） | `practice/settings.ts` | P2（H0は既定値を返すだけ。覚える関数は「まだ作っていません」と投げる） |
| 移調の芯 `transposeScore`・`intervalBetween`・`intervalOfSemitones`・`referenceKeyOf`、音程 `Interval`（音名の文字の数と半音の数） | `core/transpose/index.ts`・`types.ts` | T1（H0は「まだ作っていません」と投げる） |
| 上書きの移調コマンド `score.transpose`（`interval`・`octave`・手直しした綴り `respell`） | `core/edit/commands.ts`（`T2_COMMANDS`）・`handlers/t2.ts` | T2（H0は「まだ作っていません」と断る） |
| バックアップのファイル `BackupFile`（`format: 1`、同期の記録を除いたフレーズ）・戻す前の件数 `RestorePlan`・読めなかった理由 `BackupReadError`・ファイル名 `backupFileName` | `backup/format.ts` | K1 |

### テスト（H0で足したもの）

- 単体：`test/unit/phase3-h0.test.ts`（接続先の切り替え・練習タブのURL・既定の再生設定・ファイル名・`score.transpose` の担当）。編集の乱数テストに `score.transpose` を足した。
- 画面：`test/e2e/phase3-h0.spec.ts`（編集｜練習の切り替えで未保存の音が残る・練習タブは見るだけ・再読み込み・設定の枠・「試し用DB」の表示）。

## Phase 3 波1で作ったもの（P1・T1・K1）

H0の約束（上の「Phase 3の境目」）の中身。波2（P2・T2）はここを使う。

### 再生（P1、設計§3）

- **予定係** `core/timeline/schedule.ts` の `Schedule`：カウントイン→1小節ずつ→ループなら頭へ、の順に「鳴らす予定」を作る。BPM・Swing・メトロノームの変更（`LiveChange`）は次の小節の頭から、ループ区間の変更は次の繰り返しから。小節をまたぐ長い音は鳴り始めた小節の速さのまま。
- **プレーヤー** `audio/player.ts`：予定を0.2秒先まで音源に渡すだけ。音源は `AudioEngine`（本物は `ToneEngine`）で、テストでは偽の音源に差し替える。`Player.update` は予定係に渡す。音色の直し（`PlayOptions.tone`：余韻・強弱の揺れ±2 dB）は既定オフ。
- `core/timeline/timeline.ts` に `secAt`（Tick→秒）と `repeat`（ループのつなぎ目）を足した。POC-06の照合はそのまま。
- 測定：URLに `?audiocheck` のときだけ `audio/check.ts`（音の間隔の測定）を読み込む（`main.tsx`）。`?perf` に「再生開始」を記録（`perf.ts`、画面の表示はE5）。実時間の測定は手元で `JPL_REALTIME=1`（WebKitでは起動できないのでCIは速回しだけ）。
- P2が書くもの：練習タブの `PlayControls.tsx` から `player.play(score, options)`・`player.update(...)` を呼ぶ。設定の保存は `practice/settings.ts`。

### 移調（T1、設計§4.1）

- `core/transpose/index.ts`：`transposeScore`（正本は変えない・音符のidは同じ・楽譜に書けない高さは断る）、`intervalBetween`（増4度・減5度は上へ）、`intervalOfSemitones`、`referenceKeyOf`（基準キーが未設定なら、最初の調号の長調を `fromSignature: true` で返す）。`transposeScore` は、未設定の基準キーは未設定のまま、設定済みなら同じ音程で動かす。
- 知らせ `TransposeNotice`：分析用調性が遠い・加線4本以上・`key-respelled`（調号を異名同音に直した区間、T1で追加）。
- `spell.ts`・`notes.ts` は MusicXML読込（`io/musicxml/concert.ts`）と共用。読込の結果はT1の前と同じ。
- 移調は常に正本から計算する（行きでダブル♯・ダブル♭を簡単にした音は、戻しても元の綴りに戻らないことがあるため）。
- T2が書くもの：`score.transpose` の処理（`core/edit/handlers/t2.ts`）で `transposeScore` を呼ぶ、練習タブの `TransposeControls.tsx`。

### バックアップ・復元（K1、設計§5）

- 書き出し `backup/export.ts`：`buildBackup`（全フレーズ、ゴミ箱も。同期の記録・競合の版は入れない。競合の件数を返す）・`backupText`・最後に書き出した日 `markBackedUp`・`lastBackupAt`（端末のDBの meta 表、端末ごと）。
- 戻す `backup/restore.ts`：`readBackup`（壊れた・別の・新しい形のファイルは理由 `BackupReadError`）→ `planRestore`（`RestorePlan`：足す・飛ばす・別名で足す・新しい形で戻さない・読めない1件 `broken`）→ `applyRestore`（端末のDBへ1回の書き込みでまとめて。別名は「（復元）」）。同じ中身は `sameContent`（タイトル・楽譜・メタデータで比べる）。
- 画面 `screens/settings/Backup.tsx`：戻す前に同期を1回試し、送れていない変更・競合があれば戻さない。iPadは共有シートを押した流れの中で開くため「用意」→「ファイルに保存」の2回押し。
- 保存の道具は `io/save-file.ts`（X2の書き出しと共用）。

### テスト（波1で足したもの）

- 単体：`test/unit/core/schedule.test.ts`（予定係、POC-06の時間計算と同じ・途中の変更・感度3種）・`test/unit/audio/player.test.ts`（偽の音源でAT-22）・`test/unit/core/transpose.test.ts`（POC-05と11フレーズ×15キーで一致・往復・感度）・`test/unit/backup/k1.test.ts`。
- 画面：`test/e2e/phase3-p1.spec.ts`（速回しで間隔の誤差・再生開始）・`phase3-k1.spec.ts`（書き出し→戻す→クラウドまで、壊れたファイル、iPadの2回押し）。
- CI（#53・#54）：画面の自動確認は3台に分けて同時に回し、WebKitは別の1台（下書きPRでは休み、レビュー可にしたときとmainで回る）。組み立ては全部通った後だけ。

## Phase 3 波2で作ったもの（P2・T2）とE5で足したもの

H0の約束と波1の中身の上に載る、練習タブの画面。Phase 4以降で練習タブに何かを足すときは、ここを入口にする。

### 練習タブの状態（P2、T2と共有）

- `practice/session.ts`（zustand）：`practiceSession`・`usePracticeSession`。開いているフレーズの `phraseId`・練習の設定 `settings`・一時移調した楽譜 `view`・タップで選んだ音 `picked`。書き換えは `setSettings`（端末に覚える）・`setView`・`pick(id | null)`。
- `screens/practice/PracticeTab.tsx` は決めた例外として2か所だけ変えた：楽譜は `view ?? 正本` を描く、音のタップ（`pointerdown`）で `pick`。見るだけのまま（音は変えない）。

### 再生の画面（P2、設計§2・§3）

| 場所 | ファイル | 中身 |
| --- | --- | --- |
| 設定の中身 | `practice/settings.ts` | フレーズごとの「最後に使った設定」（`jpl.practice.v1`、直近500件）と既定の練習設定（`jpl.practiceDefaults.v1`）。壊れた値・範囲外は既定に直し、使えない端末でも投げない |
| 設定→再生の読み替え | `practice/play.ts` | `playOptions(score, settings, 'practice' \| 'edit')`（編集タブはBPM・Swing・メトロノームだけ）・`loopRange`・`rangeFromSelection`（編集タブで選んだ区間→小節）・拍の単位の名前 |
| 練習タブの再生の操作 | `screens/practice/PlayControls.tsx`・`fields.tsx`・`practice.css` | BPM・Even／Swing・メトロノーム・カウントイン・ループ。鳴らしたままの変更は `player.update`（次の小節の頭から）、カウントインは次の再生から、一時移調が変わったら止める |
| 再生ボタン | `screens/practice/PlayButton.tsx` | 編集タブと練習タブで共通。`editor.togglePlay({ score, options })`（`state/editor.ts`、省略なら今までどおり） |
| 既定の練習設定 | `screens/settings/PracticeDefaults.tsx` | 設定画面の欄 |

### 移調の画面と保存（T2、設計§4.2〜4.5）

| 場所 | ファイル | 中身 |
| --- | --- | --- |
| 画面を持たない計算 | `practice/transpose-view.ts` | 設定→練習タブの楽譜（常に正本から）、移調先のキー一覧（基準キーと同じ長短の15キー）、上書きのコマンド、一時の綴り直しの候補、知らせの文、別名保存（名前の候補「元の名前（B♭）」、メタデータ・タグ・参考音源を写す） |
| 移調の欄 | `screens/practice/TransposeControls.tsx`・`transpose.css` | 基準キー（`score.setReferenceKey`）・移調先キー／半音／オクターブ・「元のキー」・綴り直し・上書き・別名保存→「開く」 |
| 上書きのコマンド | `core/edit/handlers/t2.ts` | `score.transpose` の中身（`transposeScore` を呼ぶ。書けない移調は断る）。Undoできる |

### E5で足したもの

- 速さの表示：`?perf` の右下に「再生開始」（NFR-P07、音源の準備後の数字で比べる）と「移調」（NFR-P06）を出す（`screens/PerfMeter.tsx`。記録は波1・2の `perf.ts`）。
- 音色の聴き比べ：URLの `?tone=all|release|dynamics|off` で音色の直しを切り替える（`audio/tone-flag.ts` の `toneFromUrl`、`App.tsx` から `TonePlayer` の既定 `tone` へ）。付けなければ `DEFAULT_TONE`（E5の聴き比べで「余韻＋強弱」に決めた）。再生の指定 `PlayOptions.tone` があればそちらが勝つ。
- 再生位置の線（`screens/ScoreView.tsx` の `playhead`）に、いまのTickを `data-at` で付けた（画面テストAT-17が鳴っている音と照らすため）。

### テスト（波2・E5で足したもの）

- 単体：`test/unit/practice/`（設定の読み書き・500件・壊れた値・読み替え・区間、`t2.test.ts` の12キー・AT-32・綴り直し・上書き・別名保存）、`test/unit/audio/tone-flag.test.ts`。
- 画面：`test/e2e/phase3-p2.spec.ts`・`phase3-t2.spec.ts`、受入の通し `phase3-acceptance.spec.ts`（作る→同期→移調→鳴らす→別名保存→書き出し→もう1台→バックアップ、AT-17・AT-29、速さ）。

## Phase 4で作ったもの（デザインの決まり、V1〜V5・E6）

Phase 4は見た目だけを変え、保存データの形・編集コマンド・同期は変えていない。新しい画面（アナライズ・トレーニングなど）を作るときは、決まり `app/docs/Design.md` と下の部品を使う。

| 場所 | ファイル | 中身 |
| --- | --- | --- |
| 値の正本 | `src/ui/tokens.ts` | 色 `COLORS.light`／`COLORS.dark`（地・面・文字・線・強調・危険・楽譜の紙とインク・選択・再生位置など）、`FONT`・`SPACE`・`RADIUS`・`TOUCH`（44）、`contrast`（コントラスト比）、`withAlpha` |
| CSSの変数 | `src/ui/tokens.css` | `var(--color-…)`・`--font-…`・`--space-…`・`--radius-…`・`--touch`。`tokens.ts` と同じ値（単体テストで照らす）。いままでの6つの名前（`--bg` など）はE6で消した |
| アイコン | `src/ui/Icon.tsx` | `<Icon name="play" />`。Tabler Icons（MIT）から使うものだけを取り込む。足すときはこのファイルに1行。アイコンだけのボタンにはボタンの側に `aria-label` と `title` |
| 共通の形 | `src/styles.css` | ボタン・入力欄・カード・下のシート・一覧の行（V2） |
| ボタンの形のリンク | `.link-button`（`screens/settings/settings.css`） | 戻る・ゴミ箱・設定・ログインのリンクを44pxのボタンの形に（V3、E6で上のバーと設定の「ログイン」にも） |
| 楽譜の印 | `render/marks.ts`・`render/score-render.ts` | 色は `COLORS` から。選択＝3pxの枠＋薄い塗り、区間＝帯＋下線、カーソル＝I字、再生位置＝線＋下向きの三角（V5） |
| 編集タブの形 | `screens/edit-tab.css` | つながった切り替え・ツールバーの区切り線・上のバーのまとまり（V4）。拡大鏡はマウスでも pointer capture（`input/touch-input.ts`） |

### テスト（Phase 4で足したもの）

- 単体：`test/unit/ui/tokens.test.ts`（コントラスト比・`tokens.css` と `tokens.ts` の一致）・`icon.test.tsx`・`v3-screens`・`v4-edit-style`・`v5-colors`（担当ファイルの直書き）、**E6** `phase4-acceptance.test.ts`（`src/` の全部で、色の直書きは正本と例外2つだけ・旧6色名0）。
- 画面：`test/e2e/phase4-v3`・`phase4-v4`・`phase4-v5`、**E6** `phase4-acceptance.spec.ts`（iPad横・縦で主な画面の押せる部品が全部44px以上）。
- 写真：`npm run shots`（`test/visual/`、20場面×PC・iPad横・iPad縦×ライト・ダーク。CIでは回さない）。

## Phase 5の境目（Q0で決めた約束）

設計文書 [Phase 5設計](../../docs/phase5-design.md) の§1（データの形）と§8.2（差し込み口）をコードにしたもの。波1（R1・O1・D1）から後の作業はここを入口にする。波の途中では、このファイルと `docs/progress.md` を触らない（波の終わりに1本でまとめる）。形（型）を変えたくなったら、そのスレッドがコーディネーターに知らせる。

### 保存データに足した任意の2項目（同期する、版は2のまま）

| 項目 | 形（`storage/types.ts`） | 中身を書く作業 |
| --- | --- | --- |
| `meta.mastery` | `Mastery`：キーは主音のピッチクラスを文字にしたもの `"0"`〜`"11"`（Cが0。`PITCH_CLASSES`）、値は `learning`／`mastered`。書いていないキーは未習得 | M1 |
| `meta.collections` | `CollectionEntry[]`：`{ name（空でない）, order（小数も可。小さい順） }`。1つのフレーズが複数のコレクションに入れる。コレクションの表は作らない | C1 |

- どちらもなくてよい（`emptyMeta()` には入れない）。今の本番の版のアプリも、知らない項目を落とさずに持ち運ぶ（`looseObject`）。一覧用の要約 `heads` の `meta` にもそのまま入るので、一覧・検索は楽譜を読まずに使える。
- 値の形を破ったデータは「壊れている」扱いになる。M1・C1は、保存の前に `Meta` の検査を通る値だけを書く。

### 端末だけに置くもの（同期しない）

| もの | ファイル | 中身を書く作業 |
| --- | --- | --- |
| 練習の記録 1行 `PracticeEvent`（id・フレーズのid・始めた日時・秒・`play`／`twelve`・キー0〜11・BPM・回数・最後まで鳴ったか・端末の名前） | `practice/events.ts` | M2 |
| 表 `practice_events`（索引：`id`・`phraseId`・`startedAt`）。端末のDBの版を1→2に上げた（今ある表・行はそのまま。版1の古いアプリが開いても読める） | `storage/local.ts` の `DeviceDb` | M2（足すだけ。直さない・消さない） |
| 12キー練習の設定 `TwelveSetting`（`PracticeSettings.twelve`、フレーズごと・端末ごと）。既定 `DEFAULT_TWELVE`：オフ・4度圏・開始は基準キー（`start: null`）・任意の順は半音上がる順・各キー2回（1〜8）・カウントインは最初だけ・終わったら止める | `practice/settings.ts` | R1・R2 |
| オクターブの決め方 `TransposeSetting.octaveMode`（`manual`／`auto`） | 同上 | O1 |
| 音域 `RangeSetting`（実音のMIDIの番号、C4＝60）。端末に1つ `jpl.range.v1`、既定 `DEFAULT_RANGE` は E2〜B♭4（40〜70）。`loadRange`・`saveRange`・`normalizeRange`（逆なら入れ替え・鍵盤21〜108の外は端へ） | 同上 | O1 |

- `twelve` と `octaveMode` は任意の項目（今までに覚えた設定にはない）。読むときは必ず `twelveOf(settings)`・`octaveModeOf(settings.transpose)` を使う（既定を補い、壊れた値は項目ごとに既定へ戻す）。覚える場所 `jpl.practice.v1` はそのまま。

### バックアップ（形式2の型）

- `backup/format.ts`：`BACKUP_FORMAT_V2 = 2`、`BackupFile` に `settings?: BackupSettings`（既定の練習設定・音域・テーマ。ログインの情報・端末の名前は入れない）と `practiceEvents?: PracticeEvent[]`。
- 書き出す形式（`BACKUP_FORMAT`）はQ0では1のままにし（中身の足りない形式2のファイルを作らないため。Q0の判断A）、**B2で2に上げた**。形式1のファイルも今までどおり戻せる。

### 画面と差し込み口（各作業は自分のファイルだけを書く）

中身が入るまでは、どの差し込み口も画面に何も出さない（本番に押しても何も起きない枠を見せない。Q0の判断B）。

| URL・場所 | ファイル | 作業 |
| --- | --- | --- |
| 練習タブ：12キー（再生の操作の下） | `screens/practice/slots.tsx` の `TwelveControls`（`TwelveControls.tsx`） | R2 |
| 練習タブ：習熟度 | 同 `MasteryControls`（`MasteryControls.tsx`） | M1 |
| 練習タブの枠 | `screens/practice/PracticeTab.tsx`（Q0で2つ足した。Q0の後は書き換えない） | — |
| 一覧の上の切り替え「すべて｜コレクション｜まとめて見る」 | `screens/library/slots.tsx` の `LibraryViewSwitch`（`Library.tsx` が `view` を持つ。`all` のときだけ検索欄と一覧） | C1 |
| コレクションの画面 | 同 `CollectionsView`（`view === 'collections'` のとき一覧の代わりに出る） | C1 |
| まとめて見る | 同 `GroupsView`（`view === 'groups'`） | C2 |
| 一覧の各行の小さな表示（「習得済み 5/12」） | 同 `RowBadges`（`PhraseList.tsx` の行の演奏者・タグの後） | M1 |
| 印刷用ページ `#/print?ids=a,b` | `library/route.ts`（`{ name: 'print', ids, opts }`。ids 以外の項目は `opts` に入る）・`App.tsx`（登録済み。触らない）・`screens/print/PrintPage.tsx`（中身はD1。下の「PDF（D1）」） | D1 |

- `slots.tsx` の部品は、中身を別のファイルに分けてもよい（`TwelveControls.tsx` と同じ形）。そのときは `slots.tsx` の1行を差し替える。
- 一覧の `slots.tsx` は、波2でM1（`RowBadges`）とC1（`LibraryViewSwitch`・`CollectionsView`）が両方触る。それぞれ別のファイルに中身を書き、`slots.tsx` は自分の行だけを差し替える。マージはC1→M1の順。

### 12キーの芯（R1、設計§2.2）

- `practice/twelve.ts`：キーの並び `keyOrder`（半音上・半音下・4度圏・5度圏・ランダム〈種を渡せる〉・任意の順）、1キー×1反復の「セグメント」の列 `TwelveRun`（予定係に渡す口 `SegmentSource`）。移調は1キーずつ先回り（最初のキーだけその場で、次のキーは今のキーを予定に入れた直後に裏で用意）。
- R2が使う口：`twelveRun(score, settings, { scoreFor })`（`scoreFor` でオクターブの自動調整〈O1〉を入れる）、`twelvePlayOptions(score, settings, run)`（ループの小節範囲があればその範囲を各キーで、なければ全体）、`TwelveRun.segment(i)`（「4/12 E♭（2回目）」の表示と練習の記録〈M2〉に使う中身 `TwelveSegment`）。
- `core/timeline/schedule.ts`：`segments` を受け取り、前のセグメントの最後の小節の次の小節の頭で次を途切れずに始める（カウントインがあればその分後ろ）。`segmentAt(time)`。
- `audio/types.ts`・`player.ts`：`PlayOptions.segments` と `Player.onSegment(listener)`（いま耳に届いているセグメントの番号、止まったら null）。テストの偽の Player にも `onSegment` がある。
- テスト：`test/unit/core/schedule-segments.test.ts`・`test/unit/practice/twelve.test.ts`。

### 音域の自動調整（O1、設計§3）

- `core/transpose/range.ts`：`chooseOctave(midis, center, range)`（候補 `AUTO_OCTAVES` は −2〜＋2。全部が音域に収まり、元の真ん中の高さ `centerOf(score)` に一番近いもの、同じ近さなら低い方。収まらなければはみ出しの合計が一番少ないものと知らせ `RangeNotice`）、`pitchesOf`・`spanOf`・`midiName`。12キー練習（R2）は `twelveRun` の `scoreFor` でここを使う。
- `practice/transpose-view.ts`：`transposeView(score, setting, respell, range)` の第4引数に音域を渡すと、オクターブが自動（`octaveModeOf(setting) === 'auto'`）のときに音域から選び、使ったオクターブを返す。上書きのコマンドは使ったオクターブで書く。
- 画面：練習タブのオクターブの「手動｜自動」（`TransposeControls.tsx`）、設定画面の音域 `screens/settings/PitchRange.tsx`（`loadRange`・`saveRange`）。
- テスト：`test/unit/practice/o1.test.ts`、`test/e2e/phase5-o1.spec.ts`。

### 低い音域をヘ音記号で見せる（作業表外の追加、2026-12-10）

- `practice/transpose-view.ts`：`displayClef(score)`。ト音記号の楽譜で、高さ（`centerOf`）が `BASS_CLEF_BELOW`（C4＝60）より低ければ `bass`。`transposeView` が移調・オクターブを動かした楽譜にだけ使う（移調していないときは元の記号）。練習タブの楽譜・再生・「移調した楽譜でPDF」は同じ楽譜なので、みな同じ記号になる。
- 正本の記号は変えない：上書き `score.transpose` は記号を持たない、別名保存 `saveTransposedCopy` は元のフレーズの記号に戻して保存する。ヘ音→ト音（高い側）はしない。
- 加線4本以上の知らせ `ledgerNotices(score)`（`core/transpose`）は楽譜の記号で数える。ヘ音記号で見せるときは数え直す。
- 試験の目印：楽譜のSVGの `data-clef`、印刷のフレーズの `data-clef`。テスト：`test/unit/practice/bass-clef.test.ts`、`test/e2e/bass-clef.spec.ts`。

### PDF（D1、設計§6）

- 入口：編集タブの「書き出し」→「PDFにする」（`screens/phrase/ExportButton.tsx`。保存してから開く）、練習タブの「移調した楽譜でPDF」（`TransposeControls.tsx`。`opts.view=practice` で練習タブの今の楽譜 `practiceSession.view` を使う）、一覧の「選ぶ」（C1で「選んでPDF」から改名。帯に「PDFにする」と「コレクションに入れる」。`Library.tsx`・`PhraseList.tsx` の `picked`・`onPick`。押した順）。**コレクションから（C1）は `go({ name: 'print', ids, opts: {} })` を呼ぶだけ**。`opts.from` に戻る先（`#/phrase/…`）を入れると「戻る」でそこへ帰る。
- 読み込み `print/load.ts`（ないid・ゴミ箱の中は飛ばして理由を出す）、段ごとの絵 `print/rows.ts`（部品を一番近い段に振り分け、段ごとに別のSVG。コードネームの文字は塗りだけ）、大きさ `print/layout.ts`（幅960・1段に最大4小節・75%まで詰める）。
- 段の割り方は `render/rows.ts`（`barMins`・`headWidth`・`splitRows`、画面を使わない計算）。`RenderOptions` に `maxPerRow`・`squeeze`（印刷用）を足した。画面の折り返し・一段の結果は今までと同じ。
- 画面 `screens/print/PrintPage.tsx`・`print.css`：見本を出し、「PDFに保存（印刷）」で `window.print()`。A4縦・余白12 mm、フレーズごとに改ページ、ダークでも紙はライトの紙とインク。保存するPDFの名前（文書の題名）はフレーズ名、複数は「Jazz Phrase Lab N件」。
- テスト：`test/unit/render/rows.test.ts`（POC-14の11譜面・描画の検証ケース・デモ16譜面）、`test/unit/print/load.test.ts`、`test/e2e/phase5-d1.spec.ts`（本物のPDFを `page.pdf()`＋`pdfjs-dist`〈試験用〉で読む。PC幅のChromiumだけ）。ChromiumのPDFは日本語の一部を部首の文字に、ハイフンを私用の文字（U+E088）にすることがあるので、文字を比べるときはNFKCでそろえ記号を除く。

### 12キーの画面（R2、設計§2.1）

- 部品 `practice/twelve-play.ts`（キーごとの楽譜 `twelveScoreFor`・位置の表示 `twelveLabel`・再生中の変更の扱い `twelveChange`・`startTwelve`・`bindTwelve`）、画面 `screens/practice/TwelveControls.tsx`・`twelve.css`、再生ボタンの分岐 `PlayButton.tsx`。
- 鳴っている間の今のキー：`practiceSession.twelve`（型 `TwelveNow`：`pc`・`label`・`score`、鳴っていなければ null）。**書くのはR2の部品だけ**、習熟度（M1）は `twelve?.pc` を読むだけ。練習タブの楽譜は `twelve?.score ?? view ?? 正本`（`PracticeTab.tsx` をR2で1行変更）。
- 12キー中は一時移調のキー・半音・綴り直しを使わない。オクターブの手動／自動（O1）はそのまま。反復・カウントインは次のキーから効き、オン・オフ・順番・開始キー・任意の順・ループを変えたら止める。
- テスト：`test/unit/practice/r2.test.ts`、`test/e2e/phase5-r2.spec.ts`（WebKitでは音を鳴らすテストを飛ばす。iPadはE7）。

### コレクション（C1、設計§5.1）

- 計算 `library/collections.ts`。データは各フレーズの `meta.collections` だけ（別の表なし）。並べ替えは動かす1件の `order` だけを前後の真ん中に書き換える。名前を変える・まとめるは入っているフレーズを全部書き直す。
- 画面：一覧の切り替え `screens/library/ViewSwitch.tsx`（`LibraryViewSwitch`）、`CollectionsView.tsx`・`collections.css`、情報パネルの「コレクション」の欄（`InfoPanel.tsx`。書き方だけ違う名前は既にある書き方にそろえる）、順に開く `screens/phrase/CollectionWalk.tsx`（`PhraseTabs.tsx` の横。覚え先はこのタブの sessionStorage）。PDFは `go({ name: 'print', ids, opts: {} })` を並び順で。
- テスト：`test/unit/library/collections.test.ts`、`test/e2e/phase5-c1.spec.ts`。

### 習熟度（M1、設計§4.1）

- 計算 `practice/mastery.ts`：ボタンの並び `MASTERY_ORDER`（4度圏 C F B♭ … G で固定）、`levelOf`・`cycleLevel`（未習得→練習中→習得済み→未習得）・`withLevel`（未習得はキーを消し、空なら `mastery` ごと消す）・`resetMastery`・`masteryCounts`、一覧の絞り込み `MasteryFilter`（`none` まだない・`learning` 練習中がある・`complete` 12キー全部習得済み）、旋律の変化 `melodyChanged`（高さはMIDIの番号で比べるので異名同音の綴り直しは変化にしない。高さ・長さ・位置・タイ・休符・前打音を比べ、コード・アーティキュレーション・音のidは見ない）。キーは12キー練習の `TwelveSegment.pc` と同じ「楽譜の主音のピッチクラス」。
- 練習タブ `screens/practice/MasteryControls.tsx`・`mastery.css`：タップで `editor.setMeta`（自動保存・同期。Undoの対象ではない）。状態は形（`mastery-none`・`mastery-learning`・`mastery-mastered` のアイコン）と色。12キー中は今のキーに `data-now`。PCの右パネルは4列×3段、ほかは6列×2段。
- 一覧：行の「習得済み n/12」は `screens/library/RowBadges.tsx`（1つも付いていなければ出さない）。`library/search.ts` の `Query.mastery`（null＝絞り込まない）と並べ替え `mastered`（多い順、同じなら更新日の新しい順）。画面は `SearchBox.tsx` の絞り込みの「習熟度」。
- 別名保存：`saveTransposedCopy(..., { mastery: 'keep' | 'reset' })`（既定は引き継ぐ）。練習タブの確認では習熟度があるときだけ選ぶ欄を出す。
- 旋律を変えたときの確認：`state/editor.ts` の `masteryAsk`・`answerMastery(reset)`。習熟度があるフレーズで、開いてから初めて `melodyChanged` になる編集をしたら一度だけ true（上書き移調 `score.transpose` は数えない。開き直すとまた聞く）。帯は `screens/phrase/MasteryPrompt.tsx`、`phrase/slots.tsx` の `ConflictBanner` に競合の帯と並べて出す（`EditTab.tsx` は変えない）。
- テスト：`test/unit/practice/mastery.test.ts`・`m1-copy.test.ts`、`test/unit/state/mastery-ask.test.ts`、`test/unit/library/m1-search.test.ts`、`test/e2e/phase5-m1.spec.ts`（WebKitでは12キーを鳴らすテストを飛ばす）。

### 練習の記録（M2、設計§4.2）

- 記録を作る `practice/log.ts`：`createPracticeLog`（`arm`＝鳴らす直前の準備・`started`・`segment`・`stopped`・`onWritten`）、アプリに1つの `practiceLog`、Player につなぐ `bindPracticeLog(player, log, segmentOf)`（App.tsx が1回だけ。画面をまたいで受け続けるので、タブの切り替えで止まった分も書く）。`MIN_SECONDS`（5秒）より短い行は捨てる。書くのは止まったとき。
- 記録するのは練習タブの再生だけ：`PlayButton`（`mode="practice"`、`phrases` を渡す）が鳴らす直前に `practiceLog.arm(...)`。編集タブは `arm(null)`。ふだんの再生は1回1行（キーは見ている楽譜〈一時移調した楽譜か正本〉の基準キー、`plays` は Player の `passes`）。12キーはキーが変わるたびに1行（同じキーの反復はまとめて `plays`、2巡目は別の行、最後まで鳴ったキーは `completed`）。セグメントの中身は `practice/twelve-play.ts` の `twelveSegmentOf(i)`。BPMは鳴らし始めの値。
- 保存先：`PhraseStore` の任意のメソッド `addPracticeEvent(e)`（形を検査して `add`。同じidは断る）・`practiceEvents(phraseId?)`（古い順。B2のバックアップは引数なしで全部）。`storage/local.ts` が持ち、`withSync` はそのまま通す。持たない保存先では記録しない・表示しない。
- 表示：`screens/practice/MasteryControls.tsx` の習熟度の下に1行 `mastery-last`（`keySummary`・`lastPracticedText`、日付は日本時間、今年でなければ年も）。キーは12キー中は鳴っているキー、それ以外は見ている楽譜の基準キー。書き終わると `onWritten` で読み直す。
- テスト：`test/unit/practice/m2.test.ts`、`test/e2e/phase5-m2.spec.ts`（WebKitでは鳴らすテストを飛ばす）。

### まとめて見る（C2、設計§5.2）

- ローマ数字 `core/chord/roman.ts`：`romanOf(score)`（`RomanKey`：基準キーの主音から長音階を基準に音名で数えた列、例 `II-7 V7 I△7`）・`romanChord`・`romanDegree`・`tonicOf`。分数コードは分子、同じものが続いたら1つ、N.C.は数えない、テンションは4和音までの形。基準キーが未設定なら最初の調号の長調（`from` で「調号から」と分かる）。アナライズのディグリー表示でも使える計算だけの部品。
- 一覧用の要約 `heads` に任意の `roman`（端末だけ・同期しない・データの版は2のまま）。要約の作り方の版 `HEADS_FORMAT`（`storage/local.ts`、今は1）を端末のDBの meta `headsFormat` に置き、違えば開いたときに全部の要約を1回作り直す（DBの版は上げない）。要約に項目を足したら上げる。
- まとめ方 `library/groups.ts`：`groupItems(items, by)`（`GroupBy`＝コード進行・演奏者・出典曲。件数の多い順・同じ件数は名前順、「コードなし」などは最後。演奏者・出典曲は全角半角・大文字小文字・前後の空白の違いを1つに）・開いていたまとめ方とグループ `loadGroupPlace`・`saveGroupPlace`（sessionStorage＝タブの中だけ）。
- 画面 `screens/library/GroupsView.tsx`・`groups.css`。差し込み口は `slots.tsx`・`ViewSwitch.tsx` の1行ずつ。試験データ（?demo）の版を3に。
- テスト：`test/unit/core/roman.test.ts`・`test/unit/library/groups.test.ts`・`test/unit/storage/c2-heads.test.ts`、`test/e2e/phase5-c2.spec.ts`。

### バックアップの残り（B2、設計§7）

- 書き出し `backup/export.ts`：`buildBackup(db, app, now, { settings? })` が形式2で、練習の記録（`practice_events` を全部、古い順）と設定 `readSettings(storage?)`（`loadDefaults`・`loadRange`・`readThemeChoice`。覚えていなければ既定）を入れる。ログインの情報・端末の名前は入れない。習熟度・コレクションはフレーズの中なのでそのまま入る。
- 読み込み `backup/restore.ts` の `readBackup`：形式1はそのまま。形式2は練習の記録が並びでなければ壊れたファイル、設定は使える値に直す（形が違えば「設定なし」）。形式3以上は「アプリを更新してから」。
- 件数 `planRestore(file, existing, existingEvents?)` の `RestorePlan.events`（`EventsPlan`：足す・飛ばす〈もうある・ファイルの中で2つ目〉・読めない）。端末にあるidは `eventIdsOf(file)` で引く。
- 戻す `applyRestore`：記録もフレーズと同じ1回の書き込み（`practice_events` を含むトランザクション）。フレーズが「（復元）」の別名で足されても、記録は元のidに付けたまま。`RestoreDone` に `events`・`eventsSkip`・`eventsBroken`。設定は書かない。
- 設定を戻す `applySettings(settings, { storage?, setTheme })`：画面で「設定も戻す」（`backup-with-settings`、既定はオフ）を選んだときだけ、フレーズと記録を書けた後に呼ぶ。テーマは `setThemeChoice` で画面にも反映。
- 画面 `screens/settings/Backup.tsx`：件数に `plan-events`（形式2のときだけ）、設定があれば `plan-settings`。フレーズが全部「飛ばす」でも、記録か設定に戻すものがあれば「戻す」を押せる。
- テスト：`test/unit/backup/b2.test.ts`、`test/e2e/phase5-b2.spec.ts`。`phase3-h0.test.ts`・`phase5-q0.test.ts` の「形式は1」を「2」に直した（B2で上げる約束どおり）。

### テスト（Q0で足したもの）

- 単体：`test/unit/phase5-q0.test.ts`（2項目の形・端末に保存して戻る・`heads` に入る、練習の記録の形・DBの版2・版1からの引き上げ・古いアプリが開ける、12キー・オクターブの決め方・音域の既定と手直し、バックアップ形式2の型、印刷用ページのURL）。`storage/migrate.test.ts` の「知らない項目は落とさない」の例の名前を `mastery`→`analysis` に替えた（`mastery` が本当の項目になったため。確かめる中身は同じ）。
- 画面：`test/e2e/phase5-q0.spec.ts`（印刷用ページの枠・一覧へ戻る、練習タブの操作は2つのまとまりのまま・一覧も今までどおり）。
