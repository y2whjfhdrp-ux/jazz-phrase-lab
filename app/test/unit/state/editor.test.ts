// 編集の状態：入力 → 楽譜が変わる → 2秒止まったら自動保存。再生はボタンの流れの中で同期で始まる
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Player } from '../../../src/audio/types';
import { AUTOSAVE_MS, createEditorStore } from '../../../src/state/editor';
import { createLocalStore } from '../../../src/storage/local';
import { DEFAULT_NEW, createPhrase } from '../../../src/library/phrases';
import { P } from '../core/fixtures';

let n = 0;
function setup() {
  const store = createLocalStore(`editor-${++n}`);
  const calls: string[] = [];
  const player: Player = {
    play: vi.fn(() => {
      calls.push('play');
      return Promise.resolve();
    }),
    stop: vi.fn(() => calls.push('stop')),
    onPosition: () => () => {},
  };
  const editor = createEditorStore({ store, player });
  const load = async () => {
    await createPhrase(store, DEFAULT_NEW, { newId: () => 'p1' });
    await editor.getState().open('p1');
  };
  return { store, editor, player, calls, load };
}
afterEach(() => vi.useRealTimers());

describe('編集の状態（state/editor）', () => {
  it('開くと保存済みの状態で始まる。無いidは理由を出す', async () => {
    const { editor, load } = setup();
    await load();
    expect(editor.getState().status).toBe('saved');
    expect(editor.getState().phrase?.title).toBe('無題のフレーズ');
    const other = setup().editor;
    await other.getState().open('nothing');
    expect(other.getState().phrase).toBeNull();
    expect(other.getState().message).toContain('見つかりません');
  });

  it('名前を変えると未保存→自動保存。閉じるときは2秒待たずに保存して、履歴も空にする', async () => {
    const { store, editor, load } = setup();
    await load();
    editor.getState().rename('  Donna Lee 冒頭  ');
    expect(editor.getState().phrase?.title).toBe('Donna Lee 冒頭');
    expect(editor.getState().status).toBe('dirty');
    editor.getState().run({ type: 'note.enter', at: 0, len: 960, pitch: P('C4'), mode: 'overwrite' });
    await editor.getState().close();
    expect(editor.getState().phrase).toBeNull();
    expect(editor.getState().past).toEqual([]);
    const saved = await store.get('p1');
    expect(saved?.title).toBe('Donna Lee 冒頭');
    expect(saved?.score.events.some((e) => e.pitch)).toBe(true);
    // 空白だけの名前は受け付けない
    await editor.getState().open('p1');
    editor.getState().rename('   ');
    expect(editor.getState().phrase?.title).toBe('Donna Lee 冒頭');
  });

  it('入力すると「未保存」、2秒止まると保存して「保存済み」。次に開くと同じ楽譜', async () => {
    const { store, editor, load } = setup();
    await load();
    vi.useFakeTimers();
    editor.getState().run({ type: 'note.enter', at: 0, len: 960, pitch: P('C4'), mode: 'overwrite' });
    expect(editor.getState().status).toBe('dirty');
    expect(editor.getState().selection).toEqual({ kind: 'cursor', at: 960 });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS - 100);
    expect(editor.getState().status).toBe('dirty');
    await vi.advanceTimersByTimeAsync(200);
    vi.useRealTimers();
    await vi.waitFor(() => expect(editor.getState().status).toBe('saved'));
    expect((await store.get('p1'))?.score).toEqual(editor.getState().phrase?.score);

    const again = createEditorStore({ store, player: setup().player });
    await again.getState().open('p1');
    expect(again.getState().phrase?.score).toEqual(editor.getState().phrase?.score);
  });

  it('断られた編集は楽譜を変えず、理由を出す', async () => {
    const { editor, load } = setup();
    await load();
    const before = editor.getState().phrase?.score;
    // 挿入は音符・休符の頭だけ（A1）。空の楽譜の480は頭ではないので断られる
    expect(editor.getState().run({ type: 'note.enter', at: 480, len: 960, pitch: P('C4'), mode: 'insert' })).toBe(false);
    expect(editor.getState().phrase?.score).toBe(before);
    expect(editor.getState().message).toContain('挿入');
  });

  it('再生ボタン：play は呼んだその場で（awaitの前に）呼ばれる。もう一度で停止', async () => {
    const { editor, calls, load } = setup();
    await load();
    editor.getState().togglePlay();
    expect(calls).toEqual(['play']); // 同期で呼ばれている（iPadの決まり）
    expect(editor.getState().playing).toBe(true);
    editor.getState().togglePlay();
    expect(calls).toEqual(['play', 'stop']);
    expect(editor.getState().playing).toBe(false);
  });
});
