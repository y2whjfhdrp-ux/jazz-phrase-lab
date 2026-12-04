// note.enter の最小版（S2）：上書きモードだけ。A1 がこのファイルを仕上げる（挿入・末尾での小節の追加など）。
// POC-03の上書きの規則：入れた区間にかかる音は削り、新しい音の後ろにはみ出した分は休符になる（MuseScoreと同じ）。
// 編集は「鳴る音の列」の上で行い、renotate で記譜どおりの正本に戻す（設計文書§4.3）。
import type { Measure } from '../../model/score';
import type { Handler } from '../types';
import { renotate, toSounding, type SoundingNote } from '../renotate';

export const enterNote: Handler<'note.enter'> = (score, cmd, ctx) => {
  if (cmd.mode === 'insert')
    return { ok: false, code: 'not-implemented', message: '挿入モードはまだ作っていません（A1で作ります）' };
  const last = score.measures[score.measures.length - 1]!;
  const total = last.at + last.len;
  if (cmd.at >= total) return { ok: false, code: 'out-of-range', message: '楽譜の終わりより後ろには入れられません' };
  const at = cmd.at;
  // S2：楽譜の終わりで切る（小節を自動で足すのはA1）
  const end = Math.min(at + cmd.len, total);

  const before = toSounding(score.events);
  if (before.some((n) => n.fixed && n.at < end && n.at + n.len > at))
    return { ok: false, code: 'tuplet', message: '連符の上への入力はまだできません（A2で作ります）' };

  const out: SoundingNote[] = [];
  let regionEnd = end;
  for (const n of before) {
    const nEnd = n.at + n.len;
    if (nEnd <= at || n.at >= end) {
      out.push(n);
      continue;
    }
    regionEnd = Math.max(regionEnd, nEnd);
    if (n.at < at) out.push({ ...n, len: at - n.at });
    if (nEnd > end) out.push({ id: ctx.newId('n'), at: end, len: nEnd - end });
  }
  const id = ctx.newId('n');
  out.push({ id, at, len: end - at, ...(cmd.pitch && { pitch: cmd.pitch }) });
  out.sort((a, b) => a.at - b.at);

  const touched = score.measures.filter((m) => m.at < regionEnd && m.at + m.len > at);
  const events = renotate(score, mergeRests(out, touched), score.measures, ctx);
  return { ok: true, score: { ...score, events }, selection: { kind: 'cursor', at: end } };
};

/**
 * 編集した小節の中で隣り合う休符を1つにまとめる（分け直しで拍ごとに書き直される）。
 * 触っていない小節はまとめない（元の書き方を残すため）。休符は小節をまたいでまとめない。
 */
function mergeRests(list: SoundingNote[], touched: readonly Measure[]): SoundingNote[] {
  const within = (n: SoundingNote) => touched.find((m) => n.at >= m.at && n.at + n.len <= m.at + m.len);
  const out: SoundingNote[] = [];
  for (const n of list) {
    const prev = out[out.length - 1];
    const m = within(n);
    if (prev && m && within(prev) === m && !prev.pitch && !n.pitch && !prev.fixed && !n.fixed && !prev.graces && !n.graces && prev.at + prev.len === n.at) {
      out[out.length - 1] = { ...prev, len: prev.len + n.len };
    } else out.push(n);
  }
  return out;
}
