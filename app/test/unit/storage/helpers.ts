// 保存のテストの共通の道具
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Score } from '../../../src/core/model/score';
import { SCHEMA, emptyMeta, newSyncInfo, type Phrase } from '../../../src/storage/types';
import { emptyScore } from '../core/fixtures';

/** 版ごとの保存データの見本（test/fixtures/stored/v1.json …） */
export const STORED_VERSIONS = [1, 2] as const;
export function loadStored(v: number): Record<string, any> & { id: string } {
  return JSON.parse(readFileSync(join(__dirname, `../../fixtures/stored/v${v}.json`), 'utf8'));
}

export const phrase = (id: string, updatedAt: string, score: Score = emptyScore()): Phrase => ({
  id,
  schema: SCHEMA,
  title: `フレーズ ${id}`,
  meta: emptyMeta(),
  score,
  createdAt: '2026-12-04T00:00:00.000Z',
  updatedAt,
  deleted: false,
  sync: newSyncInfo(),
});

/** Dexieを使わずに、IndexedDBの表へ直接書く（壊れたデータ・古い版・新しい版を置くため） */
export async function putRaw(dbName: string, table: string, rows: unknown[], version?: number) {
  const { default: Dexie } = await import('dexie');
  const db = new Dexie(dbName);
  if (version) db.version(version).stores({ [table]: 'id' });
  await db.open();
  await db.table(table).bulkPut(rows);
  db.close();
}
