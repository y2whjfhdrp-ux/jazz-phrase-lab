// POC-04の内部データ（RawScore）を、アプリの楽譜データ（Score）にする。
// 写し方はPhase 1のテスト用の道具（test/tools/poc04-to-score.mjs）と同じ。それを本番の部品にしたもの。
// Scoreに入らないもの（ト音・ヘ音以外の音部記号、途中の音部記号の変更）は断る。
// 最後に楽譜データの検査（parseScore）を通し、通らなければ断る（壊れた楽譜は保存しない）。
import { parseScore } from '../../core/model/check';
import { SCORE_VERSION, type Score } from '../../core/model/score';
import { ImportReject as Reject } from './reject';
import type { RawEvent, RawScore } from './read';

const CLEFS: Record<string, 'treble' | 'bass'> = { 'G/2': 'treble', 'F/4': 'bass' };
const CLEF_NAMES: Record<string, string> = { G: 'ト音', F: 'ヘ音', C: 'ハ音' };

export function toScore(raw: RawScore): Score {
  let time: string | null = null;
  const keys: { measure: number; fifths: number }[] = [];
  let clef: 'treble' | 'bass' | null = null;
  const measures = raw.measures.map((m, i) => {
    if (m.time) time = `${m.time.beats}/${m.time.beatType}`;
    if (m.key) keys.push({ measure: i, fifths: m.key.fifths });
    if (m.clef) {
      const c = CLEFS[`${m.clef.sign}/${m.clef.line}`];
      if (!c || m.clef.octave) {
        const sign = m.clef.sign ?? '?';
        const oct = m.clef.octave ? `（${Number(m.clef.octave) < 0 ? '8vb' : '8va'}付き）` : '';
        const label = `${CLEF_NAMES[sign] ?? sign}記号${oct}（${sign}${m.clef.line ?? ''}）`;
        throw new Reject('J15', `${label}には対応していません（ふつうのト音記号・ヘ音記号だけに対応しています）`);
      }
      if (clef && clef !== c) throw new Reject('J15', `第${m.number}小節で音部記号が変わっています（途中の変更には対応していません）`);
      clef = c;
    }
    const out: Record<string, unknown> = { at: m.at, len: m.len, time };
    if (m.pickup) out.pickup = true;
    if (m.barRight && m.barRight !== 'regular') out.barRight = m.barRight;
    return out;
  });
  const note = (ev: RawEvent): Record<string, unknown> => {
    const o: Record<string, unknown> = { id: ev.id };
    if (ev.at !== undefined) { o.at = ev.at; o.len = ev.len; }
    if (ev.rest) o.rest = true;
    else o.pitch = ev.pitch;
    if (ev.measureRest) o.measureRest = true;
    for (const k of ['type', 'dots', 'tie', 'tuplet', 'artic', 'slash'] as const) if (ev[k] !== undefined) o[k] = ev[k];
    if (ev.acc) o.acc = ev.acc;
    if (ev.graces) o.graces = ev.graces.map(note);
    return o;
  };
  const data = {
    version: SCORE_VERSION,
    clef: clef ?? 'treble',
    referenceKey: null,
    measures,
    keys: keys.length ? keys : [{ measure: 0, fifths: 0 }],
    analysisKeys: [],
    events: raw.events.map(note),
    chords: raw.chords.map((c, i) => ({ id: 'c' + (i + 1), ...c })),
    slurs: raw.slurs,
  };
  const r = parseScore(data);
  if (!r.ok) {
    const first = r.problems[0]!;
    throw new Reject('J15', `アプリの楽譜にできない内容があります（${first.message}${r.problems.length > 1 ? ` ほか${r.problems.length - 1}件` : ''}）`);
  }
  return r.score;
}
