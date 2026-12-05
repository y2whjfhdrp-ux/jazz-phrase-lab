// 拍子を変える（measure.setTime）。POC-01のM05の規則：
// 変えた小節から次の拍子変更の前までを「区間」として、音の位置と長さを保ったまま新しい拍子で小節線を引き直す。
// またぐ音はタイで分ける（分け直しは finish → renotate）。小節の数は減らさず、足りない分は休符で埋める。
// 区間の終わりの「音もコードもない休み」は、小節を増やすときに詰めてよい。区間より後ろは丸ごとずれる。
import type { Measure } from '../../model/score';
import { MAX_NORMAL_MEASURES, measureLength } from '../../model/tick';
import type { SoundingNote } from '../renotate';
import type { Handler } from '../types';
import { TOO_MANY, draftOf, endOf, finish, moved, normalCount, noteEnd, refuse, tupletSpans } from './a1-core';
import { remapSpans } from './a3-spans';

export const setTime: Handler<'measure.setTime'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const ms = d.measures;
  const target = ms[cmd.index];
  if (!target) return refuse('out-of-range', 'その小節はありません');
  const old = target.time;
  if (old === cmd.time) return { ok: true, score, selection: { kind: 'cursor', at: target.at } };
  const bar = measureLength(cmd.time);

  // 弱起の小節は長さを変えずに拍子だけ変え、区間はその次の小節から
  let first = cmd.index;
  let newPickup: Measure | undefined;
  if (target.pickup) {
    if (target.len >= bar)
      return refuse('pickup-length', '弱起が新しい拍子の1小節以上の長さになります。先に弱起を短くしてください');
    const { beams: _b, ...rest } = target;
    newPickup = { ...rest, time: cmd.time };
    first = cmd.index + 1;
  }
  let last = first;
  while (last < ms.length && ms[last]!.time === old) last++;
  const start = first < ms.length ? ms[first]!.at : endOf(ms);
  const end = last < ms.length ? ms[last]!.at : endOf(ms);

  // 区間の中身の終わり（音・連符・コードの最後）。その後ろの休みは詰めてよい
  let contentEnd = start;
  for (const n of d.notes)
    if (n.at < end && noteEnd(n) > start && (n.pitch || n.fixed)) contentEnd = Math.max(contentEnd, Math.min(noteEnd(n), end));
  for (const c of d.chords) if (c.at >= start && c.at < end) contentEnd = Math.max(contentEnd, c.at + 1);
  const count = first < last ? Math.max(last - first, Math.ceil((contentEnd - start) / bar)) : 0;
  const newEnd = start + count * bar;
  const delta = newEnd - end;

  const region: Measure[] = Array.from({ length: count }, (_, i) => ({ at: start + i * bar, len: bar, time: cmd.time }));
  const barRight = ms[last - 1]?.barRight;
  if (count && barRight && last > first) region[count - 1]!.barRight = barRight;
  const newMeasures = [
    ...ms.slice(0, first).map((m, i) => (i === cmd.index && newPickup ? newPickup : m)),
    ...region,
    ...ms.slice(last).map((m) => ({ ...m, at: m.at + delta })),
  ];
  if (normalCount(newMeasures) > MAX_NORMAL_MEASURES) return TOO_MANY;

  const notes: SoundingNote[] = [];
  for (const n of d.notes) {
    if (noteEnd(n) <= start) notes.push(n);
    else if (n.at >= end) notes.push(moved(n, delta));
    else {
      // 区間にかかる音：区間の中は位置そのまま、区間の後ろにはみ出す分は後ろと一緒にずらす
      if (noteEnd(n) > end) {
        if (delta === 0) {
          notes.push(n);
          continue;
        }
        if (n.fixed) return TUPLET_BAR;
        const { tieOut, ...front } = n;
        notes.push({ ...front, len: Math.min(end, newEnd) - n.at });
        notes.push({ id: ctx.newId('n'), at: end + delta, len: noteEnd(n) - end, ...(n.pitch && { pitch: n.pitch }), ...(tieOut && { tieOut }) });
      } else if (n.at < newEnd) notes.push(noteEnd(n) > newEnd && !n.fixed ? { ...n, len: newEnd - n.at } : n);
    }
  }
  // 連符が新しい小節線をまたぐなら断る（連符は分け直さない）
  for (const s of tupletSpans(notes).values()) {
    const m = newMeasures.find((x) => s.start >= x.at && s.start < x.at + x.len);
    if (!m || s.end > m.at + m.len) return TUPLET_BAR;
  }
  d.notes = notes;
  d.chords = d.chords.map((c) => (c.at >= end ? { ...c, at: c.at + delta } : c));
  const toNew = (t: number) => (t >= end ? t + delta : t);
  d.keys = remapSpans(d.keys, ms, newMeasures, toNew);
  d.analysisKeys = remapSpans(d.analysisKeys, ms, newMeasures, toNew);
  d.measures = newMeasures;
  return finish(score, d, ctx, { kind: 'cursor', at: target.at });
};

const TUPLET_BAR = refuse(
  'tuplet-bar',
  '連符が新しい小節線をまたぐので、拍子を変えられません（先に連符をやめるか、連符の位置を変えてください）',
);
