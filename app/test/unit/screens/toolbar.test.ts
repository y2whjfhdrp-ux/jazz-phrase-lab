// E1：入力ツールバー・記譜ボタンの中身。ボタン → 出すもの → apply で楽譜がどう変わるかまで確かめる
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import type { Selection } from '../../../src/core/edit/types';
import { newScore } from '../../../src/core/model/new-score';
import type { Score } from '../../../src/core/model/score';
import type { InputAction, InputContext } from '../../../src/input/types';
import { describeSelection } from '../../../src/screens/selection-info';
import * as T from '../../../src/screens/toolbar-actions';
import { P } from '../core/fixtures';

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
function context(score: Score, selection: Selection, duration = 960, mode: 'overwrite' | 'insert' = 'overwrite'): InputContext {
  return { score: () => score, selection: () => selection, duration: () => duration, mode: () => mode, hits: () => undefined };
}
/** 出したコマンドを実行した楽譜（断られたら理由で失敗させる） */
function run(score: Score, a: InputAction | InputAction[] | undefined): Score {
  const list = Array.isArray(a) ? a : a ? [a] : [];
  const c = list.find((x) => x.kind === 'command');
  if (!c || c.kind !== 'command') throw new Error('コマンドが出ていません');
  const r = apply(score, c.command);
  if (!r.ok) throw new Error(r.message);
  return r.score;
}
const pitches = (s: Score) => s.events.map((e) => (e.pitch ? `${e.pitch.step}${['𝄫', '♭', '', '♯', '𝄪'][e.pitch.alter + 2]}${e.pitch.octave}` : 'r'));
/** 音符だけ（休符の分け方は分け直しの規則しだいなので見ない） */
const notes = (s: Score) => pitches(s).filter((x) => x !== 'r');
const sel = (s: Score, i: number): Selection => ({ kind: 'items', ids: [s.events[i]!.id] });
const after = (at: number): Selection => ({ kind: 'cursor', at });

describe('音価・付点', () => {
  it('カーソルのときは次に入れる音価だけ変える', () => {
    const s = scoreWith(['C4', 960]);
    expect(T.durationActions(context(s, after(960)), 480)).toEqual([{ kind: 'setDuration', len: 480 }]);
  });
  it('音を1つ選んでいれば、その音の長さも変える', () => {
    const s = scoreWith(['C4', 960], ['D4', 960]);
    const out = run(s, T.durationActions(context(s, sel(s, 0)), 480));
    expect(out.events[0]).toMatchObject({ len: 480, pitch: P('C4') });
  });
  it('付点：選んだ4分が付点4分になる。カーソルなら次の音価に付く・外れる', () => {
    const s = scoreWith(['C4', 960], ['D4', 960]);
    expect(run(s, T.dotActions(context(s, sel(s, 0)))).events[0]!.len).toBe(1440);
    expect(T.dotActions(context(s, after(1920), 480))).toEqual([{ kind: 'setDuration', len: 720 }]);
    expect(T.dotActions(context(s, after(1920), 720))).toEqual([{ kind: 'setDuration', len: 480 }]);
  });
});

describe('休符・削除', () => {
  it('休符：カーソルなら休符を入れる、音を選んでいれば休符にする', () => {
    const s = scoreWith(['C4', 960], ['D4', 960]);
    const r1 = run(s, T.restAction(context(s, after(1920))));
    expect(r1.events.find((e) => e.at === 1920)).toMatchObject({ rest: true });
    expect(notes(r1)).toEqual(['C4', 'D4']);
    const r2 = run(s, T.restAction(context(s, sel(s, 0))));
    expect(pitches(r2).slice(0, 2)).toEqual(['r', 'D4']);
  });
  it('削除：直前に入れた音を消す（挿入モードは後ろを詰める）', () => {
    const s = scoreWith(['C4', 960], ['D4', 960], ['E4', 960]);
    expect(notes(run(s, T.deleteAction(context(s, after(2880)))))).toEqual(['C4', 'D4']);
    expect(pitches(run(s, T.deleteAction(context(s, sel(s, 0), 960, 'insert')))).slice(0, 2)).toEqual(['D4', 'E4']);
  });
});

describe('高さ', () => {
  it('▲▼：半音（上は♯、下は♭）', () => {
    const s = scoreWith(['C4', 960]);
    expect(pitches(run(s, T.shiftAction(context(s, after(960)), 1)))[0]).toBe('C♯4');
    expect(pitches(run(s, T.shiftAction(context(s, after(960)), -1)))[0]).toBe('B3');
  });
  it('♯♭♮：音名はそのままで臨時記号だけ替える。同じなら何もしない', () => {
    const s = scoreWith(['B4', 960]);
    expect(pitches(run(s, T.accidentalAction(context(s, sel(s, 0)), -1)))[0]).toBe('B♭4');
    expect(pitches(run(s, T.accidentalAction(context(s, sel(s, 0)), 1)))[0]).toBe('B♯4');
    expect(T.accidentalAction(context(s, sel(s, 0)), 0)).toBeUndefined();
  });
  it('綴り：G♯ → A♭', () => {
    const s = scoreWith(['G#4', 960]);
    expect(pitches(run(s, T.respellAction(context(s, sel(s, 0)))))[0]).toBe('A♭4');
  });
  it('休符しかなければ何も出さない', () => {
    const s = scoreWith([null, 960]);
    expect(T.shiftAction(context(s, after(960)), 1)).toBeUndefined();
    expect(T.tieAction(context(s, after(960)))).toBeUndefined();
  });
});

describe('タイ・3連', () => {
  it('タイ（入力中）：直前の2つの音をつなぐ（小節内は2分1つにまとまる：A2の決まり）', () => {
    const s = scoreWith(['C4', 960], ['C4', 960]);
    expect(T.tieAction(context(s, after(960)))).toBeUndefined();
    const tied = run(s, T.tieAction(context(s, after(1920))));
    expect(tied.events[0]).toMatchObject({ len: 1920, pitch: P('C4') });
  });
  it('タイ：小節線をまたぐタイは、選んだ片でもう一度押すと外れる', () => {
    const s = scoreWith([null, 2880], ['C4', 960], ['C4', 960]);
    const tied = run(s, T.tieAction(context(s, sel(s, 1))));
    const i = tied.events.findIndex((e) => e.tie?.start);
    expect(i).toBeGreaterThan(-1);
    const untied = run(tied, T.tieAction(context(tied, sel(tied, i))));
    expect(untied.events.some((e) => e.tie)).toBe(false);
  });
  it('3連（カーソル）：今の音価（8分）の3連を4分の長さに作る', () => {
    const s = scoreWith(['C4', 960]);
    const out = run(s, T.tripletAction(context(s, after(960), 480)));
    const tup = out.events.filter((e) => e.tuplet);
    expect(tup.map((e) => [e.at, e.len])).toEqual([
      [960, 320],
      [1280, 320],
      [1600, 320],
    ]);
  });
  it('3連（音を選ぶ）：4分を8分3連に分け、最初の音は高さを残す。連符の音ならやめる', () => {
    const s = scoreWith(['C4', 960], ['D4', 960]);
    const out = run(s, T.tripletAction(context(s, sel(s, 1))));
    expect(pitches(out).slice(0, 4)).toEqual(['C4', 'D4', 'r', 'r']);
    expect(out.events[1]!.tuplet).toMatchObject({ actual: 3, normal: 2 });
    const back = run(out, T.tripletAction(context(out, sel(out, 1))));
    expect(back.events.some((e) => e.tuplet)).toBe(false);
  });
  it('付点の音は3連にできず、理由が出る', () => {
    const s = scoreWith(['C4', 1440]);
    const a = T.tripletAction(context(s, sel(s, 0)));
    const r = a?.kind === 'command' ? apply(s, a.command) : undefined;
    expect(r?.ok).toBe(false);
  });
});

describe('記譜ボタン（右パネル・下のシート）', () => {
  it('奏法：付ける・外す', () => {
    const s = scoreWith(['C4', 960]);
    const on = run(s, T.articAction(context(s, sel(s, 0)), 'staccato'));
    expect(on.events[0]!.artic).toEqual(['staccato']);
    expect(run(on, T.articAction(context(on, sel(on, 0)), 'staccato')).events[0]!.artic).toBeUndefined();
  });
  it('前打音：主音の半音下（E→D♯、C→B、F→E、A♭→G）。外すと元に戻る', () => {
    expect(T.halfStepBelow(P('E4'))).toEqual(P('D#4'));
    expect(T.halfStepBelow(P('C4'))).toEqual(P('B3'));
    expect(T.halfStepBelow(P('F4'))).toEqual(P('E4'));
    expect(T.halfStepBelow(P('Ab4'))).toEqual(P('G4'));
    const s = scoreWith(['E4', 960]);
    const g = run(s, T.graceAddAction(context(s, sel(s, 0))));
    expect(g.events[0]!.graces?.map((x) => x.pitch)).toEqual([P('D#4')]);
    expect(run(g, T.graceRemoveAction(context(g, sel(g, 0)))).events[0]!.graces).toBeUndefined();
    // 前打音を足した直後（前打音を選んだ状態）でも、奏法は主音に付き、スラーは前打音→主音
    const gid = g.events[0]!.graces![0]!.id;
    const gs: Selection = { kind: 'items', ids: [gid] };
    expect(run(g, T.articAction(context(g, gs), 'accent')).events[0]!.artic).toEqual(['accent']);
    expect(run(g, T.slurAction(context(g, gs))).slurs).toEqual([{ from: gid, to: g.events[0]!.id }]);
  });
  it('スラー：1つ選べば次の音まで、もう一度で外す。休符は飛ばす', () => {
    const s = scoreWith(['C4', 960], [null, 960], ['E4', 960]);
    const on = run(s, T.slurAction(context(s, sel(s, 0))));
    expect(on.slurs).toEqual([{ from: s.events[0]!.id, to: s.events[2]!.id }]);
    expect(run(on, T.slurAction(context(on, sel(on, 0)))).slurs).toEqual([]);
  });
});

describe('選んだ音の表示（右パネル・下のシート）', () => {
  it('連符の音は「3連8分」と出す（小数の拍数にしない）', () => {
    const s = scoreWith(['C4', 960]);
    const out = run(s, T.tripletAction(context(s, sel(s, 0))));
    expect(describeSelection(out, sel(out, 0)).lines[0]).toBe('C4・3連8分（1小節 1拍）');
  });
});

describe('コードの根音ボタン（E1）', () => {
  it('根音だけ置き換え、種類とベース音は残す。空なら根音だけ', async () => {
    const { withRoot } = await import('../../../src/screens/ChordTools');
    expect(withRoot('', 'E♭')).toBe('E♭');
    expect(withRoot('D-7', 'E♭')).toBe('E♭-7');
    expect(withRoot('Bb7(♭9)', 'F♯')).toBe('F♯7(♭9)');
    expect(withRoot('C△7/E', 'G♭')).toBe('G♭△7/E');
  });
  it('17個の根音はどれも読み取れる（異名同音は分けて持つ）', async () => {
    const { parseChord } = await import('../../../src/core/chord/parse');
    const roots = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C♯', 'D♭', 'D♯', 'E♭', 'F♯', 'G♭', 'G♯', 'A♭', 'A♯', 'B♭'];
    const got = roots.map((r) => {
      const p = parseChord(`${r}-7`);
      return p.ok ? `${p.chord.root.step}${p.chord.root.alter}` : `NG:${r}`;
    });
    expect(got).toEqual(['C0', 'D0', 'E0', 'F0', 'G0', 'A0', 'B0', 'C1', 'D-1', 'D1', 'E-1', 'F1', 'G-1', 'G1', 'A-1', 'A1', 'B-1']);
  });
});
