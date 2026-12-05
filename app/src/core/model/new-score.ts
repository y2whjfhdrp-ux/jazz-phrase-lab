// 新しい楽譜（全部休み）を作る。音部記号・弱起は D1 の library/phrases.ts（buildScore）が編集コマンドで足す。
import { SCORE_VERSION, type Measure, type NoteEvent, type Score } from './score';
import { measureLength, type Meter } from './tick';

export function newScore(time: Meter = '4/4', count = 4, fifths = 0): Score {
  const len = measureLength(time);
  const measures: Measure[] = Array.from({ length: count }, (_, i) => ({ at: i * len, len, time }));
  const events: NoteEvent[] = measures.map((m, i) => ({ id: `n${i + 1}`, at: m.at, len, rest: true, measureRest: true }));
  return {
    version: SCORE_VERSION,
    clef: 'treble',
    referenceKey: null,
    measures,
    keys: [{ measure: 0, fifths }],
    analysisKeys: [],
    events,
    chords: [],
    slurs: [],
  };
}
