// A5 区間の削除・コピー・貼り付け（range.delete・clip.paste・copyClip）
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import type { Command } from '../../../src/core/edit/commands';
import { copyClip, type Clip } from '../../../src/core/edit/handlers/a5-clip';
import { toSounding } from '../../../src/core/edit/renotate';
import type { ApplyResult } from '../../../src/core/edit/types';
import { checkScore, parseScore } from '../../../src/core/model/check';
import type { ChordEvent, Pitch, Score } from '../../../src/core/model/score';
import { FIXTURE_NAMES, P, emptyScore, loadFixture } from './fixtures';

const name = (p?: Pitch) => (p ? p.step + ['bb', 'b', '', '#', '##'][p.alter + 2]! + p.octave : 'r');
/** 鳴る音の列（隣り合う休符はまとめる） */
const view = (s: Score) => {
  const out: { p?: Pitch; at: number; len: number; t: boolean }[] = [];
  for (const n of toSounding(s.events)) {
    const prev = out.at(-1);
    if (prev && !prev.p && !n.pitch && !n.fixed && !prev.t) prev.len += n.len;
    else out.push({ p: n.pitch, at: n.at, len: n.len, t: !!n.fixed });
  }
  return out.map((n) => `${name(n.p)} ${n.at} ${n.len}${n.t ? '*' : ''}`);
};
function run(s: Score, c: Command): Extract<ApplyResult, { ok: true }> {
  const r = apply(s, c);
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  expect(checkScore(r.score)).toEqual([]);
  return r;
}
const over = (s: Score, at: number, len: number, p: string | null) =>
  run(s, { type: 'note.enter', at, len, pitch: p ? P(p) : null, mode: 'overwrite' }).score;
/** 4分音符を頭から並べた楽譜 */
function quarters(pitches: (string | null)[], count = 2): Score {
  let s = emptyScore('4/4', count);
  pitches.forEach((p, i) => (s = over(s, i * 960, 960, p)));
  return s;
}
const chord = (id: string, at: number, step: ChordEvent['root']['step']): ChordEvent => ({ id, at, root: { step, alter: 0 }, kind: 'major' });
function clipOf(s: Score, from: number, to: number): Clip {
  const c = copyClip(s, from, to);
  if ('ok' in c) throw new Error(c.message);
  return c;
}

describe('コピー（copyClip）', () => {
  it('区間の中の音とコードを、区間の頭を0として取り出す。はみ出した音は区間の中の分だけ', () => {
    let s = quarters(['C4', 'D4', 'E4', 'F4']);
    s = over(s, 2880, 1920, 'G4'); // 4拍目から2拍（小節をまたいでタイ）
    s = { ...s, chords: [chord('c1', 0, 'C'), chord('c2', 1920, 'F')] };
    const c = clipOf(s, 960, 3840);
    expect(c.len).toBe(2880);
    expect(c.notes.map((n) => `${name(n.pitch ?? undefined)} ${n.at} ${n.len}`)).toEqual(['D4 0 960', 'E4 960 960', 'G4 1920 960']);
    expect(c.chords).toEqual([{ at: 960, root: { step: 'F', alter: 0 }, kind: 'major' }]);
  });
  it('連符の組の一部だけにかかる区間は断る。組ごとならコピーできる', () => {
    const s = run(emptyScore('4/4', 2), { type: 'tuplet.make', at: 0, unit: 480, actual: 3, normal: 2 }).score;
    const part = copyClip(s, 320, 960);
    expect('ok' in part && part.code).toBe('tuplet');
    const whole = clipOf(s, 0, 960);
    expect(whole.notes.map((n) => n.tuplet?.group)).toEqual(['g1', 'g1', 'g1']);
  });
  it('楽譜の外の区間は断る', () => {
    const s = emptyScore('4/4', 1);
    expect('ok' in copyClip(s, 0, 9999)).toBe(true);
    expect('ok' in copyClip(s, 960, 960)).toBe(true);
  });
});

describe('区間の削除（range.delete）', () => {
  it('上書き：区間は休符になり、区間の中のコードも消える。はみ出した音は残る', () => {
    let s = quarters(['C4', 'D4', 'E4', 'F4', 'G4']);
    s = { ...s, chords: [chord('c1', 0, 'C'), chord('c2', 960, 'D'), chord('c3', 3840, 'G')] };
    const r = run(s, { type: 'range.delete', from: 480, to: 1920, mode: 'overwrite' });
    expect(view(r.score)).toEqual(['C4 0 480', 'r 480 1440', 'E4 1920 960', 'F4 2880 960', 'G4 3840 960', 'r 4800 2880']);
    expect(r.score.chords.map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(r.selection).toEqual({ kind: 'cursor', at: 480 });
  });
  it('挿入：後ろを詰める（小節の数は変えない）。コードは動かさない', () => {
    let s = quarters(['C4', 'D4', 'E4', 'F4', 'G4']);
    s = { ...s, chords: [chord('c1', 0, 'C'), chord('c2', 3840, 'G')] };
    const r = run(s, { type: 'range.delete', from: 960, to: 2880, mode: 'insert' });
    expect(view(r.score)).toEqual(['C4 0 960', 'F4 960 960', 'G4 1920 960', 'r 2880 4800']);
    expect(r.score.measures).toHaveLength(2);
    expect(r.score.chords.map((c) => c.at)).toEqual([0, 3840]);
  });
  it('挿入：区間にかかる音は、かかった分だけ短くなる', () => {
    let s = emptyScore('4/4', 1);
    s = over(s, 0, 1920, 'C4');
    s = over(s, 1920, 1920, 'D4');
    const r = run(s, { type: 'range.delete', from: 960, to: 2880, mode: 'insert' });
    expect(view(r.score)).toEqual(['C4 0 960', 'D4 960 960', 'r 1920 1920']);
  });
  it('連符の一部だけにかかる区間は断り、楽譜は変えない', () => {
    const s = run(emptyScore('4/4', 1), { type: 'tuplet.make', at: 0, unit: 480, actual: 3, normal: 2 }).score;
    for (const mode of ['overwrite', 'insert'] as const) {
      const r = apply(s, { type: 'range.delete', from: 320, to: 1920, mode });
      expect(r.ok || r.code).toBe('tuplet');
    }
    const whole = run(s, { type: 'range.delete', from: 0, to: 960, mode: 'insert' });
    expect(whole.score.events.some((e) => e.tuplet)).toBe(false);
  });
});

describe('貼り付け（clip.paste）', () => {
  it('上書き：同じ長さを置き換え、貼った区間を選ぶ。コードも置き換える', () => {
    let s = quarters(['C4', 'D4', 'E4', 'F4']);
    s = { ...s, chords: [chord('c1', 0, 'C'), chord('c2', 3840, 'G')] };
    const clip = clipOf(s, 0, 1920);
    const r = run(s, { type: 'clip.paste', at: 3840, mode: 'overwrite', clip });
    expect(view(r.score)).toEqual(['C4 0 960', 'D4 960 960', 'E4 1920 960', 'F4 2880 960', 'C4 3840 960', 'D4 4800 960', 'r 5760 1920']);
    expect(r.score.chords.map((c) => `${c.root.step}${c.at}`)).toEqual(['C0', 'C3840']);
    expect(r.selection).toEqual({ kind: 'range', from: 3840, to: 5760 });
  });
  it('上書き：楽譜の終わりを超えるなら小節を足す。16小節を超えるなら断る', () => {
    const s = quarters(['C4', 'D4', 'E4', 'F4'], 1);
    const clip = clipOf(s, 0, 3840);
    const r = run(s, { type: 'clip.paste', at: 1920, mode: 'overwrite', clip });
    expect(r.score.measures).toHaveLength(2);
    expect(view(r.score)).toEqual(['C4 0 960', 'D4 960 960', 'C4 1920 960', 'D4 2880 960', 'E4 3840 960', 'F4 4800 960', 'r 5760 1920']);
    const big = emptyScore('4/4', 16);
    const no = apply(big, { type: 'clip.paste', at: 3840 * 15, mode: 'overwrite', clip: { ...clip, len: 7680, notes: [{ at: 0, len: 7680, pitch: P('C4') }] } });
    expect(no.ok || no.code).toBe('too-many-measures');
  });
  it('挿入：後ろをずらす（最後の休みが受け止める）。今あるコードは動かさない', () => {
    let s = quarters(['C4', 'D4', 'E4'], 2);
    s = { ...s, chords: [chord('c1', 1920, 'F')] };
    const clip = clipOf(s, 0, 960);
    const r = run(s, { type: 'clip.paste', at: 960, mode: 'insert', clip });
    expect(view(r.score)).toEqual(['C4 0 960', 'C4 960 960', 'D4 1920 960', 'E4 2880 960', 'r 3840 3840']);
    expect(r.score.chords.map((c) => c.at)).toEqual([1920]);
  });
  it('挿入：音の途中には貼れない', () => {
    const s = over(emptyScore('4/4', 1), 0, 1920, 'C4');
    const r = apply(s, { type: 'clip.paste', at: 960, mode: 'insert', clip: { len: 960, notes: [{ at: 0, len: 960, pitch: P('D4') }], chords: [] } });
    expect(r.ok || r.code).toBe('position');
  });
  it('連符・前打音・奏法も貼れる。連符の組は新しい名前になる', () => {
    let s = run(emptyScore('4/4', 2), { type: 'tuplet.make', at: 0, unit: 480, actual: 3, normal: 2 }).score;
    s = run(s, { type: 'note.enter', at: 0, len: 320, pitch: P('E4'), mode: 'overwrite' }).score;
    s = over(s, 960, 960, 'G4');
    const g = s.events.find((e) => e.at === 960)!.id;
    s = run(s, { type: 'grace.add', id: g, pitch: P('F#4'), slash: true }).score;
    s = run(s, { type: 'artic.toggle', ids: [g], artic: 'accent' }).score;
    const clip = clipOf(s, 0, 1920);
    const r = run(s, { type: 'clip.paste', at: 3840, mode: 'overwrite', clip });
    const pasted = r.score.events.filter((e) => e.at >= 3840 && e.at < 5760);
    const groups = new Set(pasted.filter((e) => e.tuplet).map((e) => e.tuplet!.group));
    expect(groups.size).toBe(1);
    expect([...groups][0]).not.toBe(s.events[0]!.tuplet!.group);
    expect(view(r.score).slice(-5)).toEqual(['E4 3840 320*', 'r 4160 320*', 'r 4480 320*', 'G4 4800 960', 'r 5760 1920']);
    const gnote = pasted.find((e) => e.at === 4800)!;
    expect(gnote.graces?.map((x) => name(x.pitch))).toEqual(['F#4']);
    expect(gnote.artic).toEqual(['accent']);
    // 前打音のIDは重ならない
    const ids = r.score.events.flatMap((e) => (e.graces ?? []).map((x) => x.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('連符を小節線にまたがる位置へは貼れない', () => {
    const s = run(emptyScore('4/4', 2), { type: 'tuplet.make', at: 0, unit: 480, actual: 3, normal: 2 }).score;
    const clip = clipOf(s, 0, 960);
    const r = apply(s, { type: 'clip.paste', at: 3360, mode: 'overwrite', clip });
    expect(r.ok || r.code).toBe('tuplet');
  });
  it.each(FIXTURE_NAMES)('MuseScoreの譜例%s：最初の2小節をコピーして3小節目に貼っても約束を破らず、貼った所は元と同じ音', (nm) => {
    const p = parseScore(loadFixture(nm));
    if (!p.ok) throw new Error(nm);
    const s = p.score;
    const m = s.measures.filter((x) => !x.pickup);
    const from = m[0]!.at, to = m[1]!.at + m[1]!.len;
    const c = copyClip(s, from, to);
    if ('ok' in c) return expect(c.code).toBe('tuplet'); // 連符が区間の端にかかる譜例
    const r = apply(s, { type: 'clip.paste', at: m[2]!.at, mode: 'overwrite', clip: c });
    if (!r.ok) return expect(['tuplet', 'too-many-measures']).toContain(r.code);
    expect(checkScore(r.score)).toEqual([]);
    const back = copyClip(r.score, m[2]!.at, m[2]!.at + (to - from));
    if ('ok' in back) throw new Error(back.message);
    // 休符は書き直しで拍ごとにまとめ直されるので、隣り合う休符は1つにして比べる
    const strip = (x: Clip) => {
      const out: (Omit<Clip['notes'][number], 'tuplet'> & { t?: object })[] = [];
      for (const { tuplet, ...n } of x.notes) {
        const prev = out.at(-1);
        if (prev && !prev.pitch && !n.pitch && !prev.t && !tuplet) prev.len += n.len;
        else out.push({ ...n, t: tuplet && { ...tuplet, group: '' } });
      }
      return out;
    };
    expect(strip(back)).toEqual(strip(c));
    expect(back.chords).toEqual(c.chords);
  });
});
