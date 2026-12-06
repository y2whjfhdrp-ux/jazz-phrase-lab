// 新しい版のアプリが公開されたことに気づく（Phase 2 G1、設計§3.3の④）。
// - 公開中の版は build-info.json（vite.config.ts が書き出す）。タブに戻ったときと、
//   自分より新しい版のデータを取り込んだとき（同期の部品の onNewer）に読みにいく。
// - 自分（buildInfo）と違えば「新しい版があります」。読めないとき（開発中・オフライン）は何もしない。
import { buildInfo } from '../build-info';

type Info = { version: string; builtAt: string; commit: string };

let newer = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

export const updateAvailable = () => newer;

export function onUpdate(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** 公開中の版と自分を比べる（同時に呼ばれたら1回にまとめる） */
let checking: Promise<boolean> | null = null;
export function checkForUpdate(fetcher: typeof fetch = fetch): Promise<boolean> {
  if (newer) return Promise.resolve(true);
  checking ??= (async () => {
    try {
      const r = await fetcher(new URL('build-info.json', location.href).toString(), { cache: 'no-store' });
      if (!r.ok) return false;
      const live = (await r.json()) as Partial<Info>;
      if (!live || typeof live.builtAt !== 'string') return false;
      if (live.builtAt !== buildInfo.builtAt || live.commit !== buildInfo.commit) {
        newer = true;
        emit();
      }
      return newer;
    } catch {
      return false;
    } finally {
      checking = null;
    }
  })();
  return checking;
}

/** 試験用：状態を最初に戻す */
export function resetUpdateForTest() {
  newer = false;
  checking = null;
}
