// 保存の約束（設計文書§1の①）。Phase 1は端末内（IndexedDB、S2・D1）、Phase 2でクラウド同期つきに差し替える。
import { z } from 'zod';
import { Score } from '../core/model/score';

/** 保存する1件（フレーズ） */
export const Phrase = z.strictObject({
  id: z.string().min(1),
  title: z.string(),
  score: Score,
  /** ISO 8601の日時 */
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Phrase = z.infer<typeof Phrase>;

/** 一覧に出す分だけ */
export type PhraseSummary = Pick<Phrase, 'id' | 'title' | 'updatedAt'>;

export interface PhraseStore {
  /** 新しい順 */
  list(): Promise<PhraseSummary[]>;
  /** なければ undefined。読み込んだデータは parseScore で確かめてから返す */
  get(id: string): Promise<Phrase | undefined>;
  /** 同じidがあれば上書き */
  save(phrase: Phrase): Promise<void>;
  remove(id: string): Promise<void>;
}
