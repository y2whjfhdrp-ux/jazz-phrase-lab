// 音の間隔の測定（audio/check.ts）で鳴らすフレーズ：4/4の8小節。八分音符・四分音符・付点・休符・タイを混ぜる。
// 測定用の短い音が重ならないよう、いちばん短い音は八分音符にしてある。
import type { Measure, NoteEvent, Score } from '../core/model/score';
import { SCORE_VERSION } from '../core/model/score';

const BAR = 3840;
const STEP = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

export function phraseForCheck(): Score {
  // 1小節の形（Tickの長さ）。r は休符
  const shapes: (number | `r${number}`)[][] = [
    [480, 480, 480, 480, 480, 480, 480, 480],
    [960, 480, 480, 'r480', 480, 960],
    [1440, 480, 960, 960],
    [480, 480, 480, 480, 1920],
  ];
  const measures: Measure[] = [];
  const events: NoteEvent[] = [];
  let n = 0;
  for (let b = 0; b < 8; b++) {
    measures.push({ at: b * BAR, len: BAR, time: '4/4' });
    let at = b * BAR;
    for (const s of shapes[b % 4]!) {
      const rest = typeof s === 'string';
      const len = rest ? Number(s.slice(1)) : s;
      const k = n++;
      const ev: NoteEvent = { id: `c${k}`, at, len };
      if (rest) ev.rest = true;
      else ev.pitch = { step: STEP[k % 7]!, alter: 0, octave: 4 + Math.floor((k % 14) / 7) };
      events.push(ev);
      at += len;
    }
  }
  return {
    version: SCORE_VERSION, clef: 'treble', referenceKey: null, measures,
    keys: [{ measure: 0, fifths: 0 }], analysisKeys: [], events, chords: [], slurs: [],
  };
}
