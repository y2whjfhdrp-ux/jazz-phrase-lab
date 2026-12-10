// Phase 5 M1：習熟度が付いたフレーズで音符を変えたら、一度だけ「残す／未習得に戻す」を聞く（設計§4.1、FR-LIB-06、AT-37）
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type { Player } from '../../../src/audio/types';
import type { Command } from '../../../src/core/edit/commands';
import { DEFAULT_NEW, createPhrase } from '../../../src/library/phrases';
import { createEditorStore } from '../../../src/state/editor';
import { createLocalStore } from '../../../src/storage/local';
import { P } from '../core/fixtures';

let n = 0;
async function setup(withMastery = true) {
  const store = createLocalStore(`mastery-ask-${++n}`);
  const player: Player = { play: vi.fn(() => Promise.resolve()), stop: vi.fn(), onPosition: () => () => {}, update: () => {}, onSession: () => () => {}, onSegment: () => () => {} };
  const editor = createEditorStore({ store, player });
  const p = await createPhrase(store, DEFAULT_NEW, { newId: () => `p${n}` });
  if (withMastery) await store.save({ ...p, meta: { ...p.meta, mastery: { '0': 'mastered', '5': 'learning' } } });
  await editor.getState().open(p.id);
  return { editor, store, id: p.id };
}
const enter = (at: number, p: string): Command => ({ type: 'note.enter', at, len: 960, pitch: P(p), mode: 'overwrite' });

describe('旋律を変えたときの確認', () => {
  it('習熟度があるフレーズで音符を変えると聞く。2回目以降は聞かない（開き直すまで）', async () => {
    const { editor } = await setup();
    expect(editor.getState().masteryAsk).toBe(false);
    editor.getState().run(enter(0, 'C4'));
    expect(editor.getState().masteryAsk).toBe(true);
    editor.getState().answerMastery(false);
    expect(editor.getState().masteryAsk).toBe(false);
    editor.getState().run(enter(960, 'D4'));
    expect(editor.getState().masteryAsk).toBe(false);
  });

  it('「そのまま残す」：習熟度は変わらない', async () => {
    const { editor } = await setup();
    editor.getState().run(enter(0, 'C4'));
    editor.getState().answerMastery(false);
    expect(editor.getState().phrase!.meta.mastery).toEqual({ '0': 'mastered', '5': 'learning' });
  });

  it('「未習得に戻す」：習熟度を消して保存する（Undoの対象ではない）', async () => {
    const { editor, store, id } = await setup();
    editor.getState().run(enter(0, 'C4'));
    editor.getState().answerMastery(true);
    expect(editor.getState().phrase!.meta.mastery).toBeUndefined();
    editor.getState().undo();
    expect(editor.getState().phrase!.meta.mastery).toBeUndefined();
    await editor.getState().save();
    expect((await store.get(id))!.phrase.meta.mastery).toBeUndefined();
  });

  it('習熟度がないフレーズ・コードだけの変更・上書き移調では聞かない', async () => {
    const a = await setup(false);
    a.editor.getState().run(enter(0, 'C4'));
    expect(a.editor.getState().masteryAsk).toBe(false);

    const b = await setup();
    b.editor.getState().run({ type: 'chord.set', at: 0, chord: { root: { step: 'C', alter: 0 }, kind: 'major' } });
    expect(b.editor.getState().masteryAsk).toBe(false);

    // 上書き移調：音符のある楽譜（run を通さずに置く）を移調しても聞かない
    const c = await setup();
    const ph = c.editor.getState().phrase!;
    const events = ph.score.events.map((e, i) => (i === 0 ? { id: e.id, at: e.at, len: e.len, pitch: P('C4') } : e));
    c.editor.setState({ phrase: { ...ph, score: { ...ph.score, events } } });
    expect(c.editor.getState().run({ type: 'score.transpose', interval: { steps: 1, semitones: 2 }, octave: 0 })).toBe(true);
    expect(c.editor.getState().phrase!.score.events[0]!.pitch).toEqual(P('D4'));
    expect(c.editor.getState().masteryAsk).toBe(false);
  });

  it('答える前に開き直したら、また最初から（次の音符の変更で聞く）', async () => {
    const { editor, id } = await setup();
    editor.getState().run(enter(0, 'C4'));
    editor.getState().answerMastery(false);
    await editor.getState().close();
    await editor.getState().open(id);
    expect(editor.getState().masteryAsk).toBe(false);
    editor.getState().run(enter(960, 'E4'));
    expect(editor.getState().masteryAsk).toBe(true);
  });
});
