// 編集の状態：入力 → 楽譜が変わる → 2秒止まったら自動保存。再生はボタンの流れの中で同期で始まる
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Player } from '../../../src/audio/types';
import { AUTOSAVE_MS, READ_ONLY_MESSAGE, createEditorStore } from '../../../src/state/editor';
import type { PhraseStore } from '../../../src/storage/types';
import { putRaw } from '../storage/helpers';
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
    update: () => {},
    onSession: () => () => {},
    onSegment: () => () => {},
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
    expect(saved?.phrase.title).toBe('Donna Lee 冒頭');
    expect(saved?.phrase.score.events.some((e) => e.pitch)).toBe(true);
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
    expect((await store.get('p1'))?.phrase.score).toEqual(editor.getState().phrase?.score);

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

  it('再生ボタン（P2）：楽譜と設定を渡せば、それで鳴らす（練習タブの一時移調・BPM）。省略ならBPM 120', async () => {
    const { editor, player, load } = setup();
    await load();
    editor.getState().togglePlay();
    expect(player.play).toHaveBeenLastCalledWith(editor.getState().phrase!.score, { bpm: 120 });
    editor.getState().togglePlay();
    const other = structuredClone(editor.getState().phrase!.score);
    const options = { bpm: 90, swing: 0.67, metronome: true, countIn: 1 as const, loop: { from: 0, to: 3840 } };
    editor.getState().togglePlay({ score: other, options });
    expect(player.play).toHaveBeenLastCalledWith(other, options);
  });
});

describe('開く・閉じるの順番と失敗（不具合7、Phase 2設計§4.4）', () => {
  /** get を手で止められる保存の窓口（通信の遅いクラウドの代わり） */
  function slow(base: PhraseStore) {
    const waits = new Map<string, () => void>();
    let failSave = false;
    const store: PhraseStore = {
      ...base,
      async get(id) {
        await new Promise<void>((r) => waits.set(id, r));
        return base.get(id);
      },
      async save(p) {
        if (failSave) throw new Error('書き込めません（容量がいっぱい）');
        return base.save(p);
      },
    };
    return { store, release: (id: string) => waits.get(id)?.(), failSave: (v: boolean) => (failSave = v) };
  }
  const player: Player = { play: () => Promise.resolve(), stop: () => {}, onPosition: () => () => {}, update: () => {}, onSession: () => () => {}, onSegment: () => () => {} };
  const two = async () => {
    const base = createLocalStore(`order-${++n}`, { legacy: null });
    await createPhrase(base, { ...DEFAULT_NEW, title: 'A' }, { newId: () => 'a' });
    await createPhrase(base, { ...DEFAULT_NEW, title: 'B' }, { newId: () => 'b' });
    const s = slow(base);
    return { ...s, editor: createEditorStore({ store: s.store, player }) };
  };

  it('Aを開いている途中でBを開くと、後から読み終わったAは捨ててBが開く', async () => {
    const { editor, release } = await two();
    const a = editor.getState().open('a');
    await new Promise((r) => setTimeout(r, 10));
    const b = editor.getState().open('b');
    await new Promise((r) => setTimeout(r, 10));
    release('b');
    expect(await b).toBe(true);
    release('a');
    expect(await a).toBe(false);
    expect(editor.getState().phrase?.title).toBe('B');
  });

  it('開いている途中で閉じる（一覧へ戻る）と、読み終わっても開かない', async () => {
    const { editor, release } = await two();
    const a = editor.getState().open('a');
    await new Promise((r) => setTimeout(r, 10));
    await editor.getState().close();
    release('a');
    expect(await a).toBe(false);
    expect(editor.getState().phrase).toBeNull();
  });

  it('前のフレーズの保存に失敗したら、次を開かずに理由を出す。保存できれば次へ進める', async () => {
    const { editor, release, failSave } = await two();
    const a = editor.getState().open('a');
    await new Promise((r) => setTimeout(r, 10));
    release('a');
    await a;
    editor.getState().run({ type: 'note.enter', at: 0, len: 960, pitch: P('C4'), mode: 'overwrite' });
    failSave(true);
    expect(await editor.getState().open('b')).toBe(false);
    expect(editor.getState().phrase?.title).toBe('A');
    expect(editor.getState().status).toBe('error');
    expect(editor.getState().message).toContain('もう一度保存');
    expect(editor.getState().message).toContain('容量がいっぱい');
    expect(await editor.getState().close()).toBe(false);
    expect(editor.getState().phrase?.title).toBe('A');
    // 直ったら、もう一度保存して次へ
    failSave(false);
    await editor.getState().save();
    expect(editor.getState().status).toBe('saved');
    const b = editor.getState().open('b');
    await new Promise((r) => setTimeout(r, 10));
    release('b');
    expect(await b).toBe(true);
    expect(editor.getState().phrase?.title).toBe('B');
  });
});

describe('読むだけ（新しい版のデータ、Phase 2設計§3.3の①）', () => {
  it('開けて楽譜は見えるが、編集・名前変更・保存はしない', async () => {
    const base = createLocalStore(`ro-${++n}`, { legacy: null });
    const p = await createPhrase(base, DEFAULT_NEW, { newId: () => 'r' });
    await putRaw(`ro-${n}`, 'phrases', [{ ...p, schema: 3 }]);
    const player: Player = { play: () => Promise.resolve(), stop: () => {}, onPosition: () => () => {}, update: () => {}, onSession: () => () => {}, onSegment: () => () => {} };
    const editor = createEditorStore({ store: base, player });
    expect(await editor.getState().open('r')).toBe(true);
    expect(editor.getState().readOnly).toBe(true);
    expect(editor.getState().phrase?.score).toEqual(p.score);
    expect(editor.getState().run({ type: 'note.enter', at: 0, len: 960, pitch: P('C4'), mode: 'overwrite' })).toBe(false);
    expect(editor.getState().message).toBe(READ_ONLY_MESSAGE);
    editor.getState().rename('変える');
    expect(editor.getState().phrase?.title).toBe(p.title);
    expect(editor.getState().status).toBe('saved');
    expect(await editor.getState().close()).toBe(true);
    expect((await base.get('r'))?.phrase.schema).toBe(3);
  });
});

describe('情報（メタデータ）の変更（L2）', () => {
  it('変えると未保存→保存される。Undoの履歴には入らない。コード進行は保存のときに楽譜から作り直す', async () => {
    const { store, editor, load } = setup();
    await load();
    editor.getState().run({ type: 'chord.set', at: 0, chord: { root: { step: 'D', alter: 0 }, kind: 'minor-seventh' } });
    const past = editor.getState().past.length;
    const meta = editor.getState().phrase!.meta;
    editor.getState().setMeta({ ...meta, performer: 'J.J. Johnson', tags: ['ビバップ'], progression: '手で書いた' });
    expect(editor.getState().status).toBe('dirty');
    expect(editor.getState().past.length).toBe(past);
    await editor.getState().save();
    expect(editor.getState().status).toBe('saved');
    const saved = (await store.get('p1'))!.phrase.meta;
    expect(saved.performer).toBe('J.J. Johnson');
    expect(saved.tags).toEqual(['ビバップ']);
    expect(saved.progression).toBe('D-7');
    expect(editor.getState().phrase!.meta.progression).toBe('D-7');
  });

  it('保存している最中に情報を変えても、その変更は消えない（未保存のまま残り、次の保存で入る）', async () => {
    const { store, editor, load } = setup();
    await load();
    const meta = editor.getState().phrase!.meta;
    editor.getState().setMeta({ ...meta, performer: 'A' });
    const saving = editor.getState().save();
    editor.getState().setMeta({ ...editor.getState().phrase!.meta, song: 'B' });
    await saving;
    expect(editor.getState().phrase!.meta.song).toBe('B');
    expect(editor.getState().status).toBe('dirty');
    await editor.getState().save();
    expect((await store.get('p1'))!.phrase.meta).toMatchObject({ performer: 'A', song: 'B' });
  });

  it('読むだけのフレーズは変えられない', async () => {
    const base = createLocalStore(`ro-${++n}`, { legacy: null });
    const p = await createPhrase(base, DEFAULT_NEW, { newId: () => 'r' });
    await putRaw(`ro-${n}`, 'phrases', [{ ...p, schema: 3 }]);
    const player: Player = { play: () => Promise.resolve(), stop: () => {}, onPosition: () => () => {}, update: () => {}, onSession: () => () => {}, onSegment: () => () => {} };
    const editor = createEditorStore({ store: base, player });
    await editor.getState().open('r');
    editor.getState().setMeta({ ...p.meta, performer: 'X' });
    expect(editor.getState().phrase?.meta.performer).toBe('');
    expect(editor.getState().message).toBe(READ_ONLY_MESSAGE);
  });
});
