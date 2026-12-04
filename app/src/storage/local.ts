// 端末内の保存（Phase 1）。IndexedDB（ブラウザーの中のデータベース）を Dexie.js で扱う。
// Phase 2で同じ PhraseStore の約束のまま、クラウド同期つき（POC-10）に差し替える。
// IndexedDBは文字をそのまま（文字コードの変換なしで）保存する。ファイルに書き出すとき（Phase 2のMusicXML）は UTF-8 と明示する（POC-04の持ち越し）。
import Dexie, { type EntityTable } from 'dexie';
import { parseScore } from '../core/model/check';
import { Phrase, type PhraseStore, type PhraseSummary } from './types';

/** 読み込んだデータが壊れていたときのエラー（画面で理由を出す） */
export class BrokenPhraseError extends Error {
  constructor(
    readonly id: string,
    readonly problems: string[],
  ) {
    super(`保存データ「${id}」を読めません：${problems.slice(0, 3).join('／')}`);
    this.name = 'BrokenPhraseError';
  }
}

class PhraseDb extends Dexie {
  phrases!: EntityTable<Phrase, 'id'>;
  constructor(name: string) {
    super(name);
    // 版1：主キー id、並べ替え用に updatedAt の索引
    this.version(1).stores({ phrases: 'id, updatedAt' });
  }
}

export function createLocalStore(dbName = 'jazz-phrase-lab'): PhraseStore & { close(): void } {
  const db = new PhraseDb(dbName);
  return {
    async list(): Promise<PhraseSummary[]> {
      const all = await db.phrases.orderBy('updatedAt').reverse().toArray();
      return all.map(({ id, title, updatedAt }) => ({ id, title, updatedAt }));
    },
    async get(id) {
      const raw: unknown = await db.phrases.get(id);
      if (raw === undefined) return undefined;
      // 形（Zod）と楽譜の約束（checkScore）の両方を確かめてから返す
      const shape = Phrase.safeParse(raw);
      if (!shape.success) throw new BrokenPhraseError(id, shape.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
      const score = parseScore(shape.data.score);
      if (!score.ok) throw new BrokenPhraseError(id, score.problems.map((p) => p.message));
      return { ...shape.data, score: score.score };
    },
    async save(phrase) {
      // 保存する前にも形を確かめる（壊れたデータを書かない）
      await db.phrases.put(Phrase.parse(phrase));
    },
    async remove(id) {
      await db.phrases.delete(id);
    },
    close() {
      db.close();
    },
  };
}
