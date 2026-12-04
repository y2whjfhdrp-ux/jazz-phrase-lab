// テスト共通：POC-04の譜例（X01〜X05）と、小さな楽譜を作る道具
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Measure, NoteEvent, Pitch, Score } from '../../../src/core/model/score';
import { measureLength, type Meter } from '../../../src/core/model/tick';

const dir = join(__dirname, '../../fixtures/scores');
export const FIXTURE_NAMES = ['X01', 'X02', 'X03', 'X04', 'X05'] as const;
export function loadFixture(name: (typeof FIXTURE_NAMES)[number]): unknown {
  return JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
}

export const P = (s: string): Pitch => {
  const m = /^([A-G])(bb|b|##|#|)(\d)$/.exec(s)!;
  const alter = { bb: -2, b: -1, '': 0, '#': 1, '##': 2 }[m[2]!]!;
  return { step: m[1] as Pitch['step'], alter, octave: Number(m[3]) };
};

/** 拍子と小節数から小節の列を作る（pickupは弱起の長さ） */
export function measures(time: Meter, count: number, pickup = 0): Measure[] {
  const out: Measure[] = [];
  let at = 0;
  if (pickup) {
    out.push({ at, len: pickup, time, pickup: true });
    at += pickup;
  }
  for (let i = 0; i < count; i++) {
    out.push({ at, len: measureLength(time), time });
    at += measureLength(time);
  }
  return out;
}

/** 全部休みの楽譜 */
export function emptyScore(time: Meter = '4/4', count = 4, pickup = 0): Score {
  const ms = measures(time, count, pickup);
  const events: NoteEvent[] = ms.map((m, i) =>
    m.pickup
      ? { id: `n${i + 1}`, at: m.at, len: m.len, rest: true }
      : { id: `n${i + 1}`, at: m.at, len: m.len, rest: true, measureRest: true },
  );
  return {
    version: 1,
    clef: 'treble',
    referenceKey: null,
    measures: ms,
    keys: [{ measure: 0, fifths: 0 }],
    analysisKeys: [],
    events,
    chords: [],
    slurs: [],
  };
}
