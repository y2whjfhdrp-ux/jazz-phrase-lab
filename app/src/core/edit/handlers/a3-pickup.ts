// 弱起を付ける・長さを変える・やめる（score.setPickup）。
// 弱起の音は小節の後ろ側（次の小節の直前）に寄せて持つ。長さを変えると前側に休みが増える・減る。
// 前側を削ると音やコードが消えるときは断る（音は消さない）。弱起は通常小節の数に入らない。
import type { Measure } from '../../model/score';
import { measureLength } from '../../model/tick';
import type { SoundingNote } from '../renotate';
import type { Handler } from '../types';
import { GRID, draftOf, finish, moved, noteEnd, refuse } from './a1-core';

export const setPickup: Handler<'score.setPickup'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const first = d.measures[0]!;
  const had = first.pickup ? first.len : 0;
  const len = cmd.len ?? 0;
  if (len === had) return { ok: true, score, selection: { kind: 'cursor', at: 0 } };
  if (len) {
    const base = had ? first : d.measures[0]!;
    if (len >= measureLength(base.time)) return refuse('pickup-length', '弱起は1小節より短くします');
    if (len % GRID) return refuse('pickup-grid', '弱起の長さは64分音符の倍数にします');
  }
  const delta = len - had;

  // 前側を削る分 [0, -delta) に、音・連符・コードがあれば断る
  if (delta < 0) {
    const cut = -delta;
    const busy =
      d.notes.some((n) => n.at < cut && (n.pitch || n.fixed || n.graces)) || d.chords.some((c) => c.at < cut);
    if (busy)
      return refuse(
        'pickup-not-empty',
        len ? '弱起の前の方に音かコードがあるので短くできません。先に消してください' : '弱起の小節に音かコードがあるのでやめられません。先に消してください',
      );
  }

  const notes: SoundingNote[] = [];
  for (const n of d.notes) {
    if (delta < 0 && noteEnd(n) <= -delta) continue;
    const clipped = delta < 0 && n.at < -delta ? { ...n, at: -delta, len: noteEnd(n) + delta } : n;
    notes.push(clipped === n ? moved(n, delta) : { ...clipped, at: 0 });
  }
  d.notes = notes;
  d.chords = d.chords.map((c) => ({ ...c, at: c.at + delta }));

  let ms: Measure[];
  if (!had) {
    ms = [{ at: 0, len, time: first.time, pickup: true }, ...d.measures.map((m) => ({ ...m, at: m.at + len }))];
    const shift = <T extends { measure: number }>(list: T[]) =>
      list.map((k) => (k.measure === 0 ? k : { ...k, measure: k.measure + 1 }));
    d.keys = shift(d.keys);
    d.analysisKeys = shift(d.analysisKeys);
  } else if (!len) {
    ms = d.measures.slice(1).map((m) => ({ ...m, at: m.at - had }));
    const shift = <T extends { measure: number }>(list: T[]) => {
      const out: T[] = [];
      for (const k of list) {
        const m = Math.max(0, k.measure - 1);
        if (out.length && out[out.length - 1]!.measure === m) out[out.length - 1] = { ...k, measure: m };
        else out.push({ ...k, measure: m });
      }
      return out;
    };
    d.keys = shift(d.keys);
    d.analysisKeys = shift(d.analysisKeys);
  } else {
    const { beams: _b, ...p } = first;
    ms = [{ ...p, len }, ...d.measures.slice(1).map((m) => ({ ...m, at: m.at + delta }))];
  }
  d.measures = ms;
  return finish(score, d, ctx, { kind: 'cursor', at: 0 });
};
