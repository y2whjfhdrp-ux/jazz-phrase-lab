// G2：開いているフレーズが外から変わったとき（Phase 2設計§4.2）。
// 別のタブの代わりに、同じDBをもう1つの窓口（createLocalStore）で開いて書き込む。
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type { Player } from '../../../src/audio/types';
import { CONFLICT_MESSAGE, EXTERNAL_MESSAGE, TYPING_RECHECK_MS, createEditorStore } from '../../../src/state/editor';
import { createLocalStore } from '../../../src/storage/local';
import { DEFAULT_NEW, createPhrase } from '../../../src/library/phrases';
import type { Phrase } from '../../../src/storage/types';
import { P } from '../core/fixtures';

let n = 0;
const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const C4 = { type: 'note.enter', at: 0, len: 960, pitch: P('C4'), mode: 'overwrite' } as const;

async function setup() {
  const dbName = `editor-ext-${++n}`;
  const store = createLocalStore(dbName, { legacy: null });
  /** 別のタブ（別の端末から取り込んだ同期の部品）の代わり */
  const other = createLocalStore(dbName, { legacy: null });
  const player: Player = { play: vi.fn(() => Promise.resolve()), stop: vi.fn(), onPosition: () => () => {}, update: () => {}, onSession: () => () => {}, onSegment: () => () => {} };
  let typing = false;
  const editor = createEditorStore({ store, player, isTyping: () => typing });
  await createPhrase(store, DEFAULT_NEW, { newId: () => 'p1' });
  await editor.getState().open('p1');
  await wait();
  /** 別のタブで中身を書き換える */
  const change = async (f: (p: Phrase) => Phrase) => {
    const got = await other.get('p1');
    await other.save(f(got!.phrase));
    await wait();
  };
  /** 同期の部品の取り込みの代わり：同期の記録ごと書く（保存の窓口を通さない） */
  const pulled = async (f: (p: Phrase) => Phrase) => {
    const got = await other.get('p1');
    const { db, put } = other.internals;
    await db.transaction('rw', [db.phrases, db.heads], () => put(f(got!.phrase) as never));
    await wait();
  };
  return { store, other, editor, player, change, pulled, setTyping: (v: boolean) => (typing = v) };
}

describe('外からの変更の取り込み（state/editor、G2）', () => {
  it('未保存の編集がなければ入れ替える。Undoの履歴は空になり、お知らせが出る', async () => {
    const { editor, change } = await setup();
    // 自分で1音入れて保存（Undoの履歴が1つある）
    editor.getState().run(C4);
    await editor.getState().save();
    await wait();
    expect(editor.getState().past.length).toBe(1);
    expect(editor.getState().message).toBe('');
    await change((p) => ({ ...p, title: '別の端末で直した' }));
    const s = editor.getState();
    expect(s.phrase?.title).toBe('別の端末で直した');
    expect(s.past).toEqual([]);
    expect(s.future).toEqual([]);
    expect(s.message).toBe(EXTERNAL_MESSAGE);
    expect(s.status).toBe('saved');
    // Undoしても何も起きない（別の端末の変更を消さない）
    s.undo();
    expect(editor.getState().phrase?.title).toBe('別の端末で直した');
    expect(editor.getState().phrase?.score.events.some((e) => e.pitch)).toBe(true);
  });

  it('自分の保存の知らせでは、何も入れ替えない（履歴もお知らせもそのまま）', async () => {
    const { editor } = await setup();
    editor.getState().run(C4);
    await editor.getState().save();
    await wait(150);
    expect(editor.getState().past.length).toBe(1);
    expect(editor.getState().message).toBe('');
  });

  it('選んでいた音が新しい楽譜に残っていれば、選んだまま', async () => {
    const { editor, change } = await setup();
    editor.getState().run(C4);
    await editor.getState().save();
    await wait();
    const id = editor.getState().phrase!.score.events.find((e) => e.pitch)!.id;
    editor.getState().dispatch({ kind: 'select', selection: { kind: 'items', ids: [id] } });
    await change((p) => ({ ...p, title: '名前だけ変えた' }));
    expect(editor.getState().selection).toEqual({ kind: 'items', ids: [id] });
    // 選んでいた音が消えたら、頭のカーソル
    await change((p) => ({ ...p, score: { ...p.score, events: p.score.events.map((e) => (e.id === id ? { ...e, id: 'x1' } : e)) } }));
    expect(editor.getState().selection).toEqual({ kind: 'cursor', at: 0 });
  });

  it('未保存の編集があれば入れ替えない。保存すると、こちらの版は古い版をもとにした送信待ちになる（送ると競合）', async () => {
    const { editor, store, pulled } = await setup();
    const rev = editor.getState().phrase!.sync.rev;
    editor.getState().run(C4);
    expect(editor.getState().status).toBe('dirty');
    // 同期の部品が取り込んだ（クラウドの版が進んだ）ことにする
    await pulled((p) => ({ ...p, title: '取り込んだ', sync: { ...p.sync, rev: 5, dirty: false, from: 'cloud' } }));
    expect(editor.getState().phrase?.title).toBe('無題のフレーズ');
    expect(editor.getState().past.length).toBe(1);
    await editor.getState().save();
    await wait();
    const saved = (await store.get('p1'))!.phrase;
    expect(saved.title).toBe('無題のフレーズ');
    expect(saved.score.events.some((e) => e.pitch)).toBe(true);
    // 画面が見ていた版のまま送る（クラウドは競合として残す。黙って上書きしない）
    expect(saved.sync.rev).toBe(rev);
    expect(saved.sync.dirty).toBe(true);
    expect(editor.getState().past.length).toBe(1);
  });

  it('送ったら競合になった（端末のDBがクラウドの版に戻った）：クラウドの版を出し、競合のお知らせ', async () => {
    const { editor, pulled } = await setup();
    editor.getState().run(C4);
    await editor.getState().save();
    await wait();
    await pulled((p) => ({ ...p, title: 'クラウドの版', sync: { ...p.sync, rev: 3, dirty: false, conflict: true, from: 'cloud' } }));
    const s = editor.getState();
    expect(s.phrase?.title).toBe('クラウドの版');
    expect(s.phrase?.sync.conflict).toBe(true);
    expect(s.message).toBe(CONFLICT_MESSAGE);
    expect(s.past).toEqual([]);
  });

  it('中身が同じで同期の記録だけ変わった（競合が片付いた）：記録だけ新しくし、履歴は残す', async () => {
    const { editor, pulled } = await setup();
    editor.getState().run(C4);
    await editor.getState().save();
    await wait();
    await pulled((p) => ({ ...p, sync: { ...p.sync, rev: 7, dirty: false, conflict: true, from: 'cloud' } }));
    expect(editor.getState().phrase?.sync.conflict).toBe(true);
    expect(editor.getState().past.length).toBe(1);
    expect(editor.getState().message).toBe('');
  });

  it('文字の欄で入力している途中は待ち、欄を離れたら取り込む', async () => {
    const { editor, change, setTyping } = await setup();
    setTyping(true);
    await change((p) => ({ ...p, title: '入力中に届いた' }));
    expect(editor.getState().phrase?.title).toBe('無題のフレーズ');
    setTyping(false);
    await wait(TYPING_RECHECK_MS + 150);
    expect(editor.getState().phrase?.title).toBe('入力中に届いた');
  });

  it('入力の途中に名前を決めた（未保存になった）なら、待っていた変更は取り込まない', async () => {
    const { editor, change, setTyping } = await setup();
    setTyping(true);
    await change((p) => ({ ...p, title: '別の端末の名前' }));
    editor.getState().rename('こちらで打った名前');
    setTyping(false);
    await wait(TYPING_RECHECK_MS + 150);
    expect(editor.getState().phrase?.title).toBe('こちらで打った名前');
  });

  it('閉じた後・別のフレーズを開いた後は、前のフレーズの知らせを受け取らない', async () => {
    const { editor, store, change } = await setup();
    await createPhrase(store, DEFAULT_NEW, { newId: () => 'p2' });
    await editor.getState().open('p2');
    await change((p) => ({ ...p, title: '前のフレーズ' }));
    expect(editor.getState().phrase?.id).toBe('p2');
    expect(editor.getState().message).toBe('');
    await editor.getState().close();
    await change((p) => ({ ...p, title: '閉じた後' }));
    expect(editor.getState().phrase).toBeNull();
  });

  it('再生中に入れ替えたら、再生を止める', async () => {
    const { editor, player, change } = await setup();
    editor.getState().togglePlay();
    expect(editor.getState().playing).toBe(true);
    await change((p) => ({ ...p, title: "再生中" }));
    expect(player.stop).toHaveBeenCalled();
    expect(editor.getState().playing).toBe(false);
  });
});
