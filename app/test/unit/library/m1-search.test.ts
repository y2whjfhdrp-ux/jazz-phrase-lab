// Phase 5 M1：一覧の習熟度（絞り込み「まだない・練習中がある・全部習得済み」と並べ替え「習得済みの数」、AT-05）
import { describe, expect, it } from 'vitest';
import { emptyQuery, isEmptyQuery, search, SORT_LABEL, type Query } from '../../../src/library/search';
import type { LibraryItem } from '../../../src/library/phrases';
import { emptyMeta, type Mastery } from '../../../src/storage/types';

let n = 0;
function item(title: string, mastery?: Mastery, at = n): LibraryItem {
  n++;
  const t = new Date(Date.UTC(2026, 11, 1) + at * 60_000).toISOString();
  return {
    id: `p${n}`,
    schema: 2,
    title,
    meta: mastery ? { ...emptyMeta(), mastery } : emptyMeta(),
    createdAt: t,
    updatedAt: t,
    deleted: false,
    sync: 'synced',
    readOnly: false,
  };
}
const all12: Mastery = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i), 'mastered' as const]));
const titles = (xs: LibraryItem[]) => xs.map((x) => x.title);
const q = (p: Partial<Query>): Query => ({ ...emptyQuery(), ...p });

const none = item('なし');
const learning = item('練習中あり', { '0': 'learning', '5': 'mastered' });
const two = item('習得2', { '0': 'mastered', '7': 'mastered' });
const done = item('全部', all12);
const items = [none, learning, two, done];

describe('習熟度の絞り込み', () => {
  it('初めは絞り込まない（条件なし）', () => {
    expect(emptyQuery().mastery).toBeNull();
    expect(isEmptyQuery(emptyQuery())).toBe(true);
    expect(isEmptyQuery(q({ mastery: 'none' }))).toBe(false);
  });
  it('まだない・練習中がある・全部習得済み', () => {
    expect(titles(search(items, q({ mastery: 'none' })))).toEqual(['なし']);
    expect(titles(search(items, q({ mastery: 'learning' })))).toEqual(['練習中あり']);
    expect(titles(search(items, q({ mastery: 'complete' })))).toEqual(['全部']);
  });
  it('文字の検索と一緒に使える', () => {
    expect(titles(search(items, q({ text: '習得', mastery: 'none' })))).toEqual([]);
  });
});

describe('並べ替え「習得済みの数」', () => {
  it('多い順。同じ数なら更新日の新しい順', () => {
    expect(SORT_LABEL.mastered).toBe('習得済みの数');
    expect(titles(search(items, q({ sort: 'mastered' })))).toEqual(['全部', '習得2', '練習中あり', 'なし']);
  });
});

describe('5,000件（AT-05）', () => {
  it('習熟度の絞り込みと並べ替えが0.5秒以内', () => {
    const many = Array.from({ length: 5000 }, (_, i) =>
      item(`試験 ${i}`, i % 3 === 0 ? undefined : Object.fromEntries(Array.from({ length: i % 13 }, (_, k) => [String(k % 12), k % 4 ? 'mastered' : 'learning'])) as Mastery),
    );
    const t0 = performance.now();
    const r1 = search(many, q({ mastery: 'learning', sort: 'mastered' }));
    const t1 = performance.now();
    expect(r1.length).toBeGreaterThan(0);
    expect(t1 - t0).toBeLessThan(500);
  });
});
