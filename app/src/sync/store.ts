// 同期つきの保存の窓口（Phase 2 F1）。画面は今までどおり PhraseStore だけを使う。
// 中身は端末のDB（storage/local.ts）で、書き込みの後に同期の部品へ「送って」と知らせるだけ。
import type { PhraseStore } from '../storage/types';
import type { SyncEngine } from './engine';

export function withSync<S extends PhraseStore>(local: S, engine: SyncEngine): S {
  return {
    ...local,
    async save(phrase) {
      const stored = await local.save(phrase);
      engine.schedule();
      return stored;
    },
    async trash(id) {
      await local.trash(id);
      engine.schedule();
    },
    async restore(id) {
      await local.restore(id);
      engine.schedule();
    },
    status: () => engine.status(),
    syncNow: () => engine.retryNow(),
    // 競合の版の一覧は端末のDBから（local.conflicts）、採用はクラウドで（G2）
    resolve: (conflictId, keep, seenRev) => engine.resolve(conflictId, keep, seenRev),
  };
}
