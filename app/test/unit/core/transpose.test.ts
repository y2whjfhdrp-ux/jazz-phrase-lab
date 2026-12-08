// Phase 3 T1：移調の芯（設計§4.1）。
// 答えはPOC-05の poc-05/transpose.js（POC-05で手書きの表とTonalの両方と照合済み）と、その手書きの表。POCのコードは比べる相手としてだけ使う。
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseScore } from '../../../src/core/model/check';
import type { KeyName, Score } from '../../../src/core/model/score';
import { intervalBetween, intervalOfSemitones, referenceKeyOf, TransposeError, transposeScore } from '../../../src/core/transpose';
import { FIXTURE_NAMES, loadFixture } from './fixtures';

const repo = join(__dirname, '../../../..');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let T: Any, PH: Record<string, Any>;
beforeAll(async () => {
  T = createRequire(import.meta.url)(join(repo, 'poc-05/transpose.js'));
  PH = (await import(pathToFileURL(join(repo, 'poc-05/test/phrases.mjs')).href)).ALL;
});

const BAR = 3840;
const key = (s: string): KeyName => {
  const minor = s.endsWith('m');
  const t = minor ? s.slice(0, -1) : s;
  return { tonic: { step: t[0] as 'C', alter: t[1] === '#' ? 1 : t[1] === 'b' ? -1 : 0 }, mode: minor ? 'minor' : 'major' };
};
const kn = (k: KeyName) => T.name({ step: k.tonic.step, alter: k.tonic.alter }, false) + (k.mode === 'minor' ? 'm' : '');
const pcName = (n: { step: string; alter: number }) => T.name({ step: n.step, alter: n.alter }, false);

/** POC-05の楽譜（POC-04の形＋baseKey・analysisKeys）→ アプリの楽譜 */
function fromPoc(p: Any, like?: Score): Score {
  const at2m = (at: number) => p.measures.findIndex((m: Any) => m.at === at);
  const clef = like ? like.clef : p.measures[0].clef?.sign === 'G' ? 'treble' : 'bass';
  const data = {
    version: 1,
    clef,
    referenceKey: p.baseKey ? { tonic: { step: p.baseKey.step, alter: p.baseKey.alter }, mode: p.baseKey.mode === 'minor' ? 'minor' : 'major' } : null,
    measures: like ? like.measures : p.measures.map((m: Any) => ({ at: m.at, len: m.len, time: '4/4' })),
    keys: p.measures.flatMap((m: Any, i: number) => (m.key ? [{ measure: i, fifths: m.key.fifths }] : [])),
    analysisKeys: (p.analysisKeys ?? []).map((a: Any) => ({ measure: at2m(a.at), key: { tonic: { step: a.step, alter: a.alter }, mode: a.mode === 'minor' ? 'minor' : 'major' } })),
    events: structuredClone(p.events),
    chords: p.chords.map((c: Any, i: number) => ({ id: 'c' + (i + 1), ...structuredClone(c) })),
    slurs: [],
  };
  const r = parseScore(data);
  if (!r.ok) throw new Error(JSON.stringify(r.problems));
  return r.score;
}
/** アプリの楽譜 → POC-05の楽譜（調号のモードは持たない） */
function toPoc(s: Score): Any {
  const keyAt = new Map(s.keys.map((k) => [k.measure, k.fifths]));
  const out: Any = {
    title: '', partName: '',
    measures: s.measures.map((m, i) => ({ number: String(i + 1), implicit: false, at: m.at, len: m.len, time: null, key: keyAt.has(i) ? { fifths: keyAt.get(i), mode: null } : null, clef: i === 0 ? { sign: s.clef === 'treble' ? 'G' : 'F', line: s.clef === 'treble' ? '2' : '4', octave: null } : null, barRight: null })),
    events: structuredClone(s.events),
    chords: s.chords.map(({ id: _id, ...c }) => structuredClone(c)),
    slurs: [],
  };
  if (s.referenceKey) out.baseKey = { ...s.referenceKey.tonic, mode: s.referenceKey.mode };
  if (s.analysisKeys.length) out.analysisKeys = s.analysisKeys.map((a) => ({ at: s.measures[a.measure]!.at, ...a.key.tonic, mode: a.key.mode }));
  return out;
}

/** 比べるための要約：音符ごとの綴りと臨時記号、コード、調号、分析用調性、基準キー */
function summary(s: Score) {
  const notes: Record<string, string> = {};
  for (const e of s.events) {
    for (const g of e.graces ?? []) notes[g.id] = T.name(g.pitch) + (g.acc ? ' ' + JSON.stringify(g.acc) : '');
    if (e.pitch) notes[e.id] = T.name(e.pitch) + (e.acc ? ' ' + JSON.stringify(e.acc) : '');
  }
  return {
    notes,
    chords: s.chords.map((c) => pcName(c.root) + (c.bass ? '/' + pcName(c.bass) : '')),
    keys: s.keys.map((k) => k.fifths),
    analysis: s.analysisKeys.map((a) => `${a.measure}:${kn(a.key)}`),
    ref: s.referenceKey ? kn(s.referenceKey) : null,
  };
}
/** POC-05の答えを、アプリの楽譜と同じ要約にする */
const pocSummary = (p: Any, app: Score) => summary(fromPoc(p, app));

const MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B', 'C#', 'F#', 'Cb'];
const MINOR = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm', 'Abm', 'D#m', 'A#m'];
const deepFreeze = <X>(o: X): X => {
  if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
};

/** 試す楽譜：POC-05の手書きのフレーズ（P01〜P05・P07）と、POC-04の譜例X01〜X05（調号から基準キー・分析用調性を付ける） */
function cases(): [string, Any, Score][] {
  const ps = Object.entries(PH).map(([n, p]) => [n, p, fromPoc(p)] as [string, Any, Score]);
  const xs = FIXTURE_NAMES.map((n) => {
    const x = loadFixture(n) as Score;
    const p = T.withKeys(toPoc(x));
    return [n, p, fromPoc(p, x)] as [string, Any, Score];
  });
  return [...ps, ...xs];
}

describe('POC-05と同じ結果（全フレーズ×15キー）', () => {
  it('音符の綴り・臨時記号・コード・調号・分析用調性・基準キー・知らせがPOC-05と一致する', () => {
    let n = 0;
    const bad: unknown[] = [];
    for (const [pid, p, app] of cases()) {
      const src = deepFreeze(app);
      const targets = p.baseKey.mode === 'minor' ? MINOR : MAJOR;
      for (const k of targets) {
        const want = T.transpose(p, { key: k.replace(/m$/, '') });
        const iv = want.report.interval;
        const got = transposeScore(src, { interval: { steps: iv.steps, semitones: iv.semis } });
        n++;
        const a = summary(got.score), b = pocSummary(want.score, app);
        if (JSON.stringify(a) !== JSON.stringify(b)) bad.push({ pid, k, got: a, want: b });
        const fixed = got.notices.filter((x) => x.kind === 'key-respelled').length;
        const far = got.notices.filter((x) => x.kind === 'analysis-key-far').length;
        if (fixed !== want.report.sections.length || far !== want.report.analysisOver.length) bad.push({ pid, k, fixed, far, want: want.report });
        if (!parseScore(got.score).ok) bad.push({ pid, k, invalid: true });
      }
    }
    expect(bad).toEqual([]);
    expect(n).toBe(11 * 15);
  });
});

describe('POC-05の手書きの表', () => {
  const IIVI: Record<string, string> = {
    C: 'D G C', Db: 'Eb Ab Db', D: 'E A D', Eb: 'F Bb Eb', E: 'F# B E', F: 'G C F', Gb: 'Ab Db Gb', G: 'A D G', Ab: 'Bb Eb Ab', A: 'B E A', Bb: 'C F Bb', B: 'C# F# B',
    'C#': 'D# G# C#', 'F#': 'G# C# F#', Cb: 'Db Gb Cb',
  };
  const FIFTHS: Record<string, number> = { C: 0, Db: -5, D: 2, Eb: -3, E: 4, F: -1, Gb: -6, G: 1, Ab: -4, A: 3, Bb: -2, B: 5, 'C#': 7, 'F#': 6, Cb: -7 };
  it('II–V–Iを15キーへ：コード・調号・基準キー・分析用調性（P01）', () => {
    const src = fromPoc(PH.P01);
    for (const k of Object.keys(IIVI)) {
      const r = transposeScore(src, { interval: intervalBetween(src.referenceKey!, key(k)) }).score;
      expect(r.chords.map((c) => pcName(c.root)).join(' '), k).toBe(IIVI[k]);
      expect(r.keys[0]!.fifths, k).toBe(FIFTHS[k]);
      expect(kn(r.referenceKey!), k).toBe(k);
      expect(kn(r.analysisKeys[0]!.key), k).toBe(k);
    }
  });
  it('旋律の綴り：E では D♯→F𝄪 にならず G になる（P01）', () => {
    const src = fromPoc(PH.P01);
    const r = transposeScore(src, { interval: intervalBetween(src.referenceKey!, key('E')) }).score;
    const names = r.events.filter((e) => e.pitch).map((e) => pcName(e.pitch!)).join(' ');
    expect(names).toBe('F# A C# E D# D C# B B C B A G# F# G G# E D# B A# B G#');
  });
  it('途中の転調：調号が8個以上になる区間は異名同音の調に直し、知らせる（P04 → D♭）', () => {
    const src = fromPoc(PH.P04);
    const r = transposeScore(src, { interval: intervalBetween(src.referenceKey!, key('Db')) });
    expect(r.score.keys.map((k) => k.fifths)).toEqual([-5, -1, 3]);
    expect(r.score.analysisKeys.map((a) => kn(a.key)).join(' ')).toBe('Db F Dm A');
    expect(r.notices).toContainEqual({ kind: 'key-respelled', measure: 4, from: -9, to: 3 });
  });
  it('分析用調性だけが8個以上なら直さずに知らせる（P03 → C♭）', () => {
    const src = fromPoc(PH.P03);
    const r = transposeScore(src, { interval: intervalBetween(src.referenceKey!, key('Cb')) });
    expect(kn(r.score.analysisKeys[0]!.key)).toBe('Fb');
    expect(r.notices).toContainEqual({ kind: 'analysis-key-far', measure: 0, key: key('Fb') });
  });
});

describe('キーからキーへの音程（intervalBetween、設計§4.2）', () => {
  it('元の高さに近いほう。F → B♭ は完全4度上、F → E は短2度下', () => {
    expect(intervalBetween(key('F'), key('Bb'))).toEqual({ steps: 3, semitones: 5 });
    expect(intervalBetween(key('F'), key('E'))).toEqual({ steps: -1, semitones: -1 });
    expect(intervalBetween(key('Bb'), key('Bb'))).toEqual({ steps: 0, semitones: 0 });
  });
  it('POC-05と同じ。ただし増4度・減5度（同じ距離）は上へ（H0の約束）', () => {
    for (const base of [...MAJOR, ...MINOR]) for (const to of base.endsWith('m') ? MINOR : MAJOR) {
      const b = key(base), t = key(to);
      const p = T.between({ ...b.tonic }, { ...t.tonic }, -6, 5);
      const want = p.semis === -6 ? { steps: p.steps + 7, semitones: 6 } : { steps: p.steps, semitones: p.semis };
      expect(intervalBetween(b, t), `${base}→${to}`).toEqual(want);
    }
    expect(intervalBetween(key('C'), key('F#'))).toEqual({ steps: 3, semitones: 6 });
    expect(intervalBetween(key('C'), key('Gb'))).toEqual({ steps: 4, semitones: 6 });
  });
  it('調号が8個以上になるキーは断る', () => {
    expect(() => intervalBetween(key('C'), key('Fb'))).toThrow(TransposeError);
  });
});

describe('半音の数からの音程（intervalOfSemitones）', () => {
  it('POC-05と同じ（移った先が既定の綴りのキーになる）', () => {
    for (const base of ['C', 'F', 'Bb', 'Eb', 'E', 'F#', 'Cm', 'Am', 'G#m', 'Ebm']) {
      const b = key(base);
      for (let n = -11; n <= 11; n++) {
        const p = T.plan({ baseKey: { ...b.tonic, mode: b.mode } }, { semis: n }).interval;
        expect(intervalOfSemitones(n, b), `${base} ${n}`).toEqual({ steps: p.steps, semitones: p.semis });
      }
    }
  });
});

describe('基準キー（referenceKeyOf）', () => {
  it('未設定なら最初の調号の長調（「調号から」）、設定済みならそのまま', () => {
    const x1 = loadFixture('X01') as Score;
    expect(referenceKeyOf(x1)).toEqual({ key: key('Bb'), fromSignature: true });
    expect(referenceKeyOf({ ...x1, referenceKey: key('Gm') })).toEqual({ key: key('Gm'), fromSignature: false });
  });
  it('移調しても未設定は未設定のまま。設定済みは同じ音程で動く', () => {
    const x1 = loadFixture('X01') as Score;
    expect(transposeScore(x1, { interval: { steps: 3, semitones: 5 } }).score.referenceKey).toBeNull();
    const r = transposeScore({ ...x1, referenceKey: key('Gm') }, { interval: { steps: 3, semitones: 5 } }).score;
    expect(r.referenceKey).toEqual(key('Cm'));
    expect(referenceKeyOf(transposeScore(x1, { interval: { steps: 3, semitones: 5 } }).score).key).toEqual(key('Eb'));
  });
});

describe('X01〜X05を12キーへ移して戻す', () => {
  // 鳴る高さ・調号・コードは必ず元に戻る。綴りは、移調で生まれたダブル♯などを簡単にした音だけ元と違うことがある
  // （C→E で D♯→F𝄪→G、戻すと E♭）。だから移調は常に正本から計算する（設計§4.1）
  const sounding = (s: Score) => ({
    notes: s.events.flatMap((e) => [...(e.graces ?? []).map((g) => `${g.id}:${T.midi(g.pitch)}`), ...(e.pitch ? [`${e.id}:${T.midi(e.pitch)}`] : [])]),
    chords: s.chords.map((c) => `${T.pc(c.root)}/${c.bass ? T.pc(c.bass) : ''}`),
    keys: s.keys,
  });
  it.each(FIXTURE_NAMES)('%s：鳴る高さ・調号・コードが元に戻る、正本は変わらない、音符のidは同じ', (name) => {
    const src = deepFreeze(loadFixture(name) as Score);
    const before = JSON.stringify(src);
    const ref = referenceKeyOf(src).key;
    let respelled = 0;
    for (const k of MAJOR.slice(0, 12)) {
      const iv = intervalBetween(ref, key(k));
      const there = transposeScore(src, { interval: iv }).score;
      expect(there.events.map((e) => e.id)).toEqual(src.events.map((e) => e.id));
      const back = transposeScore(there, { interval: { steps: -iv.steps, semitones: -iv.semitones } }).score;
      expect(sounding(back), `${name} ${k}`).toEqual(sounding(src));
      // 綴りが変わった音は、行きでダブル♯・ダブル♭を簡単にした音だけ
      src.events.forEach((e, i) => {
        if (!e.pitch || T.name(e.pitch) === T.name(back.events[i]!.pitch)) return;
        respelled++;
        const raw = T.addTo(e.pitch, { steps: iv.steps, semis: iv.semitones });
        expect(Math.abs(raw.alter), `${name} ${k} ${e.id}`).toBe(2);
      });
    }
    expect(respelled).toBeLessThan(10);
    expect(JSON.stringify(src)).toBe(before);
  });
});

describe('オクターブ・手直し・加線の知らせ', () => {
  const p07 = () => fromPoc(PH.P07);
  it('オクターブ：音程に1オクターブずつ足す', () => {
    const src = p07();
    const up = transposeScore(src, { interval: { steps: 0, semitones: 0 }, octave: 1 }).score;
    const down = transposeScore(src, { interval: { steps: 0, semitones: 0 }, octave: -1 }).score;
    src.events.forEach((e, i) => {
      if (!e.pitch) return;
      expect(T.midi(up.events[i]!.pitch)).toBe(T.midi(e.pitch) + 12);
      expect(T.midi(down.events[i]!.pitch)).toBe(T.midi(e.pitch) - 12);
    });
    expect(up.keys).toEqual(src.keys);
  });
  it('楽譜に書けない高さ（オクターブ0〜9の外）になるなら断る', () => {
    const src = p07();
    // いちばん低いG2を2オクターブと長7度下げると、オクターブ0より下になる
    expect(() => transposeScore(src, { interval: { steps: -6, semitones: -11 }, octave: -2 })).toThrow(TransposeError);
  });
  it('加線4本以上の音があれば「オクターブを動かせます」と知らせる（ヘ音記号は B4 以上・F1 以下）', () => {
    const src = p07(); // ヘ音記号、G2〜G5
    const pos = (p: { step: string; octave: number }) => 'CDEFGAB'.indexOf(p.step) + 7 * p.octave;
    for (const octave of [0, 1, -1]) {
      const r = transposeScore(src, { interval: { steps: 0, semitones: 0 }, octave });
      const notes = r.score.events.filter((e) => e.pitch);
      const up = notes.filter((e) => pos(e.pitch!) >= 34).map((e) => e.id);
      const down = notes.filter((e) => pos(e.pitch!) <= 10).map((e) => e.id);
      const want = [...(up.length ? [{ kind: 'ledger-lines', ids: up, dir: 'up' }] : []), ...(down.length ? [{ kind: 'ledger-lines', ids: down, dir: 'down' }] : [])];
      expect(r.notices.filter((x) => x.kind === 'ledger-lines'), String(octave)).toEqual(want);
    }
    // 1オクターブ上げると G5 → G6 などで上の知らせ、下げても F1 までは届かない
    expect(transposeScore(src, { interval: { steps: 0, semitones: 0 }, octave: 1 }).notices.some((x) => x.kind === 'ledger-lines' && x.dir === 'up')).toBe(true);
    expect(transposeScore(src, { interval: { steps: 0, semitones: 0 }, octave: -1 }).notices.some((x) => x.kind === 'ledger-lines' && x.dir === 'down')).toBe(false);
  });
  it('一時移調中の綴りの手直し：同じ高さなら入れ、臨時記号も付け直す。違う高さは断る', () => {
    const src = fromPoc(PH.P01);
    const iv = intervalBetween(src.referenceKey!, key('E'));
    const plain = transposeScore(src, { interval: iv }).score;
    const target = plain.events.find((e) => e.pitch && pcName(e.pitch) === 'G#')!; // G♯4 → A♭4
    const r = transposeScore(src, { interval: iv, respell: [{ id: target.id, pitch: { step: 'A', alter: -1, octave: target.pitch!.octave } }] }).score;
    const got = r.events.find((e) => e.id === target.id)!;
    expect(got.pitch).toEqual({ step: 'A', alter: -1, octave: target.pitch!.octave });
    expect(got.acc).toEqual({ value: 'flat' });
    expect(() => transposeScore(src, { interval: iv, respell: [{ id: target.id, pitch: { step: 'A', alter: 0, octave: 4 } }] })).toThrow(TransposeError);
  });
});

describe('速さ（NFR-P06：移調0.5秒以内）', () => {
  it('X01〜X05を12キーへ移すのが1回0.5秒以内', () => {
    for (const name of FIXTURE_NAMES) {
      const src = loadFixture(name) as Score;
      const ref = referenceKeyOf(src).key;
      for (const k of MAJOR.slice(0, 12)) {
        const t0 = performance.now();
        transposeScore(src, { interval: intervalBetween(ref, key(k)) });
        expect(performance.now() - t0).toBeLessThan(500);
      }
    }
  });
});
