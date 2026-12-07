// テーマ（ライト・ダーク・端末に合わせる）の選択（L3）。端末ごとに localStorage に覚え、同期はしない。
// 選んだ値は <html data-theme="light|dark"> に書き、styles.css の色の変数がそれに従う。
// 「端末に合わせる」のときは data-theme を外し、今までどおり端末の設定（prefers-color-scheme）に従う。
import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
export const THEME_KEY = 'jpl.theme.v1';

const listeners = new Set<() => void>();

export function readThemeChoice(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): ThemeChoice {
  try {
    const v = storage?.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

/** 選んだテーマを画面に反映する（起動したときにも呼ぶ） */
export function applyThemeChoice(choice: ThemeChoice = readThemeChoice()) {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
}

export function setThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // 覚えておけなくても、今の画面は変える（プライベートブラウズなど）
  }
  applyThemeChoice(choice);
  listeners.forEach((f) => f());
}

/** 選んでいるテーマ（設定画面・楽譜の色を決める useTheme が使う） */
export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      // 別のタブで変えたときも合わせる
      const onStorage = (e: StorageEvent) => {
        if (e.key !== THEME_KEY) return;
        applyThemeChoice();
        onChange();
      };
      window.addEventListener('storage', onStorage);
      return () => {
        listeners.delete(onChange);
        window.removeEventListener('storage', onStorage);
      };
    },
    () => readThemeChoice(),
    () => 'system',
  );
}
