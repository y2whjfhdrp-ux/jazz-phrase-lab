import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { z } from 'zod';

// S0の見本テスト：入れた部品がNode.jsの中で読み込めて動くこと
describe('土台の確認', () => {
  it('Zodでデータの形を検査できる', () => {
    const Note = z.object({ at: z.number().int().nonnegative(), len: z.number().int().positive() });
    expect(Note.parse({ at: 0, len: 960 })).toEqual({ at: 0, len: 960 });
    expect(Note.safeParse({ at: -1, len: 960 }).success).toBe(false);
  });

  it('Dexie.jsで端末内DB（まね）に書いて読める', async () => {
    const db = new Dexie('s0-smoke');
    db.version(1).stores({ phrases: 'id' });
    await db.table('phrases').put({ id: 'p1', title: 'テスト' });
    expect(await db.table('phrases').get('p1')).toEqual({ id: 'p1', title: 'テスト' });
    db.close();
  });
});
