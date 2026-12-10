# Jazz Phrase Lab の作業方針

AI（Claude・ChatGPTなど）が作業を始める前に読む正本。`CLAUDE.md` はこのファイルを読み込むだけにしている（指示を2か所に書かない）。

## 今の段階（2026年12月）

- Phase 0（POC）は終了、Phase 1（楽譜エディター）・Phase 2（ライブラリ・クラウド同期・MusicXML）・Phase 3（基本再生・移調）・Phase 4（デザインの見直し）は受入合格（`docs/phase1-acceptance.md`〜`docs/phase4-acceptance.md`）。2026年12月9日にMVP（Phase 0〜3）がそろい、本番に公開済み。
- 2026年12月10日にPhase 4（デザインの見直し、`docs/phase4-design.md`）が受入合格。次は **Phase 5（高度な練習・管理：12キー連続再生・音域の自動調整・習熟度・コレクションと自動分類・PDF・バックアップの残り）**。設計は `docs/phase5-design.md`、波0のQ0（境目）から始める。アナライズとトレーニング（`docs/trainer-design.md`）はPhase 5の後。
- 画面の見た目は `app/docs/Design.md` の決まり（案B 五線紙）に沿う。色は `var(--color-…)`／`ui/tokens.ts` の `COLORS`、アイコンは `ui/Icon.tsx` から取り、色を直接書かない（`test/unit/ui/phase4-acceptance.test.ts` が数える）。
- 本体は `app/`。`poc-*/` は過去の検証の記録なので、読むだけにして直さない。本体の作業では参考に必要なときだけ開く。
- 進み具合と実績時間は `docs/progress.md`、部品の境目と差し込み口は `app/docs/Interfaces.md`。
- `docs/claude-handoff.md` は Phase 0 の引継ぎで、今の現在地ではない。

## 進め方

- 確定要件と要件IDは `docs/requirements-decisions.md`。仕様を変えるときは、合意した内容と検証への影響を `docs/progress.md` に記録する。
- 作業は1件ずつ「方針を説明 → 利用者の了解 → 実装とテスト → PCの自動確認 → iPadでしか分からない項目だけ利用者に頼む → PR」の順。ファイルを変える前に、何をなぜ変えるかを説明して了解を取る。
- テストを先に書く。テストを弱める・飛ばす・消すことで緑にしない。
- 作業が終わったら `docs/progress.md` の「実績時間」の表に1行足す。ただし並行して進めている作業（同じ波の別スレッド）は `docs/progress.md` と `app/docs/Interfaces.md` を触らず、波の最後に1本のPRでまとめて記録する。
- 見た目のデザイン（色・余白・アイコン）はPhase 4で決まり（`app/docs/Design.md`）にまとめた。新しい画面もその決まりに沿って作る。

## GitHub とマージ

- `main` に直接pushしない。作業用ブランチからPRを出す。
- PRのCI（型・Vitest・SQL・同期の乱数試験・MuseScore・Playwright）がすべて緑で、利用者の了解があるときだけマージする。CIの再実行だけで失敗を片付けず、原因を確かめる。
- PRは下書き（Draft）で作る。下書きの間は画面の自動確認（e2eのChromium 3台とWebKit）を休ませ、型・単体テストなど（checks）と試し版の公開だけを回して、GitHubの使用分数を節約している（`.github/workflows/app-ci.yml`）。画面の確認はPCの手元のPlaywrightで済ませておく。マージの了解を頼む前に「レビュー可（Ready for review）」に切り替え、`e2e（1/3〜3/3）` と `e2e（WebKit）` が緑になったことを確かめる。
- **マージの了解を頼む直前に、PRがmainの最新を取り込んでいることを確かめる**（`git fetch origin main` の後、`git merge-base --is-ancestor origin/main HEAD` が成功する＝mainの最新がPRの中に入っている）。取り込んでいなければ取り込んでpushし、`e2e（1/3〜3/3）` と `e2e（WebKit）` の緑を見てから了解を頼む。同じ波で2本目以降をマージするときも同じ。mainへのマージ後は画面の自動確認を回さず、checks と本番の公開だけを回すため（Phase 4 W0、`docs/phase4-design.md` §7）。全部を回したいときは、GitHubのActions画面から `app` を手で動かす（Run workflow）。
- 直しはまとめてpushする（pushのたびにCIが回るため）。レビュー可にした後の直しは、特にまとめて1回にする。
- （非公開リポジトリの無料プランではブランチ保護が使えないので、このルールで代わりにする。）
- 秘密の鍵（Cloudflare・Supabaseの管理用キーなど）を読まない・書かない・コミットしない。クラウドの管理画面の設定は利用者が行う。
