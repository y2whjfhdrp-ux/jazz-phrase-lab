// POC-02の描画の検証ケース（R01〜R15）を、新しい楽譜データ（正本）の形で作り直したもの。
// POC-02は「鳴る音」で書いていたので、core/edit の notate（分け直しの規則）で記譜どおりに直してから使う。
// 連符だけは分け直さないので、ここで直接書く。
import { notate, type SoundingNote } from '../../../src/core/edit/renotate';
import { parseScore } from '../../../src/core/model/check';
import { SCORE_VERSION, type ChordEvent, type Measure, type NoteEvent, type Pitch, type Score } from '../../../src/core/model/score';
import { measureLength, type Meter } from '../../../src/core/model/tick';

interface Item {
  pitch: string; // 'C4'・'Eb4'・'F#4'・'Fn4'、休符は 'R'
  len: number;
  artic?: NoteEvent['artic'];
  grace?: string[];
  /** 三連符のまとまりの名前（同じ名前の3つで1組） */
  triplet?: string;
}
interface Options {
  clef?: Score['clef'];
  pickup?: number;
  chords?: [number, string][];
  /** 小節ごとの調号（♯の数、♭はマイナス） */
  keys?: number[];
  /** 小節ごとの拍のまとめ方（Tick）。なければ既定 */
  beams?: (number[] | undefined)[];
  slur?: [string, string];
}

export function pitch(p: string): Pitch {
  const m = /^([A-G])(#|b|n|##|bb)?(\d)$/.exec(p);
  if (!m) throw new Error(p);
  const alter = { '#': 1, '##': 2, b: -1, bb: -2, n: 0 }[m[2] ?? 'n'] ?? 0;
  return { step: m[1] as Pitch['step'], alter, octave: Number(m[3]) };
}

const CHORDS: Record<string, Pick<ChordEvent, 'kind' | 'kindAttrs'>> = {
  '7': { kind: 'dominant' },
  '△7': { kind: 'major-seventh' },
  '-7': { kind: 'minor-seventh' },
};
function chord(at: number, label: string, i: number): ChordEvent {
  const m = /^([A-G])([b#]?)(.*)$/.exec(label)!;
  return {
    id: `c${i}`,
    at,
    root: { step: m[1] as Pitch['step'], alter: m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0 },
    ...CHORDS[m[3]!]!,
  };
}

export function build(items: Item[], meters: Meter[], o: Options = {}): Score {
  let at = 0;
  const measures: Measure[] = meters.map((time, i) => {
    const len = i === 0 && o.pickup ? o.pickup : measureLength(time);
    const m: Measure = { at, len, time };
    if (i === 0 && o.pickup) m.pickup = true;
    const beams = o.beams?.[i];
    if (beams) m.beams = beams;
    at += len;
    return m;
  });
  const end = at;
  at = 0;
  let g = 0;
  const sounding: SoundingNote[] = items.map((it, i) => {
    const s: SoundingNote = { id: `n${i}`, at, len: it.len };
    if (it.pitch !== 'R') s.pitch = pitch(it.pitch);
    if (it.artic) s.artic = it.artic;
    if (it.grace) s.graces = it.grace.map((p) => ({ id: `g${g++}`, pitch: pitch(p), type: 'eighth' }));
    if (it.triplet) {
      const e: NoteEvent = { id: s.id, at, len: it.len, type: 'eighth', tuplet: { actual: 3, normal: 2, group: it.triplet } };
      if (s.pitch) e.pitch = s.pitch;
      else e.rest = true;
      s.fixed = e;
    }
    at += it.len;
    return s;
  });
  if (at < end) sounding.push({ id: 'pad', at, len: end - at });
  let k = 0;
  const events = notate(sounding, measures, { newId: (p) => `${p}x${k++}` });
  const keys = (o.keys ?? [0]).flatMap((fifths, i, a) => (i === 0 || a[i - 1] !== fifths ? [{ measure: i, fifths }] : []));
  const score: Score = {
    version: SCORE_VERSION,
    clef: o.clef ?? 'treble',
    referenceKey: null,
    measures,
    keys,
    analysisKeys: [],
    events,
    chords: (o.chords ?? []).map(([t, l], i) => chord(t, l, i)),
    slurs: o.slur ? [{ from: o.slur[0], to: o.slur[1] }] : [],
  };
  const r = parseScore(score);
  if (!r.ok) throw new Error(JSON.stringify(r.problems));
  return r.score;
}

const seq = (pitches: string[], lens: number | number[]): Item[] =>
  pitches.map((p, i) => ({ pitch: p, len: Array.isArray(lens) ? lens[i]! : lens }));

let tg = 0;
const rhythm = (): Item[] => {
  const t = `t${tg++}`;
  return [
    { pitch: 'C4', len: 320, triplet: t },
    { pitch: 'R', len: 320, triplet: t },
    { pitch: 'D4', len: 320, triplet: t },
    ...seq(['Eb4', 'F4', 'G4', 'R'], [720, 240, 1440, 480]),
  ];
};
const repeat = (n: number) => build(Array.from({ length: n }, rhythm).flat(), Array(n).fill('4/4'));

export const cases: Record<string, Score> = {};
cases.R01 = build(seq(['C4', 'E4', 'A5', 'C6'], 960), ['4/4']);
cases.R01bass = build(seq(['C4', 'A3', 'E2', 'C2'], 960), ['4/4'], { clef: 'bass' });
cases.R02 = build(
  [3840, 1920, 960, 480, 240, 120].flatMap((len) => ['C4', 'R'].flatMap((p) => seq(Array(3840 / len).fill(p), len))),
  Array(12).fill('4/4'),
);
cases.R03 = repeat(1);
cases.R04 = build(seq(['D#4', 'Eb4', 'R', 'R', 'C4'], [120, 120, 240, 480, 2880]), ['4/4']);
cases.R04after = build(seq(['Eb4', 'Eb4', 'R', 'R', 'C4'], [120, 120, 240, 480, 2880]), ['4/4']);
cases.R05 = build(seq(['R', 'B3', 'C4', 'R'], [2880, 1920, 960, 1920]), ['4/4', '4/4'], {
  chords: [
    [0, 'G7'],
    [4320, 'C△7'],
  ],
});
cases.R06 = build(
  [
    { pitch: 'C4', len: 960, artic: ['accent'] },
    { pitch: 'D4', len: 960, artic: ['tenuto'], grace: ['C#4'] },
    { pitch: 'E4', len: 960, grace: ['F#4', 'Fn4', 'D#4'] },
    { pitch: 'F4', len: 960, artic: ['staccato'] },
  ],
  ['4/4'],
  { slur: ['n0', 'n2'] },
);
export const METER_CASES: Meter[] = ['2/2', '2/4', '3/4', '4/4', '5/4', '7/4', '6/8', '7/8', '9/8', '12/8'];
METER_CASES.forEach((m, i) => {
  const [n, d] = m.split('/').map(Number) as [number, number];
  cases[`R07${String.fromCharCode(97 + i)}`] = build(seq(Array(n).fill('C4'), 3840 / d), [m]);
});
const seven = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4'];
cases.R08before = build(seq([...seven, ...seven], 480), ['7/8', '7/8']);
cases.R08 = build(seq([...seven, ...seven], 480), ['7/8', '7/8'], { beams: [undefined, [1440, 960, 960]] });
cases.R09 = build(seq(['C4', 'D4', 'E4', 'F4'], [3840, 3840, 1920, 1920]), ['4/4', '3/4', '7/8', '7/8']);
cases.R10 = build(seq(['A4', 'A4', 'A4'], 3840), ['4/4', '4/4', '4/4'], { keys: [0, 1, 1], chords: [[0, 'D-7']] });
cases.R10F = build(seq(['Fn4', 'Fn4', 'Fn4'], 3840), ['4/4', '4/4', '4/4'], { keys: [0, 1, 1] });
for (const n of [1, 4, 8, 16]) cases[`R11x${n}`] = repeat(n);
const r12 = [{ pitch: 'G3', len: 480 }, ...Array.from({ length: 16 }, () => seq(['C4', 'D4', 'E4', 'F4'], 960)).flat()];
r12[r12.length - 1]!.artic = ['accent'];
cases.R12 = build(r12, Array(17).fill('4/4'), { pickup: 480, chords: [[58080, 'G7']] });
cases.R14b = cases.R04after;
// 追加：段の頭のタイ（2小節目の頭がタイの続き）・前打音から主音へのスラー・連桁（16分は1拍ずつ）
cases.B1tie = build(seq(['C4', 'D4', 'E4', 'F4', 'G4'], [960, 960, 960, 1920, 2880]), ['4/4', '4/4']);
// E5：連符を含む半小節は1拍ごとに連桁を切る（8分2つ｜3連符｜8分4つ、2小節目は8分4つ｜3連符｜8分2つ）
cases.B1trip = build(
  [
    ...seq(['C5', 'D5'], 480),
    ...['E5', 'F5', 'G5'].map((p) => ({ pitch: p, len: 320, triplet: 'bt1' })),
    ...seq(['A4', 'B4', 'C5', 'D5'], 480),
    ...seq(['C5', 'D5', 'E5', 'F5'], 480),
    ...['E5', 'F5', 'G5'].map((p) => ({ pitch: p, len: 320, triplet: 'bt2' })),
    ...seq(['A4', 'B4'], 480),
  ],
  ['4/4', '4/4'],
);
cases.B1beam = build(seq(Array(8).fill('C5').concat(Array(4).fill('D5')), [240, 240, 240, 240, 240, 240, 240, 240, 480, 480, 480, 480]), ['4/4']);

// POC-04のMuseScore譜例（S1で変換したもの）。コード・連符・タイが実際の楽譜に近い形で入っている
import X01 from '../../fixtures/scores/X01.json';
import X02 from '../../fixtures/scores/X02.json';
import X03 from '../../fixtures/scores/X03.json';
import X04 from '../../fixtures/scores/X04.json';
import X05 from '../../fixtures/scores/X05.json';
for (const [k, v] of Object.entries({ X01, X02, X03, X04, X05 })) {
  const r = parseScore(v);
  if (!r.ok) throw new Error(k);
  cases[k] = r.score;
}
