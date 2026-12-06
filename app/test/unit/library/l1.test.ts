// L1 一覧とプレビュー：見えている範囲の計算・プレビュー用の切り出し・絵の覚え・試験データ
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { checkScore } from '../../../src/core/model/check';
import { DEMO_MAX, demoCount, demoRaw, demoScore, openDemoStore } from '../../../src/library/demo';
import { headOfScore, previewKey, previewMeasures, PreviewCache } from '../../../src/library/preview';
import { visibleRange } from '../../../src/library/virtual';
import { headOf } from '../../../src/storage/local';
import { emptyScore, loadFixture, measures } from '../core/fixtures';
import type { Score } from '../../../src/core/model/score';

describe('見えている範囲（遅延描画）', () => {
  it('一覧が画面の上端にあるとき：見える行＋下に余分', () => {
    // 高さ96の行が画面900に約10行。上下に6行ずつ余分（上は0で止まる）
    expect(visibleRange(0, 900, 96, 5000)).toEqual({ start: 0, end: 16 });
  });
  it('スクロールした途中：上下に余分を付ける', () => {
    expect(visibleRange(-96 * 1000, 900, 96, 5000)).toEqual({ start: 994, end: 1016 });
  });
  it('終わりは件数で止まる・一覧が画面より下にあると先頭だけ', () => {
    expect(visibleRange(-96 * 4995, 900, 96, 5000)).toEqual({ start: 4989, end: 5000 });
    expect(visibleRange(2000, 900, 96, 5000)).toEqual({ start: 0, end: 0 });
  });
  it('件数が少なければ全部', () => {
    expect(visibleRange(200, 900, 96, 3)).toEqual({ start: 0, end: 3 });
    expect(visibleRange(0, 900, 96, 0)).toEqual({ start: 0, end: 0 });
  });
});

describe('プレビューの小節数と切り出し', () => {
  it('幅で2〜4小節', () => {
    expect(previewMeasures(200)).toBe(2);
    expect(previewMeasures(600)).toBe(3);
    expect(previewMeasures(800)).toBe(4);
  });
  it('先頭の小節だけにしても楽譜の約束を守る（譜例X01〜X05）', () => {
    for (const name of ['X01', 'X02', 'X03', 'X04', 'X05'] as const) {
      const s = loadFixture(name) as Score;
      for (const n of [2, 3, 4]) {
        const h = headOfScore(s, n);
        expect(checkScore(h), `${name} ${n}小節`).toEqual([]);
        expect(h.measures.length).toBe(Math.min(s.measures.length, n + (s.measures[0]!.pickup ? 1 : 0)));
      }
    }
  });
  it('弱起は数えない・短い楽譜はそのまま', () => {
    const s: Score = { ...emptyScore('4/4', 6), measures: measures('4/4', 6, 960) };
    expect(headOfScore(s, 2).measures).toHaveLength(3);
    const short = emptyScore('4/4', 2);
    expect(headOfScore(short, 4)).toBe(short);
  });
});

describe('描いた絵の覚え', () => {
  it('更新日時が変われば別の鍵（描き直す）', () => {
    expect(previewKey('a', 't1', 'light', 4)).not.toBe(previewKey('a', 't2', 'light', 4));
    expect(previewKey('a', 't1', 'light', 4)).not.toBe(previewKey('a', 't1', 'dark', 4));
  });
  it('上限を超えたら、しばらく使っていないものから捨てる', () => {
    const c = new PreviewCache(2);
    c.set('a', '1');
    c.set('b', '2');
    c.get('a');
    c.set('c', '3');
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe('1');
    expect(c.get('c')).toBe('3');
    expect(c.size).toBe(2);
  });
});

describe('試験データ（?demo=5000）', () => {
  it('URLの読み方：件数なしは5,000件、上限は5,000件', () => {
    expect(demoCount('?demo=5000')).toBe(5000);
    expect(demoCount('?perf&demo=300#/')).toBe(300);
    expect(demoCount('?demo')).toBe(DEMO_MAX);
    expect(demoCount('?demo=99999')).toBe(DEMO_MAX);
    expect(demoCount('?perf')).toBeNull();
    expect(demoCount('?demolition=1')).toBeNull();
  });
  it('試験データの楽譜は約束を守り、音とコードが入っている', () => {
    for (const seed of [1, 2, 3]) {
      const s = demoScore(seed);
      expect(checkScore(s)).toEqual([]);
      expect(s.events.filter((e) => e.pitch).length).toBeGreaterThan(10);
      expect(s.chords.length).toBe(4);
    }
  });
  it('要約（head）は保存データから作るものと同じ', () => {
    const scores = [demoScore(1)];
    for (const i of [0, 1, 3]) {
      const { raw, head } = demoRaw(i, scores);
      expect(head).toEqual(headOf(raw));
    }
    expect(demoRaw(1, scores).head.sync).toBe('pending');
    expect(demoRaw(3, scores).head.sync).toBe('conflict');
    expect(demoRaw(0, scores).head.sync).toBe('synced');
  });
  it('試験用のDBに件数分を作る（2回目は作り直さない）', async () => {
    const a = openDemoStore(30);
    const heads = await a.heads();
    expect(heads).toHaveLength(30);
    expect(heads[0]!.title).toBe('試験フレーズ 1');
    const one = await a.get(heads[5]!.id);
    expect(one?.phrase.score.events.length).toBeGreaterThan(0);
    const b = openDemoStore(30);
    expect(await b.heads()).toHaveLength(30);
    const c = openDemoStore(10);
    expect(await c.heads()).toHaveLength(10);
  });
});
