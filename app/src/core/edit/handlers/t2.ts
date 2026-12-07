// Phase 3 T2 移調の上書き（score.transpose）の処理表。種類はH0で決めた。中身はT2が書く（core/transpose の transposeScore を使う）。
import type { T2Type } from '../commands';
import { notImplemented, type HandlerTable } from '../types';

export const t2Handlers: HandlerTable<T2Type> = {
  'score.transpose': notImplemented('T2'),
};
