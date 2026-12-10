// A5 Undo/Redo・コピー・貼り付け・区間の選択（state/editor）
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type { Player } from '../../../src/audio/types';
import type { Command } from '../../../src/core/edit/commands';
import { toSounding } from '../../../src/core/edit/renotate';
import { extendBy } from '../../../src/core/edit/selection';
import { parseScore } from '../../../src/core/model/check';
import type { Score } from '../../../src/core/model/score';
import { HISTORY_LIMIT, createEditorStore } from '../../../src/state/editor';
import { createLocalStore } from '../../../src/storage/local';
import { DEFAULT_NEW, createPhrase } from '../../../src/library/phrases';
import { FIXTURE_NAMES, P, loadFixture } from '../core/fixtures';

let n = 0;
async function setup(score?: Score) {
  const store = createLocalStore(`history-${++n}`);
  const player: Player = { play: vi.fn(() => Promise.resolve()), stop: vi.fn(), onPosition: () => () => {}, update: () => {}, onSession: () => () => {}, onSegment: () => () => {} };
  const editor = createEditorStore({ store, player });
  const p = await createPhrase(store, DEFAULT_NEW, { newId: () => `p${n}` });
  await editor.getState().open(p.id);
  if (score) editor.setState({ phrase: { ...editor.getState().phrase!, score } });
  return editor;
}
const score = (e: Awaited<ReturnType<typeof setup>>) => e.getState().phrase!.score;
const enter = (at: number, p: string): Command => ({ type: 'note.enter', at, len: 960, pitch: P(p), mode: 'overwrite' });
const names = (s: Score) => toSounding(s.events).filter((x) => x.pitch).map((x) => `${x.pitch!.step}${x.pitch!.octave}@${x.at}`);

describe('Undo/Redo', () => {
  it('Undoで1つ前の楽譜と選択に戻り、Redoでやり直す。新しく編集するとRedoは消える', async () => {
    const e = await setup();
    const s0 = score(e);
    e.getState().run(enter(0, 'C4'));
    const s1 = score(e);
    e.getState().run(enter(960, 'D4'));
    e.getState().dispatch({ kind: 'undo' });
    expect(score(e)).toBe(s1);
    expect(e.getState().selection).toEqual({ kind: 'cursor', at: 960 });
    e.getState().dispatch({ kind: 'undo' });
    expect(score(e)).toBe(s0);
    e.getState().dispatch({ kind: 'undo' }); // もう戻れない：何も起きない
    expect(score(e)).toBe(s0);
    e.getState().dispatch({ kind: 'redo' });
    expect(score(e)).toBe(s1);
    expect(e.getState().status).toBe('dirty');
    e.getState().run(enter(0, 'G4'));
    expect(e.getState().future).toEqual([]);
  });
  it('断られた編集は履歴に積まない', async () => {
    const e = await setup();
    e.getState().run({ type: 'note.enter', at: 0, len: 320, pitch: P('C4'), mode: 'overwrite' });
    expect(e.getState().past).toEqual([]);
  });
  it(`履歴は${HISTORY_LIMIT}回まで`, async () => {
    const e = await setup();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) e.getState().run(enter(0, i % 2 ? 'C4' : 'D4'));
    expect(e.getState().past).toHaveLength(HISTORY_LIMIT);
  });

  it.each(FIXTURE_NAMES)('譜例%sにランダムに編集（区間の削除・貼り付けも）→ Undoで全部戻すと元と一致、Redoで全部やり直すと編集後と一致', async (nm) => {
    const r = parseScore(loadFixture(nm));
    if (!r.ok) throw new Error(nm);
    const e = await setup(r.score);
    const start = JSON.stringify(score(e));
    let x = 3;
    const rnd = (k: number) => (x = (x * 1103515245 + 12345) % 2147483648) % k;
    let done = 0;
    for (let i = 0; i < 500 && done < HISTORY_LIMIT; i++) {
      const s = score(e);
      const notes = toSounding(s.events);
      const a = notes[rnd(notes.length)]!, b = notes[rnd(notes.length)]!;
      const from = Math.min(a.at, b.at), to = Math.max(a.at + a.len, b.at + b.len);
      const mode = rnd(2) ? 'insert' : 'overwrite';
      const op = rnd(5);
      let ok: boolean;
      if (op === 0) ok = e.getState().run({ type: 'range.delete', from, to, mode });
      else if (op === 1) {
        e.setState({ selection: { kind: 'range', from, to }, mode });
        e.getState().copy();
        e.setState({ selection: { kind: 'cursor', at: b.at } });
        const before = e.getState().past.length;
        e.getState().paste();
        ok = e.getState().past.length > before;
      } else if (op === 2) ok = e.getState().run({ type: 'note.enter', at: a.at, len: [480, 960, 1920][rnd(3)]!, pitch: P(['C4', 'F#5', 'Bb3'][rnd(3)]!), mode });
      else if (op === 3) ok = e.getState().run({ type: 'note.delete', ids: [a.id], mode });
      else ok = e.getState().run({ type: 'note.shift', ids: [a.id], by: 'semitone', dir: 1 });
      if (ok) done++;
    }
    expect(done).toBeGreaterThan(50);
    const end = JSON.stringify(score(e));
    for (let i = 0; i < done; i++) e.getState().undo();
    expect(JSON.stringify(score(e))).toBe(start);
    for (let i = 0; i < done; i++) e.getState().redo();
    expect(JSON.stringify(score(e))).toBe(end);
  });
});

describe('コピー・貼り付け', () => {
  it('区間を選んでコピー → カーソルで貼る（上書き）→ 貼った区間が選ばれる → Undoで元どおり', async () => {
    const e = await setup();
    ['C4', 'D4', 'E4', 'F4'].forEach((p, i) => e.getState().run(enter(i * 960, p)));
    e.getState().dispatch({ kind: 'select', selection: { kind: 'range', from: 0, to: 1920 } });
    e.getState().dispatch({ kind: 'copy' });
    expect(e.getState().message).toBe('コピーしました');
    e.getState().dispatch({ kind: 'select', selection: { kind: 'cursor', at: 3840 } });
    const before = score(e);
    e.getState().dispatch({ kind: 'paste' });
    expect(names(score(e))).toEqual(['C4@0', 'D4@960', 'E4@1920', 'F4@2880', 'C4@3840', 'D4@4800']);
    expect(e.getState().selection).toEqual({ kind: 'range', from: 3840, to: 5760 });
    e.getState().dispatch({ kind: 'undo' });
    expect(score(e)).toBe(before);
  });
  it('音を1つ選んでコピーもできる。カーソルだけではコピーできない。コピーの前に貼ると知らせる', async () => {
    const e = await setup();
    e.getState().dispatch({ kind: 'paste' });
    expect(e.getState().message).toBe('先にコピーしてください');
    e.getState().run(enter(0, 'C4'));
    e.getState().dispatch({ kind: 'copy' });
    expect(e.getState().message).toBe('コピーする音か区間を選んでください');
    const id = score(e).events[0]!.id;
    e.getState().dispatch({ kind: 'select', selection: { kind: 'items', ids: [id] } });
    e.getState().dispatch({ kind: 'copy' });
    expect(e.getState().clip?.notes).toEqual([{ at: 0, len: 960, pitch: P('C4') }]);
  });
  it('挿入モードでは後ろをずらして貼る', async () => {
    const e = await setup();
    ['C4', 'D4'].forEach((p, i) => e.getState().run(enter(i * 960, p)));
    e.getState().dispatch({ kind: 'select', selection: { kind: 'range', from: 960, to: 1920 } });
    e.getState().dispatch({ kind: 'copy' });
    e.getState().dispatch({ kind: 'setMode', mode: 'insert' });
    e.getState().dispatch({ kind: 'select', selection: { kind: 'cursor', at: 0 } });
    e.getState().dispatch({ kind: 'paste' });
    expect(names(score(e))).toEqual(['D4@0', 'C4@960', 'D4@1920']);
  });
});

describe('区間の選び方', () => {
  it('Shift＋クリック（extend）：今の選択とつないだ区間になる', async () => {
    const e = await setup();
    ['C4', 'D4', 'E4'].forEach((p, i) => e.getState().run(enter(i * 960, p)));
    const ev = score(e).events;
    e.getState().dispatch({ kind: 'select', selection: { kind: 'items', ids: [ev[2]!.id] } });
    e.getState().dispatch({ kind: 'select', selection: { kind: 'items', ids: [ev[0]!.id] }, extend: true });
    expect(e.getState().selection).toEqual({ kind: 'range', from: 0, to: 2880 });
  });
  it('iPadの「ここから区間」：選んだ音の頭から、次に選んだ音の終わりまで', async () => {
    const e = await setup();
    ['C4', 'D4', 'E4', 'F4'].forEach((p, i) => e.getState().run(enter(i * 960, p)));
    const ev = score(e).events;
    e.getState().dispatch({ kind: 'select', selection: { kind: 'items', ids: [ev[1]!.id] } });
    e.getState().startRange();
    expect(e.getState().rangeFrom).toBe(960);
    e.getState().dispatch({ kind: 'select', selection: { kind: 'items', ids: [ev[3]!.id] } });
    expect(e.getState().selection).toEqual({ kind: 'range', from: 960, to: 3840 });
    expect(e.getState().rangeFrom).toBeNull();
    // 次の選択はふつうに戻る
    e.getState().dispatch({ kind: 'select', selection: { kind: 'items', ids: [ev[0]!.id] } });
    expect(e.getState().selection).toEqual({ kind: 'items', ids: [ev[0]!.id] });
  });
  it('Shift＋←→（extendBy）：音の境目ごとに広げる・縮める。カーソルから左にも広げられる', async () => {
    const e = await setup();
    ['C4', 'D4', 'E4'].forEach((p, i) => e.getState().run(enter(i * 960, p)));
    const s = score(e);
    let sel = extendBy(s, { kind: 'cursor', at: 960 }, 1)!;
    expect(sel).toEqual({ kind: 'range', from: 960, to: 1920 });
    sel = extendBy(s, sel, 1)!;
    expect(sel).toEqual({ kind: 'range', from: 960, to: 2880 });
    sel = extendBy(s, sel, -1)!;
    expect(sel).toEqual({ kind: 'range', from: 960, to: 1920 });
    expect(extendBy(s, { kind: 'cursor', at: 960 }, -1)).toEqual({ kind: 'range', from: 0, to: 960 });
    expect(extendBy(s, { kind: 'cursor', at: 0 }, -1)).toBeUndefined();
  });
});
