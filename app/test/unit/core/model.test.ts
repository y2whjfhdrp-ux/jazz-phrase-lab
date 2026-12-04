import { describe, expect, it } from 'vitest';
import { checkScore, parseScore } from '../../../src/core/model/check';
import type { Score } from '../../../src/core/model/score';
import { BEAT_GROUPS, METERS, WRITABLE, measureLength, writeAs } from '../../../src/core/model/tick';
import { FIXTURE_NAMES, P, emptyScore, loadFixture } from './fixtures';

const codes = (s: Score) => checkScore(s).map((p) => p.code);
const clone = <T>(x: T): T => structuredClone(x);

describe('Tick（POC-01：四分音符＝960）', () => {
  it('拍子から小節の長さ', () => {
    expect(measureLength('4/4')).toBe(3840);
    expect(measureLength('7/8')).toBe(3360);
    expect(measureLength('12/8')).toBe(5760);
    expect(measureLength('2/2')).toBe(3840);
  });
  it('拍のまとまりの合計は1小節の長さ（全部の拍子）', () => {
    for (const m of METERS) expect(BEAT_GROUPS[m].reduce((a, b) => a + b, 0)).toBe(measureLength(m));
  });
  it('7/8の既定は2＋2＋3（設計文書§8の3）', () => {
    expect(BEAT_GROUPS['7/8']).toEqual([960, 960, 1440]);
  });
  it('1つの音符で書ける長さ', () => {
    expect(writeAs(1440)).toEqual({ type: 'quarter', dots: 1 });
    expect(writeAs(3840)).toEqual({ type: 'whole', dots: 0 });
    expect(writeAs(1200)).toBeUndefined();
    expect(WRITABLE.map((w) => w.len)).toEqual([...WRITABLE.map((w) => w.len)].sort((a, b) => b - a));
  });
});

describe('POC-04の譜例が新しい楽譜データとして通る', () => {
  for (const name of FIXTURE_NAMES) {
    it(name, () => {
      const r = parseScore(loadFixture(name));
      expect(r.ok ? [] : r.problems).toEqual([]);
    });
  }
  it('X01は弱起＋16小節、コード24個', () => {
    const r = parseScore(loadFixture('X01'));
    if (!r.ok) throw new Error();
    expect(r.score.measures).toHaveLength(17);
    expect(r.score.measures[0]!.pickup).toBe(true);
    expect(r.score.chords).toHaveLength(24);
  });
});

describe('壊れたデータをはじく', () => {
  const base = () => clone(emptyScore());
  it('空の楽譜は合格', () => expect(codes(base())).toEqual([]));
  it('形の違い（音高の文字）', () => {
    const s = base() as unknown as { events: { pitch?: unknown; rest?: boolean }[] };
    s.events[0] = { ...s.events[0], rest: undefined, pitch: { step: 'H', alter: 0, octave: 4 } };
    const r = parseScore(s);
    expect(r.ok).toBe(false);
  });
  it('知らない項目は形の違い（書き間違いを見つけるため）', () => {
    const s = { ...base(), tempo: 120 };
    expect(parseScore(s).ok).toBe(false);
  });
  it('音符の隙間・重なり', () => {
    const s = base();
    s.events[1]!.at += 10;
    expect(codes(s)).toContain('event-gap');
  });
  it('小節線をまたぐ音', () => {
    const s = base();
    s.events.splice(0, 2, { id: 'a', at: 0, len: 1920, rest: true }, { id: 'b', at: 1920, len: 3840, pitch: P('C4') },
      { id: 'c', at: 5760, len: 1920, rest: true });
    expect(codes(s)).toContain('event-crosses-bar');
  });
  it('17小節目（AT-30）', () => {
    expect(codes(emptyScore('4/4', 17))).toContain('too-many-measures');
    expect(codes(emptyScore('4/4', 16, 960))).toEqual([]);
  });
  it('弱起が拍子の長さ以上・途中の弱起', () => {
    const s = base();
    s.measures[1]!.pickup = true;
    expect(codes(s)).toContain('pickup-not-first');
  });
  it('拍子と合わない小節の長さ', () => {
    const s = base();
    s.measures[0]!.time = '3/4';
    expect(codes(s)).toContain('measure-length');
  });
  it('IDの重なり', () => {
    const s = base();
    s.events[1]!.id = 'n1';
    expect(codes(s)).toContain('duplicate-id');
  });
  it('タイの行き先が違う高さ', () => {
    const s = base();
    s.events[0] = { id: 'n1', at: 0, len: 3840, pitch: P('C4'), tie: { start: true, stop: false } };
    s.events[1] = { id: 'n2', at: 3840, len: 3840, pitch: P('D4'), tie: { start: false, stop: true } };
    expect(codes(s)).toEqual(expect.arrayContaining(['tie-start', 'tie-stop']));
  });
  it('調号は曲頭から、小節順', () => {
    const s = base();
    s.keys = [{ measure: 1, fifths: 2 }];
    expect(codes(s)).toContain('span-start');
    s.keys = [{ measure: 0, fifths: 0 }, { measure: 2, fifths: 1 }, { measure: 1, fifths: 2 }];
    expect(codes(s)).toContain('span-order');
  });
  it('コードは位置の順、同じ位置に1つ', () => {
    const s = base();
    const c = { root: { step: 'C' as const, alter: 0 }, kind: 'major' };
    s.chords = [{ id: 'c1', at: 960, ...c }, { id: 'c2', at: 960, ...c }];
    expect(codes(s)).toContain('chord-order');
  });
  it('スラーの音符がない', () => {
    const s = base();
    s.slurs = [{ from: 'n1', to: 'zz' }];
    expect(codes(s)).toContain('slur-id');
  });
});
