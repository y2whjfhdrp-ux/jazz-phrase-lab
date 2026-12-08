// Phase 3 T2 移調の上書き（score.transpose）の処理表。種類はH0で決め、中身はT2（設計§4.3）。
// 計算は移調の芯（core/transpose の transposeScore）に任せる。正本を interval（＋octave）だけ動かし、
// 一時移調中に手直しした綴り（respell）もそのまま正本に入れる。音符のidは変わらない（芯の約束）。
// 移調できないとき（楽譜に書けない高さになる、手直しの高さが違う など）は断り、楽譜は変えない。
import type { T2Type } from '../commands';
import { TransposeError, transposeScore } from '../../transpose';
import type { Handler, HandlerTable } from '../types';
import { refuse } from './a1-core';

export const transpose: Handler<'score.transpose'> = (score, cmd) => {
  try {
    const r = transposeScore(score, { interval: cmd.interval, octave: cmd.octave, ...(cmd.respell && { respell: cmd.respell }) });
    return { ok: true, score: r.score, selection: { kind: 'cursor', at: 0 } };
  } catch (e) {
    if (e instanceof TransposeError) return refuse('transpose', e.message);
    throw e;
  }
};

export const t2Handlers: HandlerTable<T2Type> = {
  'score.transpose': transpose,
};
