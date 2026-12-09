# Jazz Phrase Lab

ジャズの単旋律フレーズを記譜・保存し、再生や移調を使って練習するためのWebアプリです。MVP（Phase 0〜3：楽譜エディター、ライブラリとクラウド同期、MusicXMLの読み書き、基本再生・移調）は2026年12月9日にそろい、本番に公開しています。いまはPhase 4（デザインの見直し）を進めています。

- 本体のコードは [app/](app/README.md)（動かし方・テストの回し方）。`poc-*/` は過去の検証の記録
- AIが作業を始める前に読む方針は [AGENTS.md](AGENTS.md)

## 文書

- [要件定義書 v1.1](docs/requirements.md)
- [要件定義書 v1.0 原本](docs/requirements-v1.0.md)
- [確定した要件20項目](docs/requirements-decisions.md)
- [要件レビュー](docs/requirements-review.md)
- [PoC計画](docs/poc-plan.md)
- [受入基準](docs/acceptance-criteria.md)
- [共通検証データ計画](docs/test-data-plan.md)
- [進捗と仕様変更履歴](docs/progress.md)

## 設計と受入

| Phase | 設計 | 受入 |
| --- | --- | --- |
| 1 楽譜エディター | [phase1-editor-design.md](docs/phase1-editor-design.md) | [phase1-acceptance.md](docs/phase1-acceptance.md) |
| 2 ライブラリ・クラウド同期・MusicXML | [phase2-design.md](docs/phase2-design.md) | [phase2-acceptance.md](docs/phase2-acceptance.md) |
| 3 基本再生・移調 | [phase3-design.md](docs/phase3-design.md) | [phase3-acceptance.md](docs/phase3-acceptance.md) |
| 4 デザインの見直し（進行中） | [phase4-design.md](docs/phase4-design.md) | — |
