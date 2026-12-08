// 編集の入口：apply(楽譜, コマンド) → 新しい楽譜と次の選択位置。
// 処理表（handlers/a1〜a5・t2）を1つにまとめるだけのファイル。A1〜A5・T2の作業ではこのファイルを触らない。
import { checkScore } from '../model/check';
import type { Score } from '../model/score';
import { Command, type CommandType } from './commands';
import { a1Handlers } from './handlers/a1';
import { a2Handlers } from './handlers/a2';
import { a3Handlers } from './handlers/a3';
import { a4Handlers } from './handlers/a4';
import { a5Handlers } from './handlers/a5';
import { t2Handlers } from './handlers/t2';
import type { ApplyResult, EditContext, Handler, HandlerTable } from './types';

/** 全コマンドの処理表。種類が1つでも抜けていると、ここで型の検査が失敗する */
export const handlers: HandlerTable<CommandType> = {
  ...a1Handlers,
  ...a2Handlers,
  ...a3Handlers,
  ...a4Handlers,
  ...a5Handlers,
  ...t2Handlers,
};

/** 楽譜の中の一番大きい番号の続きからIDを作る（n12 の次は n13） */
export function makeContext(score: Score): EditContext {
  const next: Record<string, number> = {};
  const see = (id: string) => {
    const m = /^([a-z]+)(\d+)$/.exec(id);
    if (m) next[m[1]!] = Math.max(next[m[1]!] ?? 0, Number(m[2]));
  };
  for (const e of score.events) {
    see(e.id);
    e.graces?.forEach((g) => see(g.id));
    if (e.tuplet) see(e.tuplet.group);
  }
  score.chords.forEach((c) => see(c.id));
  return {
    newId(prefix) {
      next[prefix] = (next[prefix] ?? 0) + 1;
      return prefix + next[prefix];
    },
  };
}

/**
 * コマンドを1つ実行する。
 * - コマンドの形が違えば断る（入力部品の書き間違いを早く見つけるため）
 * - 結果の楽譜が約束（check.ts）を破っていたら断る。正本を壊さないための安全装置
 */
export function apply(score: Score, command: Command, ctx: EditContext = makeContext(score)): ApplyResult {
  const parsed = Command.safeParse(command);
  if (!parsed.success) return { ok: false, code: 'bad-command', message: `コマンドの形が違います：${parsed.error.message}` };
  const cmd = parsed.data;
  const handler = handlers[cmd.type] as Handler<typeof cmd.type>;
  const result = handler(score, cmd as never, ctx);
  if (!result.ok) return result;
  const problems = checkScore(result.score);
  if (problems.length)
    return {
      ok: false,
      code: 'broken-score',
      message: `「${cmd.type}」の結果が楽譜の約束を破っています：${problems.map((p) => p.message).join('／')}`,
    };
  return result;
}
