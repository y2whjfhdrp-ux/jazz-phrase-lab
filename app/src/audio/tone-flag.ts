// E5：音色の直し（余韻・強弱の揺れ、Phase 3設計§3.4）を聴き比べるための切り替え。
// URLの最後に ?tone=all・?tone=release・?tone=dynamics・?tone=off を付けて開いたときだけ変わる（設定画面には出さない）。
//   例：https://jpl-app.y2whjfhdrp.workers.dev/?tone=all
// 付けていなければ DEFAULT_TONE（聴き比べの結果で決める）。
import type { ToneOptions } from './types';

/** ふだんの音色（?tone を付けないとき） */
export const DEFAULT_TONE: ToneOptions = { release: false, dynamics: false };

const CHOICES: Record<string, ToneOptions> = {
  all: { release: true, dynamics: true },
  release: { release: true, dynamics: false },
  dynamics: { release: false, dynamics: true },
  off: { release: false, dynamics: false },
};

/** URLの ? 以降（#の後ろに書かれていても受け付ける）から音色を読む。知らない値は既定のまま */
export function toneFromUrl(searchAndHash: string): ToneOptions {
  const m = /[?&]tone=([a-z]+)/.exec(searchAndHash);
  return { ...((m && CHOICES[m[1]!]) || DEFAULT_TONE) };
}
