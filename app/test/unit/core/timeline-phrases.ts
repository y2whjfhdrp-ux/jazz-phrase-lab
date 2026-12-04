// POC-06の検証フレーズ Q01〜Q10（POC-06 phrases.js を新しい楽譜の形に書き直したもの）。
// 書き方：'C4 480'、長さの後ろに印：'~' 次とタイ、'.' スタッカート、'>' アクセント、'-' テヌート、
// 'g:D4,E4' 前打音、't:3/2:eighth' 連符（続けて t: がつく間は同じ連符。'|' で区切る）
import type { Measure, NoteEvent, Score } from '../../../src/core/model/score';
import { SCORE_VERSION } from '../../../src/core/model/score';
import { measureLength, type Meter } from '../../../src/core/model/tick';
import { P } from './fixtures';

const TYPE: Record<number, [NonNullable<NoteEvent['type']>, number]> = {
  3840: ['whole', 0], 2880: ['half', 1], 1920: ['half', 0], 1440: ['quarter', 1], 960: ['quarter', 0],
  720: ['eighth', 1], 480: ['eighth', 0], 240: ['16th', 0], 120: ['32nd', 0],
};

export function phrase(meters: Meter[], bars: string[][], opts: { pickup?: boolean } = {}): Score {
  let at = 0, nid = 0, tup = 0, prevTie = false;
  let inTup: string | null = null;
  const measures: Measure[] = [], events: NoteEvent[] = [];
  bars.forEach((bar, i) => {
    const time = meters[Math.min(i, meters.length - 1)]!;
    let pos = 0;
    for (const tok of bar) {
      const [p, lenS, ...flags] = tok.split(/\s+/) as [string, string, ...string[]];
      const len = Number(lenS);
      const ev: NoteEvent = { id: 'n' + ++nid, at: at + pos, len };
      if (p === 'r') ev.rest = true;
      else ev.pitch = P(p);
      const tf = flags.find((f) => f.startsWith('t:'));
      if (tf) {
        const [, ratio, normalType] = tf.split(':') as [string, string, string];
        const [actual, normal] = ratio.split('/').map(Number) as [number, number];
        if (!inTup) inTup = 't' + ++tup;
        ev.tuplet = { actual, normal, group: inTup, normalType };
        ev.type = normalType;
      } else {
        inTup = null;
        const t = TYPE[len];
        if (t) {
          ev.type = t[0];
          if (t[1]) ev.dots = t[1];
        }
      }
      if (flags.includes('|')) inTup = null;
      const tieStart = flags.includes('~');
      if (prevTie || tieStart) ev.tie = { start: tieStart, stop: prevTie };
      prevTie = tieStart;
      const artic: NonNullable<NoteEvent['artic']> = [];
      if (flags.includes('.')) artic.push('staccato');
      if (flags.includes('>')) artic.push('accent');
      if (flags.includes('-')) artic.push('tenuto');
      if (artic.length) ev.artic = artic;
      const gf = flags.find((f) => f.startsWith('g:'));
      if (gf)
        ev.graces = gf.slice(2).split(',').map((s, k) => ({ id: `g${nid}x${k}`, pitch: P(s), slash: k === 0, type: 'eighth' }));
      events.push(ev);
      pos += len;
    }
    const pickup = i === 0 && !!opts.pickup;
    if (!pickup && pos !== measureLength(time)) throw new Error(`bar ${i + 1}: ${pos} != ${measureLength(time)}`);
    measures.push(pickup ? { at, len: pos, time, pickup: true } : { at, len: pos, time });
    at += pos;
  });
  return {
    version: SCORE_VERSION, clef: 'treble', referenceKey: null, measures,
    keys: [{ measure: 0, fifths: 0 }], analysisKeys: [], events, chords: [], slurs: [],
  };
}

const E = (ps: string, len = 480) => ps.split(' ').map((p) => `${p} ${len}`);
export const METERS: Meter[] = ['2/2', '2/4', '3/4', '4/4', '5/4', '7/4', '6/8', '7/8', '9/8', '12/8'];
const SCALE = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'];
const eighthsBar = (m: Meter) => {
  const [a, b] = m.split('/').map(Number) as [number, number];
  return Array.from({ length: (a * 8) / b }, (_, k) => `${SCALE[k % 8]} 480`);
};
const lines = ['C4 D4 E4 F4 G4 A4 B4 C5', 'D5 C5 B4 A4 G4 F4 E4 D4', 'E4 G4 B4 D5 C5 A4 F4 D4', 'C4 E4 G4 B4 A4 F4 D4 B3'];

export const Q = {
  Q01: phrase(['4/4'], [E('D4 F4 A4 C5 B4 G4 F4 D4'), E('G3 B3 D4 F4 E4 C4 D4 B3'), ['C4 3840']]),
  Q02: phrase(['4/4'], [['C4 240', 'D4 240', 'E4 240', 'F4 240', 'G4 720', 'A4 240', 'r 480', 'B4 960', 'C5 480'], ['A4 3840']]),
  Q03: phrase(['4/4'], [
    ['E4 640 t:3/2:quarter', 'F4 640 t:3/2:quarter', 'G4 640 t:3/2:quarter |', 'A4 320 t:3/2:eighth', 'G4 320 t:3/2:eighth', 'F4 320 t:3/2:eighth |', 'E4 480', 'D4 480'],
    ['C4 3840']]),
  Q04: phrase(['4/4'], [['C4 960', 'E4 960', 'G4 1920 ~'], ['G4 960 ~', 'G4 480', 'G4 480', 'A4 480 ~', 'A4 480', 'B4 960'], ['C5 3840']]),
  Q05: phrase(['4/4'], [['C4 960 g:D4', 'E4 960 g:F4,G4,A4', 'B4 240 g:C5', 'A4 240', 'G4 480', 'F4 960'], ['E4 3840']]),
  Q06: phrase(METERS, METERS.map(eighthsBar)),
  Q06single: Object.fromEntries(METERS.map((m) => [m, phrase([m], [eighthsBar(m)])])) as Record<Meter, Score>,
  Q07: phrase(['4/4'], [['G4 480'], E('C5 B4 A4 G4').concat(['F4 960', 'E4 960']), ['C4 3840']], { pickup: true }),
  Q08: phrase(['4/4'], [['C4 960', 'D4 960', 'E4 960', 'F4 960'], ['A4 960', 'G4 2880 ~'], ['G4 1920', 'F4 960', 'E4 960'], ['D4 1920', 'C4 1920']]),
  Q08loops: { L1: { from: 7680, to: 15360 }, L2: { from: 6240, to: 11040 }, L3: { from: 3840, to: 11520 } },
  Q09: phrase(['4/4'], [['C4 960 .', 'D4 960 >', 'E4 960 -', 'F4 960'], ['G4 3840']]),
  Q10: phrase(['4/4'], Array.from({ length: 16 }, (_, i) => E(lines[i % 4]!))),
};
