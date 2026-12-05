// C2：PCキー → 出すもの（編集コマンド・楽譜を変えない操作）。MuseScore 4と同じ割り当て（設計文書§8の1）
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import type { Command } from '../../../src/core/edit/commands';
import type { Selection } from '../../../src/core/edit/types';
import { newScore } from '../../../src/core/model/new-score';
import type { Score } from '../../../src/core/model/score';
import { keyAction, toggleDot } from '../../../src/input/keyboard';
import type { InputContext } from '../../../src/input/types';
import { measureIndexOf } from '../../../src/screens/MeasureTools';
import { P } from '../core/fixtures';

/** 音を順に入れた楽譜（S2の note.enter を使う） */
function scoreWith(...notes: [string | null, number][]): Score {
  let s = newScore();
  let at = 0;
  for (const [p, len] of notes) {
    const r = apply(s, { type: 'note.enter', at, len, pitch: p ? P(p) : null, mode: 'overwrite' });
    if (!r.ok) throw new Error(r.message);
    s = r.score;
    at += len;
  }
  return s;
}

function context(score: Score, selection: Selection = { kind: 'cursor', at: 0 }, duration = 960): InputContext {
  return { score: () => score, selection: () => selection, duration: () => duration, mode: () => 'overwrite', hits: () => undefined };
}

const press = (ctx: InputContext, key: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {}) =>
  keyAction({ key, ctrlKey: !!mods.ctrl, metaKey: !!mods.meta, shiftKey: !!mods.shift, altKey: !!mods.alt }, ctx);
/** 出たもののうちのコマンド（音を選んで音価キーを押したときは「音価を変える」と「コマンド」の2つが出る） */
const cmd = (a: ReturnType<typeof press>): Command | undefined => {
  const c = (Array.isArray(a) ? a : a ? [a] : []).find((x) => x.kind === 'command');
  return c?.kind === 'command' ? c.command : undefined;
};

describe('音を入れる', () => {
  it('A〜G：カーソル位置に、今の音価で入れる（大文字・小文字どちらでも）', () => {
    const ctx = context(newScore(), { kind: 'cursor', at: 960 }, 480);
    expect(cmd(press(ctx, 'f'))).toEqual({ type: 'note.enter', at: 960, len: 480, pitch: P('F4'), mode: 'overwrite' });
    expect(cmd(press(ctx, 'F'))).toEqual(cmd(press(ctx, 'f')));
  });
  it('0：休符', () => {
    expect(cmd(press(context(newScore()), '0'))).toMatchObject({ type: 'note.enter', pitch: null });
  });
  it('Shift＋音名（MuseScoreでは和音）・Alt＋キーは使わない', () => {
    const ctx = context(newScore());
    expect(press(ctx, 'C', { shift: true })).toBeUndefined();
    expect(press(ctx, 'c', { alt: true })).toBeUndefined();
  });
  it('音を選んでいるときのA〜Gは、その音の高さを変える（note.setPitch）', () => {
    const s = scoreWith(['C4', 960], ['D4', 960]);
    const id = s.events[1]!.id;
    expect(cmd(press(context(s, { kind: 'items', ids: [id] }), 'a'))).toEqual({ type: 'note.setPitch', id, pitch: P('A3') });
  });
});

describe('音価と付点', () => {
  it('1〜7：64分〜全', () => {
    const ctx = context(newScore());
    expect(['1', '2', '3', '4', '5', '6', '7'].map((k) => (press(ctx, k) as { len: number }).len)).toEqual([
      60, 120, 240, 480, 960, 1920, 3840,
    ]);
  });
  it('.：付点を付ける・外す。64分には付けない', () => {
    expect(press(context(newScore(), undefined, 960), '.')).toEqual({ kind: 'setDuration', len: 1440 });
    expect(press(context(newScore(), undefined, 1440), '.')).toEqual({ kind: 'setDuration', len: 960 });
    expect(toggleDot(60)).toBe(60);
    expect(press(context(newScore(), undefined, 60), '.')).toBeUndefined();
  });
});

describe('↑↓（半音）・Ctrl＋↑↓（オクターブ）', () => {
  const s = scoreWith(['C4', 960], ['E4', 960]);
  it('カーソルのときは直前に入れた音が対象', () => {
    const ctx = context(s, { kind: 'cursor', at: 1920 });
    expect(cmd(press(ctx, 'ArrowUp'))).toEqual({ type: 'note.shift', ids: [s.events[1]!.id], by: 'semitone', dir: 1 });
    expect(cmd(press(ctx, 'ArrowDown', { ctrl: true }))).toMatchObject({ by: 'octave', dir: -1 });
    expect(cmd(press(ctx, 'ArrowUp', { meta: true }))).toMatchObject({ by: 'octave', dir: 1 });
  });
  it('選んでいる音が対象。直前が休符・曲頭なら何もしない', () => {
    expect(cmd(press(context(s, { kind: 'items', ids: [s.events[0]!.id] }), 'ArrowUp'))).toMatchObject({ ids: [s.events[0]!.id] });
    expect(press(context(s, { kind: 'cursor', at: 0 }), 'ArrowUp')).toBeUndefined();
    const r = scoreWith(['C4', 960], [null, 960]);
    expect(press(context(r, { kind: 'cursor', at: 1920 }), 'ArrowUp')).toBeUndefined();
  });
  it('小節をまたいでタイで分かれた音は、片を全部まとめて対象にする', () => {
    const t = scoreWith(['C4', 960], ['D4', 960], ['E4', 960], ['F4', 1920]);
    const fs = t.events.filter((e) => e.pitch?.step === 'F');
    expect(fs).toHaveLength(2);
    expect(cmd(press(context(t, { kind: 'cursor', at: 4800 }), 'ArrowUp'))).toMatchObject({ ids: fs.map((e) => e.id) });
  });
});

describe('J・Delete・← →・Esc', () => {
  const s = scoreWith(['G#4', 960], ['A4', 960]);
  it('J：綴り替え（G♯4 ⇄ A♭4。G4 → F𝄪4 → A𝄫4 → G4）', () => {
    const id = s.events[0]!.id;
    const respell = (pitch: string) => {
      const t = { ...s, events: s.events.map((e) => (e.id === id ? { ...e, pitch: P(pitch) } : e)) };
      return cmd(press(context(t, { kind: 'items', ids: [id] }), 'j'));
    };
    expect(respell('G#4')).toEqual({ type: 'note.respell', id, pitch: P('Ab4') });
    expect(respell('Ab4')).toMatchObject({ pitch: P('G#4') });
    expect(['G4', 'F##4', 'Abb4'].map(respell)).toMatchObject([
      { pitch: P('F##4') },
      { pitch: P('Abb4') },
      { pitch: P('G4') },
    ]);
  });
  it('Delete／Backspace：選んだ音、なければ直前の音（休符も）を消す', () => {
    const ids = [s.events[1]!.id];
    expect(cmd(press(context(s, { kind: 'items', ids }), 'Delete'))).toEqual({ type: 'note.delete', ids, mode: 'overwrite' });
    expect(cmd(press(context(s, { kind: 'cursor', at: 1920 }), 'Backspace'))).toMatchObject({ ids });
    expect(press(context(s, { kind: 'cursor', at: 0 }), 'Backspace')).toBeUndefined();
  });
  it('← →：カーソルを前・次の音の頭へ。曲頭・曲の終わりで止まる', () => {
    const move = (sel: Selection, key: string) => press(context(s, sel), key);
    expect(move({ kind: 'cursor', at: 1920 }, 'ArrowLeft')).toEqual({ kind: 'select', selection: { kind: 'cursor', at: 960 } });
    expect(move({ kind: 'cursor', at: 0 }, 'ArrowRight')).toEqual({ kind: 'select', selection: { kind: 'cursor', at: 960 } });
    expect(move({ kind: 'cursor', at: 0 }, 'ArrowLeft')).toBeUndefined();
    expect(move({ kind: 'cursor', at: 3840 * 4 }, 'ArrowRight')).toBeUndefined();
    expect(move({ kind: 'items', ids: [s.events[1]!.id] }, 'ArrowRight')).toEqual({ kind: 'select', selection: { kind: 'cursor', at: 1920 } });
  });
  it('Esc：選択をやめて、選んでいた音の位置のカーソルに戻る', () => {
    expect(press(context(s, { kind: 'items', ids: [s.events[1]!.id] }), 'Escape')).toEqual({
      kind: 'select',
      selection: { kind: 'cursor', at: 960 },
    });
  });
});

describe('Ctrl（Macは⌘）との組み合わせ', () => {
  const ctx = context(newScore());
  it('Z：Undo、Y・Shift＋Z：Redo、C：コピー、S：保存', () => {
    expect(press(ctx, 'z', { ctrl: true })).toEqual({ kind: 'undo' });
    expect(press(ctx, 'y', { ctrl: true })).toEqual({ kind: 'redo' });
    expect(press(ctx, 'Z', { meta: true, shift: true })).toEqual({ kind: 'redo' });
    expect(press(ctx, 'c', { meta: true })).toEqual({ kind: 'copy' });
    expect(press(ctx, 's', { ctrl: true })).toEqual({ kind: 'save' });
  });
  it('割り当てのない組み合わせ（Ctrl＋Aなど）はブラウザーに任せる', () => {
    expect(press(ctx, 'a', { ctrl: true })).toBeUndefined();
    expect(press(ctx, 'r', { meta: true })).toBeUndefined();
  });
});

describe('区間（A5）', () => {
  it('Shift＋→・←：音の境目ごとに区間を広げる・縮める', () => {
    const s = scoreWith(['C4', 960], ['D4', 960], ['E4', 960]);
    expect(press(context(s, { kind: 'cursor', at: 960 }), 'ArrowRight', { shift: true })).toEqual({
      kind: 'select',
      selection: { kind: 'range', from: 960, to: 1920 },
    });
    expect(press(context(s, { kind: 'range', from: 960, to: 2880 }), 'ArrowLeft', { shift: true })).toEqual({
      kind: 'select',
      selection: { kind: 'range', from: 960, to: 1920 },
    });
  });
  it('Ctrl＋V：貼り付け。区間を選んでDelete：区間を消す', () => {
    const s = scoreWith(['C4', 960], ['D4', 960]);
    expect(press(context(s), 'v', { ctrl: true })).toEqual({ kind: 'paste' });
    expect(cmd(press(context(s, { kind: 'range', from: 0, to: 1920 }), 'Delete'))).toEqual({
      type: 'range.delete',
      from: 0,
      to: 1920,
      mode: 'overwrite',
    });
  });
});

// レビュー（Phase 1）の直し：キーとツールバーのボタンで動きをそろえる・前打音やコードを選んだときもキーが効く
describe('音を選んでいるときの音価・付点・休符（ボタンと同じ。MuseScoreと同じ）', () => {
  const s = scoreWith(['C4', 960], ['D4', 960]);
  const id = s.events[1]!.id;
  const picked = context(s, { kind: 'items', ids: [id] });
  it('1〜7：選んだ音の長さを変え、次に入れる音価も変える', () => {
    expect(press(picked, '6')).toEqual([
      { kind: 'setDuration', len: 1920 },
      { kind: 'command', command: { type: 'note.setLength', id, len: 1920, mode: 'overwrite' } },
    ]);
  });
  it('.：選んだ音に付点を付ける', () => {
    expect(cmd(press(picked, '.'))).toEqual({ type: 'note.setLength', id, len: 1440, mode: 'overwrite' });
  });
  it('0：選んだ音を休符にする', () => {
    expect(cmd(press(picked, '0'))).toEqual({ type: 'note.delete', ids: [id], mode: 'overwrite' });
  });
  it('カーソルのときは今までどおり（音価だけ変わる）', () => {
    expect(press(context(s, { kind: 'cursor', at: 0 }), '6')).toEqual({ kind: 'setDuration', len: 1920 });
  });
});

describe('前打音・コードを選んでいるとき', () => {
  let s = scoreWith(['C4', 960], ['D4', 960]);
  const main = s.events[1]!.id;
  const g = apply(s, { type: 'grace.add', id: main, pitch: P('C#4'), slash: true });
  if (!g.ok) throw new Error(g.message);
  s = g.score;
  const graceId = s.events[1]!.graces![0]!.id;
  const c = apply(s, { type: 'chord.set', at: 1920, chord: { root: { step: 'C', alter: 0 }, kind: 'major' } });
  if (!c.ok) throw new Error(c.message);
  s = c.score;
  const grace = context(s, { kind: 'items', ids: [graceId] });
  const chord = context(s, { kind: 'items', ids: [s.chords[0]!.id] });
  it('Esc・←→：その位置の入力カーソルに戻る', () => {
    for (const key of ['Escape', 'ArrowLeft', 'ArrowRight']) {
      expect(press(grace, key)).toEqual({ kind: 'select', selection: { kind: 'cursor', at: 960 } });
      expect(press(chord, key)).toEqual({ kind: 'select', selection: { kind: 'cursor', at: 1920 } });
    }
  });
  it('小節の欄は、選んだ前打音・コードのある小節を指す（1小節目に飛ばない）', () => {
    const far = apply(s, { type: 'chord.set', at: 3840 + 960, chord: { root: { step: 'G', alter: 0 }, kind: 'dominant' } });
    if (!far.ok) throw new Error(far.message);
    expect(measureIndexOf(far.score, { kind: 'items', ids: [far.score.chords[1]!.id] })).toBe(1);
    expect(measureIndexOf(s, { kind: 'items', ids: [graceId] })).toBe(0);
  });
  it('Delete：選んだ前打音を外す', () => {
    expect(cmd(press(grace, 'Delete'))).toEqual({ type: 'grace.remove', graceId });
  });
});
