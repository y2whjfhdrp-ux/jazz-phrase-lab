// A2 記譜の追加のテスト：タイ・連符・前打音・奏法・スラー・綴り直し。
// POC-01の譜例N01（三連）・N03（前打音と奏法）・N04（綴り直し）を編集コマンドで作って確かめる。AT-31（前打音を記譜・保存）。
// POC-14で残った「連符の中の編集・連符をずらす挿入削除」もここで確かめる。
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import type { Command } from '../../../src/core/edit/commands';
import { toSounding } from '../../../src/core/edit/renotate';
import type { ApplyResult } from '../../../src/core/edit/types';
import { checkScore, parseScore } from '../../../src/core/model/check';
import type { NoteEvent, Pitch, Score } from '../../../src/core/model/score';
import { FIXTURE_NAMES, P, emptyScore, loadFixture } from './fixtures';

const name = (p?: Pitch) => (p ? p.step + ['bb', 'b', '', '#', '##'][p.alter + 2]! + p.octave : 'r');
/** 正本の音符を「C4 0 960」の形で（連符は * 付き、タイは ~ 付き） */
const written = (s: Score) =>
  s.events.map((e) => `${name(e.pitch)} ${e.at} ${e.len}${e.tuplet ? '*' : ''}${e.tie?.start ? '~' : ''}`);
const sounding = (s: Score) => toSounding(s.events).map((n) => `${name(n.pitch)} ${n.at} ${n.len}`);

function run(s: Score, c: Command): Extract<ApplyResult, { ok: true }> {
  const r = apply(s, c);
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  expect(checkScore(r.score)).toEqual([]);
  return r;
}
const go = (s: Score, ...cs: Command[]) => cs.reduce((x, c) => run(x, c).score, s);
const refused = (s: Score, c: Command, code: string) => {
  const before = JSON.stringify(s);
  expect(apply(s, c)).toMatchObject({ ok: false, code });
  expect(JSON.stringify(s)).toBe(before);
};
const enter = (at: number, len: number, p: string | null, mode: 'overwrite' | 'insert' = 'overwrite'): Command => ({
  type: 'note.enter', at, len, pitch: p ? P(p) : null, mode,
});
const ev = (s: Score, at: number) => s.events.find((e) => e.at === at)!;
const triplet8 = (at: number): Command => ({ type: 'tuplet.make', at, unit: 480, actual: 3, normal: 2 });
/** 4分音符を頭から並べた1小節 */
const quarters = (...ps: string[]) => go(emptyScore('4/4', 1), ...ps.map((p, i) => enter(i * 960, 960, p)));

describe('タイ', () => {
  it('同じ高さの次の音とつなぐと1つの鳴る音になり、外すと2つに戻る', () => {
    const s = quarters('D4', 'C4', 'C4');
    const t = run(s, { type: 'tie.toggle', id: ev(s, 960).id }).score;
    expect(sounding(t)).toEqual(['D4 0 960', 'C4 960 1920', 'r 2880 960']);
    // 2拍目からの2拍分は、拍のまとまりの境目（3拍目）で分けてタイで書く
    expect(written(t)).toEqual(['D4 0 960', 'C4 960 960~', 'C4 1920 960', 'r 2880 960']);
    const u = run(t, { type: 'tie.toggle', id: ev(t, 960).id });
    expect(sounding(u.score)).toEqual(sounding(s));
  });
  it('つないだ結果が1つの音符で書けるときは、1つの音符になる（1・2拍目の4分2つ→2分音符）', () => {
    const s = quarters('C4', 'C4');
    const t = run(s, { type: 'tie.toggle', id: ev(s, 0).id }).score;
    expect(written(t)).toEqual(['C4 0 1920', 'r 1920 1920']);
  });
  it('小節線をまたぐタイを外すと、小節ごとの2つの音になる', () => {
    const s = go(emptyScore('4/4', 2), enter(2880, 1920, 'B3'));
    expect(written(s)).toContain('B3 2880 960~');
    const t = run(s, { type: 'tie.toggle', id: ev(s, 2880).id }).score;
    expect(sounding(t)).toEqual(['r 0 2880', 'B3 2880 960', 'B3 3840 960', 'r 4800 2880']);
    expect(t.events.some((e) => e.tie)).toBe(false);
    // 後ろの音は元の2つ目の片のIDを引き継ぐ
    expect(ev(t, 3840).id).toBe(ev(s, 3840).id);
  });
  it('高さが違う・休符・次の音がないときは断る', () => {
    const s = quarters('C4', 'D4', 'D4', 'D4');
    refused(s, { type: 'tie.toggle', id: ev(s, 0).id }, 'tie-pitch');
    refused(emptyScore('4/4', 1), { type: 'tie.toggle', id: 'n1' }, 'rest');
    refused(s, { type: 'tie.toggle', id: ev(s, 2880).id }, 'no-next');
  });
  it('連符の最後の音から次の拍の音へタイを付け外しできる（印で持ち、ほかの編集でも残る）', () => {
    let s = go(emptyScore('4/4', 1), triplet8(0), enter(0, 480, 'C4'), enter(320, 480, 'D4'), enter(640, 480, 'E4'), enter(960, 960, 'E4'));
    s = run(s, { type: 'tie.toggle', id: ev(s, 640).id }).score;
    expect(ev(s, 640).tie).toEqual({ start: true, stop: false });
    expect(ev(s, 960).tie).toEqual({ start: false, stop: true });
    // 同じ小節の別の場所を編集しても（小節が書き直されても）タイは残る
    s = run(s, enter(2880, 960, 'G4')).score;
    expect(ev(s, 960).tie).toEqual({ start: false, stop: true });
    s = run(s, { type: 'tie.toggle', id: ev(s, 640).id }).score;
    expect(s.events.some((e) => e.tie)).toBe(false);
  });
});

describe('連符（N01）', () => {
  it('空の拍に8分3連を作ると、320ずつの休符3つ（連符の印つき）になり、カーソルは頭', () => {
    const r = run(emptyScore('4/4', 1), triplet8(0));
    expect(written(r.score).slice(0, 3)).toEqual(['r 0 320*', 'r 320 320*', 'r 640 320*']);
    expect(r.score.events[0]!.tuplet).toMatchObject({ actual: 3, normal: 2, normalType: 'eighth' });
    expect(r.selection).toEqual({ kind: 'cursor', at: 0 });
  });
  it('N01：三連（C4・休符・D4）、付点8分E♭4＋16分F4、付点4分G4＋8分休符', () => {
    const s = go(
      emptyScore('4/4', 1),
      triplet8(0),
      enter(0, 480, 'C4'), // 8分で入れると連符の1つ分になる
      enter(640, 480, 'D4'),
      enter(960, 720, 'Eb4'),
      enter(1680, 240, 'F4'),
      enter(1920, 1440, 'G4'),
    );
    expect(s.events.map((e) => e.at)).toEqual([0, 320, 640, 960, 1680, 1920, 3360]);
    expect(s.events.map((e) => e.len)).toEqual([320, 320, 320, 720, 240, 1440, 480]);
    expect(s.events.slice(0, 3).map((e) => e.tuplet?.group)).toEqual(['t1', 't1', 't1']);
    expect(s.events[1]!.rest).toBe(true);
    expect(s.events.filter((e) => e.dots).length).toBe(2);
    // 保存（JSON）して読み直しても同じ
    const back = parseScore(JSON.parse(JSON.stringify(s)));
    expect(back).toEqual({ ok: true, score: s });
  });
  it('音のある位置に作ると、その音が1つ目に入る（IDと奏法も引き継ぐ）', () => {
    let s = quarters('C4', 'D4');
    s = run(s, { type: 'artic.toggle', ids: [ev(s, 0).id], artic: 'accent' }).score;
    const id = ev(s, 0).id;
    const t = run(s, triplet8(0)).score;
    expect(written(t).slice(0, 4)).toEqual(['C4 0 320*', 'r 320 320*', 'r 640 320*', 'D4 960 960']);
    expect(ev(t, 0)).toMatchObject({ id, artic: ['accent'] });
  });
  it('4分3連・16分5連も作れる', () => {
    const a = run(emptyScore('4/4', 1), { type: 'tuplet.make', at: 0, unit: 960, actual: 3, normal: 2 }).score;
    expect(written(a).slice(0, 3)).toEqual(['r 0 640*', 'r 640 640*', 'r 1280 640*']);
    const b = run(emptyScore('4/4', 1), { type: 'tuplet.make', at: 960, unit: 240, actual: 5, normal: 4 }).score;
    expect(b.events.filter((e) => e.tuplet).map((e) => e.len)).toEqual([192, 192, 192, 192, 192]);
  });
  it('小節をまたぐ・連符の中に作る・割り切れない・付点の長さは断る', () => {
    const s = emptyScore('4/4', 2);
    refused(s, triplet8(3600), 'tuplet-bar');
    refused(go(s, triplet8(0)), triplet8(320), 'tuplet');
    refused(s, { type: 'tuplet.make', at: 0, unit: 60, actual: 7, normal: 4 }, 'tuplet-length');
    refused(s, { type: 'tuplet.make', at: 0, unit: 720, actual: 3, normal: 2 }, 'tuplet-length');
    refused(s, { type: 'tuplet.make', at: 0, unit: 480, actual: 2, normal: 2 }, 'tuplet-ratio');
  });
  it('連符をやめると、その区間は休みに戻る', () => {
    const s = go(emptyScore('4/4', 1), triplet8(960), enter(960, 480, 'C4'));
    const t = run(s, { type: 'tuplet.remove', group: ev(s, 960).tuplet!.group }).score;
    expect(t.events.some((e) => e.tuplet)).toBe(false);
    expect(sounding(t)).toEqual(['r 0 3840']);
    refused(t, { type: 'tuplet.remove', group: 't1' }, 'missing');
  });
});

describe('連符の中の編集・連符をずらす（POC-14の残り）', () => {
  const base = () => go(emptyScore('4/4', 1), triplet8(960), enter(960, 480, 'C4'), enter(1280, 480, 'D4'), enter(1600, 480, 'E4'));
  it('1つ分の音高変更・上書き・削除（上書き）は連符のまま', () => {
    let s = base();
    s = run(s, { type: 'note.setPitch', id: ev(s, 1280).id, pitch: P('F4') }).score;
    s = run(s, enter(1600, 320, 'G4')).score;
    s = run(s, { type: 'note.delete', ids: [ev(s, 960).id], mode: 'overwrite' }).score;
    expect(written(s).slice(1, 4)).toEqual(['r 960 320*', 'F4 1280 320*', 'G4 1600 320*']);
    expect(new Set(s.events.filter((e) => e.tuplet).map((e) => e.tuplet!.group)).size).toBe(1);
  });
  it('挿入：連符の前に音を入れると、連符が丸ごと後ろへずれる', () => {
    const s = run(base(), enter(0, 480, 'A4', 'insert')).score;
    expect(written(s).filter((e) => e.includes('*'))).toEqual(['C4 1440 320*', 'D4 1760 320*', 'E4 2080 320*']);
  });
  it('挿入で連符が小節線をまたぐ・連符の途中への挿入は断る', () => {
    const last = go(emptyScore('4/4', 1), triplet8(2880), enter(2880, 480, 'C4'));
    refused(last, enter(0, 480, 'A4', 'insert'), 'tuplet');
    refused(base(), enter(1280, 480, 'A4', 'insert'), 'position');
  });
  it('削除（挿入モード）は連符の組ごと消して詰める', () => {
    const s = go(base(), enter(1920, 960, 'G4'));
    const t = run(s, { type: 'note.delete', ids: [ev(s, 1280).id], mode: 'insert' }).score;
    expect(t.events.some((e) => e.tuplet)).toBe(false);
    expect(sounding(t)).toEqual(['r 0 960', 'G4 960 960', 'r 1920 1920']);
  });
  it('連符の前の音を詰める削除で、連符が前へずれる', () => {
    const s = go(base(), enter(0, 960, 'A4'));
    const t = run(s, { type: 'note.delete', ids: [ev(s, 0).id], mode: 'insert' }).score;
    expect(written(t).filter((e) => e.includes('*'))).toEqual(['C4 0 320*', 'D4 320 320*', 'E4 640 320*']);
  });
  it('連符の一部だけにかかる上書き・長さ変更は断り、組を丸ごと覆う上書きはできる', () => {
    const s = base();
    refused(s, enter(1280, 960, 'A4'), 'tuplet');
    refused(s, { type: 'note.setLength', id: ev(s, 960).id, len: 960, mode: 'overwrite' }, 'tuplet');
    const t = run(s, enter(960, 960, 'A4')).score;
    expect(t.events.some((e) => e.tuplet)).toBe(false);
    expect(sounding(t)).toEqual(['r 0 960', 'A4 960 960', 'r 1920 1920']);
  });
});

describe('前打音・奏法・スラー（N03・AT-31）', () => {
  function n03() {
    let s = quarters('C4', 'D4', 'E4', 'F4');
    const [c, d, e, f] = s.events.map((x) => x.id);
    s = go(
      s,
      { type: 'grace.add', id: d!, pitch: P('C#4'), slash: true },
      { type: 'grace.add', id: e!, pitch: P('F#4'), slash: true },
      { type: 'grace.add', id: e!, pitch: P('F4'), slash: true },
      { type: 'grace.add', id: e!, pitch: P('D#4'), slash: true },
      { type: 'artic.toggle', ids: [c!], artic: 'accent' },
      { type: 'artic.toggle', ids: [d!], artic: 'tenuto' },
      { type: 'artic.toggle', ids: [f!], artic: 'staccato' },
      { type: 'slur.add', from: e!, to: c! }, // 逆向きに選んでも前→後ろになる
    );
    return { s, ids: { c: c!, d: d!, e: e!, f: f! } };
  }
  it('前打音1個・3個（順序どおり、8分の小音符）、奏法3種、スラーの両端を保ち、主音の位置は変わらない', () => {
    const { s, ids } = n03();
    expect(s.events.map((x) => x.at)).toEqual([0, 960, 1920, 2880]);
    const pick = (x: NoteEvent) => x.graces?.map((g) => `${name(g.pitch)}/${g.type}/${g.slash}`);
    expect(pick(ev(s, 960))).toEqual(['C#4/eighth/true']);
    expect(pick(ev(s, 1920))).toEqual(['F#4/eighth/true', 'F4/eighth/true', 'D#4/eighth/true']);
    expect(s.events.map((x) => x.artic?.[0])).toEqual(['accent', 'tenuto', undefined, 'staccato']);
    expect(s.slurs).toEqual([{ from: ids.c, to: ids.e }]);
  });
  it('保存（JSON）して読み直しても前打音・奏法・スラーが同じ（AT-31）', () => {
    const { s } = n03();
    expect(parseScore(JSON.parse(JSON.stringify(s)))).toEqual({ ok: true, score: s });
  });
  it('前打音を消すと、その前打音につながるスラーも外れる。スラーは前打音にも付けられる', () => {
    const { s, ids } = n03();
    const g = ev(s, 1920).graces![0]!.id;
    const t = run(s, { type: 'slur.add', from: g, to: ids.f }).score;
    expect(t.slurs).toContainEqual({ from: g, to: ids.f });
    const u = run(t, { type: 'grace.remove', graceId: g }).score;
    expect(ev(u, 1920).graces).toHaveLength(2);
    expect(u.slurs).toEqual([{ from: ids.c, to: ids.e }]);
  });
  it('奏法：全部付いていれば外し、そうでなければ全部に付ける（休符は飛ばす）', () => {
    const s = quarters('C4', 'D4');
    const [a, b] = s.events.map((x) => x.id);
    const rest = ev(s, 1920).id;
    let t = run(s, { type: 'artic.toggle', ids: [a!], artic: 'staccato' }).score;
    t = run(t, { type: 'artic.toggle', ids: [a!, b!, rest], artic: 'staccato' }).score;
    expect(t.events.map((x) => x.artic)).toEqual([['staccato'], ['staccato'], undefined]);
    t = run(t, { type: 'artic.toggle', ids: [a!, b!], artic: 'staccato' }).score;
    expect(t.events.some((x) => x.artic)).toBe(false);
  });
  it('連符の音にも前打音・奏法を付けられる', () => {
    const s = go(emptyScore('4/4', 1), triplet8(0), enter(0, 480, 'C4'));
    const t = go(s, { type: 'grace.add', id: ev(s, 0).id, pitch: P('B3'), slash: true }, { type: 'artic.toggle', ids: [ev(s, 0).id], artic: 'accent' });
    expect(ev(t, 0)).toMatchObject({ tuplet: { group: 't1' }, artic: ['accent'], graces: [{ pitch: P('B3') }] });
  });
  it('休符への前打音・同じ音へのスラー・ないスラーの削除は断る', () => {
    const s = quarters('C4', 'D4');
    refused(s, { type: 'grace.add', id: ev(s, 1920).id, pitch: P('C4'), slash: true }, 'rest');
    refused(s, { type: 'slur.add', from: ev(s, 0).id, to: ev(s, 0).id }, 'slur-same');
    refused(s, { type: 'slur.remove', from: ev(s, 0).id, to: ev(s, 960).id }, 'missing');
    refused(s, { type: 'grace.remove', graceId: 'g9' }, 'missing');
  });
  it('スラーを外す（逆向きに選んでもよい）・同じスラーは重ねない', () => {
    const s = quarters('C4', 'D4');
    const [a, b] = s.events.map((x) => x.id);
    const t = go(s, { type: 'slur.add', from: a!, to: b! }, { type: 'slur.add', from: a!, to: b! });
    expect(t.slurs).toHaveLength(1);
    expect(run(t, { type: 'slur.remove', from: b!, to: a! }).score.slurs).toEqual([]);
  });
});

describe('綴り直し（N04）', () => {
  it('D♯4だけをE♭4に変える。IDと長さ、後ろの音は変わらない', () => {
    const s = go(emptyScore('4/4', 1), enter(0, 120, 'D#4'), enter(120, 120, 'Eb4'), enter(960, 2880, 'C4'));
    const id = ev(s, 0).id;
    const t = run(s, { type: 'note.respell', id, pitch: P('Eb4') }).score;
    expect(ev(t, 0)).toMatchObject({ id, len: 120, pitch: P('Eb4') });
    expect(ev(t, 120)).toEqual(ev(s, 120));
    expect(t.events.slice(2)).toEqual(s.events.slice(2));
  });
  it('タイでつながった音は全部の片が変わり、ダブルシャープも使える', () => {
    const s = go(emptyScore('4/4', 2), enter(2880, 1920, 'G4'));
    const t = run(s, { type: 'note.respell', id: ev(s, 3840).id, pitch: P('F##4') }).score;
    expect(t.events.filter((e) => e.pitch).map((e) => name(e.pitch))).toEqual(['F##4', 'F##4']);
  });
  it('鳴る高さが変わる指定・休符は断る', () => {
    const s = quarters('C4');
    refused(s, { type: 'note.respell', id: ev(s, 0).id, pitch: P('D4') }, 'respell-pitch');
    refused(s, { type: 'note.respell', id: ev(s, 960).id, pitch: P('D4') }, 'rest');
  });
});

describe('元の楽譜を変えない・ランダム編集', () => {
  it('A2のどの編集も元の楽譜を変えない（Undoのため）', () => {
    const s = go(quarters('C4', 'C4', 'D4'), triplet8(2880));
    const before = JSON.stringify(s);
    const id = ev(s, 0).id;
    const cmds: Command[] = [
      { type: 'tie.toggle', id },
      triplet8(0),
      { type: 'tuplet.remove', group: 't1' },
      { type: 'grace.add', id, pitch: P('B3'), slash: true },
      { type: 'artic.toggle', ids: [id], artic: 'tenuto' },
      { type: 'slur.add', from: id, to: ev(s, 960).id },
      { type: 'note.respell', id, pitch: P('B#3') },
    ];
    for (const c of cmds) expect(apply(s, c).ok, c.type).toBe(true);
    expect(JSON.stringify(s)).toBe(before);
  });

  // 断ってよい理由（それ以外＝楽譜を壊しかけた・想定外は失敗）
  const OK = new Set([
    'too-many-measures', 'position', 'length', 'tuplet', 'tuplet-bar', 'tuplet-length', 'last-measure', 'pickup', 'pitch-range',
    'out-of-range', 'missing', 'rest', 'no-next', 'tie-pitch', 'tie-graces', 'slur-same', 'respell-pitch',
  ]);
  const PITCHES = ['C4', 'E5', 'G#4', 'Bb3', null];
  const LENS = [1920, 960, 720, 480, 320, 240];
  function randomRun(start: Score, seed: number, steps: number) {
    // 決まった順に出る乱数（mulberry32）。同じseedなら毎回同じ編集になる
    let x = seed;
    const rnd = (n: number) => {
      x = (x + 0x6d2b79f5) | 0;
      let t = Math.imul(x ^ (x >>> 15), 1 | x);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    let s = start, done = 0;
    for (let i = 0; i < steps; i++) {
      const e = s.events[rnd(s.events.length)]!;
      const e2 = s.events[rnd(s.events.length)]!;
      const p = PITCHES[rnd(PITCHES.length)];
      const mode = rnd(2) ? 'insert' : 'overwrite';
      const grace = s.events.flatMap((y) => y.graces ?? [])[0];
      const op = rnd(13);
      const c: Command =
        op === 0 ? { type: 'tie.toggle', id: e.id }
        : op === 1 ? { type: 'tuplet.make', at: Math.floor(e.at / 480) * 480, unit: rnd(2) ? 480 : 240, actual: 3, normal: 2 }
        : op === 2 ? { type: 'tuplet.remove', group: e.tuplet?.group ?? 'none' }
        : op === 3 ? { type: 'grace.add', id: e.id, pitch: P(p ?? 'D4'), slash: true }
        : op === 4 ? { type: 'grace.remove', graceId: grace?.id ?? 'none' }
        : op === 5 ? { type: 'artic.toggle', ids: [e.id, e2.id], artic: rnd(2) ? 'accent' : 'staccato' }
        : op === 6 ? { type: 'slur.add', from: e.id, to: e2.id }
        : op === 7 ? { type: 'note.respell', id: e.id, pitch: e.pitch ? { ...e.pitch, step: e.pitch.step === 'B' ? 'C' : e.pitch.step, alter: 0 } : P('C4') }
        : op === 8 ? { type: 'note.delete', ids: [e.id], mode }
        : op === 9 ? { type: 'note.setPitch', id: e.id, pitch: P(p ?? 'A4') }
        : op === 10 ? { type: 'note.setLength', id: e.id, len: LENS[rnd(LENS.length)]!, mode }
        : enter(rnd(2) ? e.at : Math.floor(e.at / 240) * 240, LENS[rnd(LENS.length)]!, p ?? null, mode);
      const before = JSON.stringify(s);
      const r = apply(s, c);
      if (r.ok) {
        expect(checkScore(r.score), `手${i} ${JSON.stringify(c)}`).toEqual([]);
        s = r.score;
        done++;
      } else {
        expect(OK.has(r.code), `手${i} ${JSON.stringify(c)} → ${r.code}: ${r.message}`).toBe(true);
        expect(JSON.stringify(s)).toBe(before);
      }
    }
    return done;
  }
  it('空の楽譜にA1・A2の編集を500回しても約束を破らない', () => {
    expect(randomRun(emptyScore('4/4', 4), 3, 500)).toBeGreaterThan(120);
  });
  it.each(FIXTURE_NAMES)('MuseScoreの譜例%sに300回編集しても約束を破らない', (nm) => {
    const r = parseScore(loadFixture(nm));
    if (!r.ok) throw new Error(nm);
    expect(randomRun(r.score, 17, 300)).toBeGreaterThan(60);
  });
});
