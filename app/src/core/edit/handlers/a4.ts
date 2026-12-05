// A4 コード の処理表。
// コードは音符とは別の列（score.chords）で、拍の頭にも途中にも置ける（FR-ED-11）。
// 挿入モードで音を入れてもコードの位置は動かさない（設計文書§8の5）。動くのは小節の追加・削除のときだけ（A1）。
import type { HandlerTable } from '../types';
import type { A4Type } from '../commands';
import { refuse } from './a1-core';

export const a4Handlers: HandlerTable<A4Type> = {
  'chord.set'(score, cmd, ctx) {
    const end = score.measures.reduce((t, m) => Math.max(t, m.at + m.len), 0);
    if (cmd.at >= end) return refuse('position', 'コードは楽譜の終わりより前に置いてください');
    // 同じ位置にあれば置き換える（idはそのまま）
    const old = score.chords.find((c) => c.at === cmd.at);
    const id = old?.id ?? ctx.newId('c');
    const chords = [...score.chords.filter((c) => c !== old), { id, at: cmd.at, ...cmd.chord }].sort((a, b) => a.at - b.at);
    return { ok: true, score: { ...score, chords }, selection: { kind: 'items', ids: [id] } };
  },
  'chord.delete'(score, cmd) {
    const c = score.chords.find((x) => x.id === cmd.id);
    if (!c) return refuse('not-found', 'そのコードは見つかりません');
    return {
      ok: true,
      score: { ...score, chords: score.chords.filter((x) => x !== c) },
      selection: { kind: 'cursor', at: c.at },
    };
  },
};
