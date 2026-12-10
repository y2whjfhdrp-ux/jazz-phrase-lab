// 印刷用ページ（#/print、Phase 5 D1）で並べるフレーズを読む。画面を持たない部品。
// - ids の順に読む。見つからない・ゴミ箱の中・壊れているものは飛ばして、理由を problems に入れる
// - 練習タブで一時移調した楽譜で出すとき（view=practice）は、練習タブの状態（practice/session.ts の view）を使う。
//   ページを読み直したなどで移調の状態が残っていなければ、元の楽譜で出して、そのことを problems に書く
import type { Score } from '../core/model/score';
import { referenceKeyOf } from '../core/transpose';
import { keyLabel } from '../practice/transpose-view';
import type { PhraseStore } from '../storage/types';

export interface PrintItem {
  id: string;
  title: string;
  performer: string;
  /** 出典曲 */
  song: string;
  /** 基準キー（B♭・Cm など）。移調したときは移調した後のキー */
  key: string;
  /** 練習タブで一時移調した楽譜か */
  transposed: boolean;
  score: Score;
}

export interface PrintLoad {
  items: PrintItem[];
  /** 出せなかったもの・元の楽譜にしたものの説明 */
  problems: string[];
}

export interface PrintSource {
  /** 練習タブの一時移調の楽譜を使う（URLの view=practice） */
  practice?: { phraseId: string | null; view: Score | null };
}

export async function loadPrintItems(store: PhraseStore, ids: readonly string[], src: PrintSource = {}): Promise<PrintLoad> {
  const items: PrintItem[] = [];
  const problems: string[] = [];
  for (const id of ids) {
    let loaded;
    try {
      loaded = await store.get(id);
    } catch (e) {
      problems.push(`開けないフレーズがあります：${(e as Error).message}`);
      continue;
    }
    if (!loaded) {
      problems.push(`見つからないフレーズがあります（${id}）`);
      continue;
    }
    const p = loaded.phrase;
    if (p.deleted) {
      problems.push(`「${p.title}」はゴミ箱の中なので入れていません`);
      continue;
    }
    let score = p.score;
    let transposed = false;
    if (src.practice) {
      if (src.practice.phraseId === id && src.practice.view) {
        score = src.practice.view;
        transposed = true;
      } else {
        problems.push(`「${p.title}」の移調の状態が残っていないので、元の楽譜で出しています（練習タブから開き直すと移調した楽譜になります）`);
      }
    }
    items.push({
      id,
      title: p.title,
      performer: p.meta.performer,
      song: p.meta.song,
      key: keyLabel(referenceKeyOf(score).key),
      transposed,
      score,
    });
  }
  return { items, problems };
}

/** 保存するPDFの名前の元（ブラウザーは文書の題名をファイル名にする） */
export function printDocTitle(items: readonly PrintItem[]): string {
  if (items.length === 1) return `${items[0]!.title}${items[0]!.transposed ? `（${items[0]!.key}）` : ''}`;
  return `Jazz Phrase Lab ${items.length}件`;
}
