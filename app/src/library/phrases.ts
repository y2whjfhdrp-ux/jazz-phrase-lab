// 簡易ライブラリ（D1）の操作：新規作成・複製・一覧。画面からも自動テストからも使えるよう、保存の窓口 PhraseStore だけに頼る。
// 楽譜の組み立ては編集コマンド（apply）を通すので、弱起・音部記号の決まりは編集画面と同じになる。
import { apply } from '../core/edit/apply';
import type { Command } from '../core/edit/commands';
import { newScore } from '../core/model/new-score';
import type { Score } from '../core/model/score';
import { MAX_NORMAL_MEASURES, type Meter } from '../core/model/tick';
import type { Phrase, PhraseStore, PhraseSummary } from '../storage/types';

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
  const phrase: Phrase = { id: newId(), title: o.title.trim() || UNTITLED, score: buildScore(o), createdAt: t, updatedAt: t };
  await store.save(phrase);
  return phrase;
}

/** 「〇〇のコピー」として新しい1件にする（楽譜はそのまま写す） */
export async function duplicatePhrase(store: PhraseStore, id: string, deps: Deps = {}): Promise<Phrase> {
  const { now, newId } = defaults(deps);
  const src = await store.get(id);
  if (!src) throw new Error('元のフレーズが見つかりません');
  const t = now().toISOString();
  const copy: Phrase = { ...src, id: newId(), title: `${src.title}のコピー`, createdAt: t, updatedAt: t };
  await store.save(copy);
  return copy;
}

/** 一覧の1行。読めないデータは problem に理由を入れる（削除だけできるようにする） */
export interface LibraryItem extends PhraseSummary {
  problem?: string;
}

/** 新しい順の一覧。1件ずつ中身を確かめる（Phase 1は件数が少ないので全部読んでよい） */
export async function listPhrases(store: PhraseStore): Promise<LibraryItem[]> {
  const items = await store.list();
  return Promise.all(
    items.map(async (it) => {
      try {
        await store.get(it.id);
        return it;
      } catch (e) {
        return { ...it, problem: (e as Error).message };
      }
    }),
  );
}
