// C2：一覧用の要約（heads）にローマ数字の列を入れる。保存のたびに作り、前からある端末のDBは開いたときに1回作り直す。
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseChord } from '../../../src/core/chord/parse';
import type { Score } from '../../../src/core/model/score';
import { createLocalStore, headOf } from '../../../src/storage/local';
import { emptyScore } from '../core/fixtures';
import { phrase, putRaw } from './helpers';

let n = 0;
const stores: { close(): void }[] = [];
const open = (name = `c2-${++n}`) => {
  const s = createLocalStore(name, { legacy: null });
  stores.push(s);
  return s;
};
afterEach(() => stores.splice(0).forEach((s) => s.close()));

function withChords(texts: string[]): Score {
  const s = emptyScore();
  s.referenceKey = { tonic: { step: 'F', alter: 0 }, mode: 'major' };
  s.chords = texts.map((t, i) => {
    const r = parseChord(t);
    if (!r.ok) throw new Error(t);
    return { id: `c${i}`, at: i * 1920, ...r.chord };
  });
  return s;
}

describe('heads のローマ数字の列', () => {
  it('保存すると要約に入る（基準キーから数える）', async () => {
    const store = open();
    await store.save(phrase('a', '2026-12-18T01:00:00.000Z', withChords(['G-7', 'C7', 'F△7'])));
    const [h] = await store.heads();
    expect(h!.roman).toEqual({ text: 'II-7 V7 I△7', from: 'reference' });
  });

  it('壊れたデータの要約には入れない', () => {
    expect(headOf({ id: 'x', schema: 2, score: 'こわれている' }).roman).toBeUndefined();
  });

  it('前からある端末のDB（要約に列がない）は、開いたときに1回だけ作り直す', async () => {
    const name = `c2-old-${++n}`;
    const first = open(name);
    await first.save(phrase('a', '2026-12-18T01:00:00.000Z', withChords(['G-7', 'C7'])));
    first.close();
    // 前の版のアプリが書いた要約（roman がない）と、作り直し済みの印がない状態にする
    const { default: Dexie } = await import('dexie');
    const db = new Dexie(name);
    await db.open();
    const h = await db.table('heads').get('a');
    delete h.roman;
    await db.table('heads').put(h);
    await db.table('meta').delete('headsFormat');
    db.close();
    expect((await (async () => {
      const raw = new Dexie(name);
      await raw.open();
      const x = await raw.table('heads').get('a');
      raw.close();
      return x;
    })()).roman).toBeUndefined();

    const again = open(name);
    expect((await again.heads())[0]!.roman).toEqual({ text: 'II-7 V7', from: 'reference' });
  });

  it('作り直しは、壊れたデータがあっても止まらない', async () => {
    const name = `c2-broken-${++n}`;
    await putRaw(name, 'phrases', [{ id: 'bad', schema: 2, title: '壊れた', score: 1 }], 1);
    const store = open(name);
    const hs = await store.heads();
    expect(hs.map((h) => h.id)).toEqual(['bad']);
    expect(hs[0]!.problem).toBeTruthy();
  });
});
