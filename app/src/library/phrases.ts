// 簡易ライブラリ（D1）の操作：新規作成・複製・一覧。画面からも自動テストからも使えるよう、保存の窓口 PhraseStore だけに頼る。
// 楽譜の組み立ては編集コマンド（apply）を通すので、弱起・音部記号の決まりは編集画面と同じになる。
import { apply } from '../core/edit/apply';
import type { Command } from '../core/edit/commands';
import { newScore } from '../core/model/new-score';
import type { Score } from '../core/model/score';
import { MAX_NORMAL_MEASURES, type Meter } from '../core/model/tick';
import { SCHEMA, emptyMeta, newSyncInfo, type Phrase, type PhraseHead, type PhraseStore } from '../storage/types';

export const UNTITLED = '無題のフレーズ';

/** 新規作成で選ぶもの */
export interface NewPhraseOptions {
  title: string;
  time: Meter;
  /** 調号（♭7＝-7 〜 ♯7＝7） */
  fifths: number;
  clef: 'treble' | 'bass';
  /** 弱起の長さ（Tick）。なしは null */
  pickup: number | null;
  /** 通常小節の数（1〜16） */
  measures: number;
}

/** 最初に入っている値：4/4・ハ長調・ト音記号・弱起なし・4小節（2026-12-05 決定） */
export const DEFAULT_NEW: NewPhraseOptions = {
  title: UNTITLED,
  time: '4/4',
  fifths: 0,
  clef: 'treble',
  pickup: null,
  measures: 4,
};

export interface Deps {
  now?: () => Date;
  newId?: () => string;
}
const defaults = (d: Deps) => ({ now: d.now ?? (() => new Date()), newId: d.newId ?? (() => crypto.randomUUID()) });

/** 選んだ内容から、全部休みの楽譜を作る */
export function buildScore(o: NewPhraseOptions): Score {
  const count = Math.min(MAX_NORMAL_MEASURES, Math.max(1, Math.round(o.measures)));
  let score = newScore(o.time, count, o.fifths);
  const steps: Command[] = [];
  if (o.clef !== 'treble') steps.push({ type: 'score.setClef', clef: o.clef });
  if (o.pickup) steps.push({ type: 'score.setPickup', len: o.pickup });
  for (const c of steps) {
    const r = apply(score, c);
    if (!r.ok) throw new Error(r.message);
    score = r.score;
  }
  return score;
}

export async function createPhrase(store: PhraseStore, o: NewPhraseOptions, deps: Deps = {}): Promise<Phrase> {
  const { now, newId } = defaults(deps);
  const t = now().toISOString();
  const phrase: Phrase = {
    id: newId(),
    schema: SCHEMA,
    title: o.title.trim() || UNTITLED,
    meta: emptyMeta(),
    score: buildScore(o),
    createdAt: t,
    updatedAt: t,
    deleted: false,
    sync: newSyncInfo(),
  };
  return store.save(phrase);
}

/** 「〇〇のコピー」として新しい1件にする（楽譜・メタデータはそのまま写す。同期の記録は新しく） */
export async function duplicatePhrase(store: PhraseStore, id: string, deps: Deps = {}): Promise<Phrase> {
  const { now, newId } = defaults(deps);
  const src = await store.get(id);
  if (!src) throw new Error('元のフレーズが見つかりません');
  if (src.readOnly) throw new Error('新しい版のアプリで保存されたフレーズは複製できません（アプリを更新してください）');
  const t = now().toISOString();
  const p = src.phrase;
  const copy: Phrase = { ...p, id: newId(), title: `${p.title}のコピー`, createdAt: t, updatedAt: t, deleted: false, sync: newSyncInfo() };
  return store.save(copy);
}

/** 一覧の1行。読めないデータは problem に理由、新しい版のデータは readOnly */
export type LibraryItem = PhraseHead;

/** 新しい順の一覧（ゴミ箱の中は出さない）。要約（heads）だけを読み、楽譜は読まない（レビュー指摘4） */
export async function listPhrases(store: PhraseStore): Promise<LibraryItem[]> {
  return (await store.heads()).filter((h) => !h.deleted);
}
