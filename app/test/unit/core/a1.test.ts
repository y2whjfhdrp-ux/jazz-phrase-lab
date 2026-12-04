// A1 基本の編集のテスト。POC-03の model.test.js（M01〜M16）を今の楽譜データの形に移したもの＋AT-25・26・30。
// 楽譜は「鳴る音の列」（タイでつながった片を1つにまとめたもの）で見比べる。記譜の分け方は renotate.test.ts で確かめている。
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import type { Command } from '../../../src/core/edit/commands';
import { semitone } from '../../../src/core/edit/handlers/a1-pitch';
import { toSounding } from '../../../src/core/edit/renotate';
import type { ApplyResult } from '../../../src/core/edit/types';
import { checkScore, parseScore } from '../../../src/core/model/check';
import type { Pitch, Score } from '../../../src/core/model/score';
import type { Meter } from '../../../src/core/model/tick';
import { FIXTURE_NAMES, P, emptyScore, loadFixture, measures } from './fixtures';

const name = (p?: Pitch) =>
  p ? p.step + ['bb', 'b', '', '#', '##'][p.alter + 2]! + p.octave : 'r';
/** 鳴る音の列を「C4 0 960」（音・位置・長さ）の形にする */
/** 隣り合う休符は1つにまとめる（POC-03と同じ見え方。休符は記譜では小節・拍ごとに分かれるため） */
const view = (s: Score) => {
  const out: { p?: Pitch; at: number; len: number }[] = [];
  for (const n of toSounding(s.events)) {
    const prev = out.at(-1);
    if (prev && !prev.p && !n.pitch) prev.len += n.len;
    else out.push({ p: n.pitch, at: n.at, len: n.len });
  }
  return out.map((n) => `${name(n.p)} ${n.at} ${n.len}`);
};
const sounding = (s: Score) => toSounding(s.events);

/** 実行して、成功を確かめてから結果を返す */
function run(s: Score, c: Command): Extract<ApplyResult, { ok: true }> {
  const r = apply(s, c);
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  expect(checkScore(r.score)).toEqual([]);
  return r;
}
const over = (s: Score, at: number, len: number, p: string | null) =>
  run(s, { type: 'note.enter', at, len, pitch: p ? P(p) : null, mode: 'overwrite' }).score;
const ins = (s: Score, at: number, len: number, p: string | null) =>
  run(s, { type: 'note.enter', at, len, pitch: p ? P(p) : null, mode: 'insert' }).score;

/** 4分音符を頭から並べた楽譜（小節数はcount） */
function quarters(pitches: string[], time: Meter = '4/4', count = 1): Score {
  let s = emptyScore(time, count);
  pitches.forEach((p, i) => (s = over(s, i * 960, 960, p)));
  return s;
}
const idAt = (s: Score, at: number) => sounding(s).find((n) => n.at === at)!.id;
const normal = (s: Score) => s.measures.filter((m) => !m.pickup).length;

describe('上書き（AT-25）', () => {
  it('M01 空の小節に入れると、残りは休符', () => {
    const s = over(emptyScore('4/4', 1), 960, 480, 'E5');
    expect(view(s)).toEqual(['r 0 960', 'E5 960 480', 'r 1440 2400']);
  });
  it('M02 小節線をまたぐ音は、鳴る音としては1つ（記譜はタイで2つ）', () => {
    const s = over(emptyScore('4/4', 2), 2880, 1920, 'B3');
    expect(view(s)).toEqual(['r 0 2880', 'B3 2880 1920', 'r 4800 2880']);
    expect(s.events.filter((e) => e.pitch).map((e) => e.tie)).toEqual([
      { start: true, stop: false },
      { start: false, stop: true },
    ]);
  });
  it('M03 長い音の途中に入れると、前は短くなり、はみ出した後ろは休符', () => {
    let s = over(emptyScore('4/4', 1), 0, 3840, 'C4');
    s = over(s, 480, 480, 'D4');
    expect(view(s)).toEqual(['C4 0 480', 'D4 480 480', 'r 960 2880']);
  });
  it('M04 楽譜の終わりを超えたら小節を足す（拍子は最後の小節と同じ）', () => {
    const s = over(emptyScore('3/4', 1), 2400, 960, 'G4');
    expect(s.measures.map((m) => [m.at, m.time])).toEqual([[0, '3/4'], [2880, '3/4']]);
    expect(view(s)).toEqual(['r 0 2400', 'G4 2400 960', 'r 3360 2400']);
    // 楽譜の終わり（カーソルが最後に来た位置）から入れても足す
    const t = over(s, 5760, 960, 'A4');
    expect(t.measures).toHaveLength(3);
  });
  it('M04 通常16小節を超える上書きは断り、楽譜は変えない（AT-30）', () => {
    const full = emptyScore('4/4', 16);
    const before = JSON.stringify(full);
    const r = apply(full, { type: 'note.enter', at: 16 * 3840 - 480, len: 960, pitch: P('G4'), mode: 'overwrite' });
    expect(r).toMatchObject({ ok: false, code: 'too-many-measures' });
    expect(JSON.stringify(full)).toBe(before);
  });
  it('AT-25 後ろの音は時間の位置を保つ', () => {
    let s = quarters(['C4', 'D4', 'E4', 'F4']);
    s = over(s, 960, 480, 'G4');
    expect(view(s)).toEqual(['C4 0 960', 'G4 960 480', 'r 1440 480', 'E4 1920 960', 'F4 2880 960']);
  });
  it('音を入れるとカーソルは入れた音の終わりへ', () => {
    const r = run(emptyScore(), { type: 'note.enter', at: 0, len: 720, pitch: P('C4'), mode: 'overwrite' });
    expect(r.selection).toEqual({ kind: 'cursor', at: 720 });
  });
});

describe('挿入（AT-26）', () => {
  it('M05 後ろの音を右へずらす。最後の休みが伸びた分を受け止める', () => {
    const s = ins(quarters(['C4', 'D4', 'E4', 'F4'], '4/4', 2), 960, 480, 'G4');
    expect(view(s)).toEqual([
      'C4 0 960', 'G4 960 480', 'D4 1440 960', 'E4 2400 960', 'F4 3360 960', 'r 4320 3360',
    ]);
    expect(s.measures).toHaveLength(2);
  });
  it('M05 ずれて小節線をまたいだ音はタイで分かれる（AT-26：音価・タイが整合）', () => {
    const s = ins(quarters(['C4', 'D4', 'E4', 'F4'], '4/4', 2), 960, 480, 'G4');
    const f = s.events.filter((e) => e.pitch?.step === 'F');
    expect(f.map((e) => [e.at, e.len, e.tie])).toEqual([
      [3360, 480, { start: true, stop: false }],
      [3840, 480, { start: false, stop: true }],
    ]);
  });
  it('M06 いっぱいの楽譜に挿入すると小節を足す', () => {
    const s = ins(quarters(['C4', 'D4', 'E4', 'F4']), 0, 960, 'B3');
    expect(s.measures).toHaveLength(2);
    expect(view(s).slice(-2)).toEqual(['F4 3840 960', 'r 4800 2880']);
  });
  it('M07 16小節いっぱいへの挿入は断り、楽譜は変えない（AT-30）', () => {
    const s = quarters(Array(64).fill('C4'), '4/4', 16);
    const before = JSON.stringify(s);
    expect(apply(s, { type: 'note.enter', at: 0, len: 480, pitch: P('D4'), mode: 'insert' })).toMatchObject({
      ok: false, code: 'too-many-measures',
    });
    expect(JSON.stringify(s)).toBe(before);
  });
  it('M08 挿入は音符・休符の頭（か楽譜の終わり）だけ', () => {
    const s = quarters(['C4']);
    expect(apply(s, { type: 'note.enter', at: 480, len: 480, pitch: P('D4'), mode: 'insert' })).toMatchObject({
      ok: false, code: 'position',
    });
    const end = ins(s, 3840, 960, 'D4');
    expect(end.measures).toHaveLength(2);
    expect(view(end)).toContain('D4 3840 960');
  });
  it('挿入でもコードの位置は動かさない（設計文書§8の5）', () => {
    const s: Score = { ...quarters(['C4', 'D4']), chords: [{ id: 'c1', at: 960, root: { step: 'G', alter: 0 }, kind: 'dominant' }] };
    const t = ins(s, 0, 960, 'B3');
    expect(t.chords).toEqual(s.chords);
  });
});

describe('削除', () => {
  it('M09 上書きモードは休符に、挿入モードは後ろを詰める', () => {
    const s = quarters(['C4', 'D4', 'E4', 'F4', 'G4'], '4/4', 2);
    const d = idAt(s, 960);
    const a = run(s, { type: 'note.delete', ids: [d], mode: 'overwrite' });
    expect(view(a.score).slice(0, 3)).toEqual(['C4 0 960', 'r 960 960', 'E4 1920 960']);
    expect(a.selection).toEqual({ kind: 'cursor', at: 960 });
    const b = run(s, { type: 'note.delete', ids: [d], mode: 'insert' }).score;
    expect(view(b)).toEqual(['C4 0 960', 'E4 960 960', 'F4 1920 960', 'G4 2880 960', 'r 3840 3840']);
  });
  it('M10 挿入モードで消しても小節の数は減らさない', () => {
    const s = ins(quarters(['C4', 'D4', 'E4', 'F4', 'G4'], '4/4', 2), 0, 960, 'A4');
    const t = run(s, { type: 'note.delete', ids: [idAt(s, 0)], mode: 'insert' }).score;
    expect(t.measures).toHaveLength(2);
  });
  it('タイの2つ目の片のIDでも、つながった音全体を消す', () => {
    const s = over(emptyScore('4/4', 2), 2880, 1920, 'B3');
    const second = s.events.find((e) => e.tie?.stop)!.id;
    const t = run(s, { type: 'note.delete', ids: [second], mode: 'overwrite' }).score;
    expect(t.events.every((e) => e.rest)).toBe(true);
  });
  it('いくつかまとめて消す（挿入モード）', () => {
    const s = quarters(['C4', 'D4', 'E4', 'F4']);
    const t = run(s, { type: 'note.delete', ids: [idAt(s, 0), idAt(s, 1920)], mode: 'insert' }).score;
    expect(view(t)).toEqual(['D4 0 960', 'F4 960 960', 'r 1920 1920']);
  });
  it('消した音につながるスラーは外す', () => {
    const base = quarters(['C4', 'D4', 'E4']);
    const s: Score = { ...base, slurs: [{ from: idAt(base, 0), to: idAt(base, 960) }, { from: idAt(base, 960), to: idAt(base, 1920) }] };
    const t = run(s, { type: 'note.delete', ids: [idAt(s, 0)], mode: 'overwrite' }).score;
    expect(t.slurs).toEqual([{ from: idAt(base, 960), to: idAt(base, 1920) }]);
  });
  it('ない音は断る', () => {
    expect(apply(emptyScore(), { type: 'note.delete', ids: ['zz9'], mode: 'overwrite' })).toMatchObject({ ok: false, code: 'missing' });
  });
});

describe('長さ（音価・付点）', () => {
  it('M11 IDを保つ。上書きで長くすると次の音を食い、短くすると休符が残る', () => {
    const s = quarters(['C4', 'D4', 'E4', 'F4']);
    const id = idAt(s, 0);
    const longer = run(s, { type: 'note.setLength', id, len: 1920, mode: 'overwrite' });
    expect(view(longer.score)).toEqual(['C4 0 1920', 'E4 1920 960', 'F4 2880 960']);
    expect(sounding(longer.score)[0]!.id).toBe(id);
    expect(longer.selection).toEqual({ kind: 'items', ids: [id] });
    const shorter = run(s, { type: 'note.setLength', id, len: 480, mode: 'overwrite' }).score;
    expect(view(shorter).slice(0, 3)).toEqual(['C4 0 480', 'r 480 480', 'D4 960 960']);
  });
  it('M11 挿入モードで長くすると後ろをずらし、足りなければ小節を足す', () => {
    const s = quarters(['C4', 'D4', 'E4', 'F4']);
    const t = run(s, { type: 'note.setLength', id: idAt(s, 0), len: 1440, mode: 'insert' }).score;
    expect(view(t).slice(0, 2)).toEqual(['C4 0 1440', 'D4 1440 960']);
    expect(t.measures).toHaveLength(2);
  });
  it('挿入モードで短くすると後ろを詰め、終わりは休符', () => {
    const s = quarters(['C4', 'D4', 'E4', 'F4']);
    const t = run(s, { type: 'note.setLength', id: idAt(s, 960), len: 480, mode: 'insert' }).score;
    expect(view(t)).toEqual(['C4 0 960', 'D4 960 480', 'E4 1440 960', 'F4 2400 960', 'r 3360 480']);
  });
  it('付点（4分→付点4分）', () => {
    const s = quarters(['C4', 'D4', 'E4', 'F4']);
    const t = run(s, { type: 'note.setLength', id: idAt(s, 0), len: 1440, mode: 'overwrite' }).score;
    expect(view(t)).toEqual(['C4 0 1440', 'r 1440 480', 'E4 1920 960', 'F4 2880 960']);
  });
  it('休符の長さも変えられる', () => {
    const s = over(emptyScore('4/4', 1), 0, 960, null);
    const t = run(s, { type: 'note.setLength', id: idAt(s, 0), len: 480, mode: 'overwrite' }).score;
    expect(t.events.every((e) => e.rest)).toBe(true);
  });
  it('16小節を超える長さは断る', () => {
    const s = quarters(Array(64).fill('C4'), '4/4', 16);
    expect(apply(s, { type: 'note.setLength', id: idAt(s, 0), len: 1920, mode: 'insert' })).toMatchObject({ code: 'too-many-measures' });
  });
});

describe('音高（臨時記号・半音・オクターブ）', () => {
  it('音高を変える。休符に音を入れることもできる', () => {
    const s = quarters(['C4']);
    const a = run(s, { type: 'note.setPitch', id: idAt(s, 0), pitch: P('F#4') });
    expect(view(a.score)[0]).toBe('F#4 0 960');
    expect(a.selection).toEqual({ kind: 'items', ids: [idAt(s, 0)] });
    const b = run(s, { type: 'note.setPitch', id: idAt(s, 960), pitch: P('Bb4') }).score;
    expect(view(b).slice(0, 2)).toEqual(['C4 0 960', 'Bb4 960 2880']);
  });
  it('タイでつながった音は全部の片の音高が変わる', () => {
    const s = over(emptyScore('4/4', 2), 2880, 1920, 'B3');
    const t = run(s, { type: 'note.setPitch', id: idAt(s, 2880), pitch: P('C4') }).score;
    expect(t.events.filter((e) => e.pitch).map((e) => name(e.pitch))).toEqual(['C4', 'C4']);
  });
  it('M16 半音：上は♯、下は♭で書く', () => {
    const up = [P('C4')], down = [P('C5')];
    for (let i = 0; i < 12; i++) {
      up.push(semitone(up.at(-1)!, 1));
      down.push(semitone(down.at(-1)!, -1));
    }
    expect(up.map(name)).toEqual(['C4', 'C#4', 'D4', 'D#4', 'E4', 'F4', 'F#4', 'G4', 'G#4', 'A4', 'A#4', 'B4', 'C5']);
    expect(down.map(name)).toEqual(['C5', 'B4', 'Bb4', 'A4', 'Ab4', 'G4', 'Gb4', 'F4', 'E4', 'Eb4', 'D4', 'Db4', 'C4']);
    expect(name(semitone(P('Bb4'), 1))).toBe('B4');
    expect(name(semitone(P('C#4'), -1))).toBe('C4');
    expect(name(semitone(P('E#4'), 1))).toBe('F#4');
    expect(name(semitone(P('Fb4'), -1))).toBe('Eb4');
  });
  it('半音の上げ下げは鳴る高さがちょうど1つずれる（全部の綴り）', () => {
    const midi = (p: Pitch) => 12 * (p.octave + 1) + [0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(p.step)]! + p.alter;
    for (const step of 'CDEFGAB')
      for (const alter of [-2, -1, 0, 1, 2]) {
        const p = { step, alter, octave: 4 } as Pitch;
        expect(midi(semitone(p, 1))).toBe(midi(p) + 1);
        expect(midi(semitone(p, -1))).toBe(midi(p) - 1);
      }
  });
  it('note.shift：選んだ音をまとめて半音・オクターブ動かす。休符は飛ばす', () => {
    const s = quarters(['C4', 'E4']);
    const ids = [idAt(s, 0), idAt(s, 960), idAt(s, 1920)];
    const a = run(s, { type: 'note.shift', ids, by: 'semitone', dir: 1 }).score;
    expect(view(a).slice(0, 3)).toEqual(['C#4 0 960', 'F4 960 960', 'r 1920 1920']);
    const b = run(s, { type: 'note.shift', ids, by: 'octave', dir: -1 }).score;
    expect(view(b).slice(0, 2)).toEqual(['C3 0 960', 'E3 960 960']);
  });
  it('音域の外へは動かさない', () => {
    const s = over(emptyScore(), 0, 960, 'C9');
    expect(apply(s, { type: 'note.shift', ids: [idAt(s, 0)], by: 'octave', dir: 1 })).toMatchObject({ ok: false, code: 'pitch-range' });
  });
});

describe('小節の追加・削除（AT-30）', () => {
  it('M12 後ろに足す。通常16小節を超えるときは断る', () => {
    let s = emptyScore('4/4', 15);
    const r = run(s, { type: 'measure.add', after: 14, count: 1 });
    s = r.score;
    expect(normal(s)).toBe(16);
    expect(r.selection).toEqual({ kind: 'cursor', at: 15 * 3840 });
    expect(apply(s, { type: 'measure.add', after: 15, count: 1 })).toMatchObject({ ok: false, code: 'too-many-measures' });
  });
  it('弱起＋通常16小節は認める（AT-30）', () => {
    const s = emptyScore('4/4', 15, 960);
    const t = run(s, { type: 'measure.add', after: 15, count: 1 }).score;
    expect(t.measures).toHaveLength(17);
    expect(normal(t)).toBe(16);
  });
  it('途中に足すと、後ろの音・コード・調号が後ろへずれる', () => {
    const base = quarters(['C4', 'D4', 'E4', 'F4'], '4/4', 2);
    const s: Score = {
      ...base,
      keys: [{ measure: 0, fifths: 0 }, { measure: 1, fifths: -1 }],
      chords: [{ id: 'c1', at: 3840, root: { step: 'F', alter: 0 }, kind: 'major' }],
    };
    const t = run(s, { type: 'measure.add', after: 0, count: 2 }).score;
    expect(t.measures).toHaveLength(4);
    expect(t.keys).toEqual([{ measure: 0, fifths: 0 }, { measure: 3, fifths: -1 }]);
    expect(t.chords[0]!.at).toBe(3840 * 3);
    expect(view(t).slice(0, 4)).toEqual(['C4 0 960', 'D4 960 960', 'E4 1920 960', 'F4 2880 960']);
  });
  it('曲頭に足す（after -1）。調号は曲頭のものが新しい小節にも効く', () => {
    const s = quarters(['C4']);
    const t = run(s, { type: 'measure.add', after: -1, count: 1 }).score;
    expect(view(t)[0]).toBe('r 0 3840');
    expect(view(t)).toContain('C4 3840 960');
    expect(t.keys).toEqual([{ measure: 0, fifths: 0 }]);
  });
  it('弱起の前には足せない', () => {
    expect(apply(emptyScore('4/4', 2, 960), { type: 'measure.add', after: -1, count: 1 })).toMatchObject({ ok: false, code: 'pickup' });
  });
  it('M12 小節を消すと、中の音は消え、またいでいた音は短くなり、後ろは前へ詰まる', () => {
    let s = emptyScore('4/4', 3);
    s = { ...s, measures: [s.measures[0]!, { at: 3840, len: 2880, time: '3/4' }, { at: 6720, len: 3840, time: '4/4' }], events: [] };
    s = { ...s, events: [{ id: 'n1', at: 0, len: 3840, rest: true, measureRest: true }, { id: 'n2', at: 3840, len: 2880, rest: true, measureRest: true }, { id: 'n3', at: 6720, len: 3840, rest: true, measureRest: true }] };
    s = over(s, 2880, 3840, 'C5'); // 2小節目（3/4）を丸ごとまたぐ
    const d = run(s, { type: 'measure.delete', index: 1 }).score;
    expect(d.measures.map((m) => m.time)).toEqual(['4/4', '4/4']);
    expect(view(d).find((x) => x.startsWith('C5'))).toBe('C5 2880 960');
  });
  it('小節を消すと、中のコードは消え、後ろのコードと調号は前へ', () => {
    const base = emptyScore('4/4', 3);
    const s: Score = {
      ...base,
      keys: [{ measure: 0, fifths: 0 }, { measure: 1, fifths: 2 }, { measure: 2, fifths: -3 }],
      chords: [
        { id: 'c1', at: 3840, root: { step: 'D', alter: 0 }, kind: 'minor' },
        { id: 'c2', at: 7680, root: { step: 'G', alter: 0 }, kind: 'dominant' },
      ],
    };
    const t = run(s, { type: 'measure.delete', index: 1 }).score;
    expect(t.chords.map((c) => [c.id, c.at])).toEqual([['c2', 3840]]);
    expect(t.keys).toEqual([{ measure: 0, fifths: 0 }, { measure: 1, fifths: -3 }]);
  });
  it('最後の通常小節は消せない', () => {
    expect(apply(emptyScore('4/4', 1), { type: 'measure.delete', index: 0 })).toMatchObject({ ok: false, code: 'last-measure' });
    expect(apply(emptyScore('4/4', 1, 960), { type: 'measure.delete', index: 1 })).toMatchObject({ ok: false, code: 'last-measure' });
  });
  it('弱起の小節は消せる', () => {
    const t = run(emptyScore('4/4', 2, 960), { type: 'measure.delete', index: 0 }).score;
    expect(t.measures.map((m) => [m.at, !!m.pickup])).toEqual([[0, false], [3840, false]]);
  });
  it('最後の小節の終止線は、足した小節・消したあとの最後の小節へ移る', () => {
    const base = emptyScore('4/4', 2);
    const s: Score = { ...base, measures: [base.measures[0]!, { ...base.measures[1]!, barRight: 'light-heavy' }] };
    const a = run(s, { type: 'measure.add', after: 1, count: 1 }).score;
    expect(a.measures.map((m) => m.barRight ?? '')).toEqual(['', '', 'light-heavy']);
    const b = run(s, { type: 'measure.delete', index: 1 }).score;
    expect(b.measures.map((m) => m.barRight ?? '')).toEqual(['light-heavy']);
  });
});

describe('元の楽譜を書き換えない・触っていない小節を残す', () => {
  it('M14 どの編集も元の楽譜を変えない（Undoのため）', () => {
    const s = quarters(['C4', 'D4'], '4/4', 2);
    const before = JSON.stringify(s);
    const id = idAt(s, 0);
    const cmds: Command[] = [
      { type: 'note.enter', at: 0, len: 1920, pitch: P('E4'), mode: 'overwrite' },
      { type: 'note.enter', at: 0, len: 480, pitch: P('E4'), mode: 'insert' },
      { type: 'note.delete', ids: [id], mode: 'insert' },
      { type: 'note.setLength', id, len: 3840, mode: 'insert' },
      { type: 'note.setPitch', id, pitch: P('G4') },
      { type: 'note.shift', ids: [id], by: 'semitone', dir: 1 },
      { type: 'measure.delete', index: 0 },
      { type: 'measure.add', after: 0, count: 1 },
    ];
    for (const c of cmds) expect(apply(s, c).ok).toBe(true);
    expect(JSON.stringify(s)).toBe(before);
  });
  it('MuseScoreから読んだ譜例：1小節目だけ変えると、ほかの小節の書き方はそのまま', () => {
    const r = parseScore(loadFixture('X01'));
    if (!r.ok) throw new Error('X01');
    const s = r.score;
    const m0 = s.measures[0]!;
    const t = over(s, m0.at, 480, 'C5');
    const after = (x: Score) => x.events.filter((e) => e.at >= s.measures[1]!.at);
    expect(after(t)).toEqual(after(s));
  });
});

describe('ランダム編集', () => {
  const LENS = [3840, 2880, 1920, 1440, 960, 720, 480, 240, 120];
  const PITCHES = ['C4', 'E5', 'A3', 'G#4', 'Bb5', null];
  // 断ってよい理由（それ以外の断り＝楽譜を壊しかけた・想定外は失敗）
  const OK_REFUSALS = new Set(['too-many-measures', 'position', 'tuplet', 'last-measure', 'pickup', 'pitch-range', 'out-of-range', 'missing']);

  function randomRun(start: Score, seed: number, steps: number) {
    let x = seed;
    const rnd = (n: number) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
    let s = start, done = 0;
    for (let i = 0; i < steps; i++) {
      const notes = sounding(s);
      const n = notes[rnd(notes.length)]!;
      const total = s.measures.at(-1)!.at + s.measures.at(-1)!.len;
      const len = LENS[rnd(LENS.length)]!;
      const p = PITCHES[rnd(PITCHES.length)];
      const mode = rnd(2) ? 'insert' : 'overwrite';
      const op = rnd(8);
      const c: Command =
        op === 0 ? { type: 'note.enter', at: Math.floor(rnd(total + 960) / 120) * 120, len, pitch: p ? P(p) : null, mode: 'overwrite' }
        : op === 1 ? { type: 'note.enter', at: n.at, len, pitch: p ? P(p) : null, mode: 'insert' }
        : op === 2 ? { type: 'note.delete', ids: [n.id], mode }
        : op === 3 ? { type: 'note.setLength', id: n.id, len, mode }
        : op === 4 ? (rnd(2) ? { type: 'measure.add', after: rnd(s.measures.length + 1) - 1, count: 1 } : { type: 'measure.delete', index: rnd(s.measures.length) })
        : op === 5 ? { type: 'note.setPitch', id: n.id, pitch: P(p ?? 'D4') }
        : { type: 'note.shift', ids: [n.id], by: rnd(2) ? 'semitone' : 'octave', dir: rnd(2) ? 1 : -1 };
      const before = JSON.stringify(s);
      const r = apply(s, c);
      if (r.ok) {
        expect(checkScore(r.score), `手${i} ${JSON.stringify(c)}`).toEqual([]);
        expect(normal(r.score)).toBeLessThanOrEqual(16);
        s = r.score;
        done++;
      } else {
        expect(OK_REFUSALS.has(r.code), `手${i} ${JSON.stringify(c)} → ${r.code}: ${r.message}`).toBe(true);
        expect(JSON.stringify(s)).toBe(before);
      }
    }
    return done;
  }

  it('M15 いろいろな拍子の楽譜に500回編集しても約束を破らない', () => {
    const ms = [...measures('4/4', 1), ...measures('3/4', 1), ...measures('7/8', 1), ...measures('4/4', 1)];
    let at = 0;
    const fixed = ms.map((m) => ((m = { ...m, at }), (at += m.len), m));
    const s: Score = {
      ...emptyScore(),
      measures: fixed,
      events: fixed.map((m, i) => ({ id: `n${i + 1}`, at: m.at, len: m.len, rest: true, measureRest: true })),
    };
    expect(randomRun(s, 7, 500)).toBeGreaterThan(250);
  });
  it.each(FIXTURE_NAMES)('MuseScoreの譜例%sに200回編集しても約束を破らない（連符・前打音・スラー・コード入り）', (nm) => {
    const r = parseScore(loadFixture(nm));
    if (!r.ok) throw new Error(nm);
    expect(randomRun(r.score, 11, 200)).toBeGreaterThan(80);
  });
});
