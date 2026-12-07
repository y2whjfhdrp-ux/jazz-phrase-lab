// C3 画面の表示設定：折返し／一段・倍率・画面鍵盤の開閉。選んだ値は端末（localStorage）に覚えておく。
// あわせて、端末の種類（指かマウスか）とライト・ダークを画面の部品から読めるようにする。
import { useCallback, useState, useSyncExternalStore } from 'react';
import { useThemeChoice } from './settings/theme';

export type Layout = 'wrap' | 'line';
/** 倍率の段階（POC-03：指の入力は150%が基本、75%は全体を見る倍率） */
export const ZOOMS = [0.75, 1, 1.25, 1.5] as const;

export interface ViewSettings {
  layout: Layout;
  zoom: number;
  pianoOpen: boolean;
}

const KEY = 'jpl.view.v1';

/** 端末ごとの最初の値：指の画面は150%・鍵盤を開く、PCは100%・鍵盤を閉じる（設計文書§2） */
export function defaultView(coarse: boolean): ViewSettings {
  return { layout: 'wrap', zoom: coarse ? 1.5 : 1, pianoOpen: coarse };
}

/** 覚えておいた値を読む。壊れていたら最初の値 */
export function readView(coarse: boolean, storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): ViewSettings {
  const base = defaultView(coarse);
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return base;
    const v = JSON.parse(raw) as Partial<ViewSettings>;
    return {
      layout: v.layout === 'line' || v.layout === 'wrap' ? v.layout : base.layout,
      zoom: ZOOMS.includes(v.zoom as (typeof ZOOMS)[number]) ? v.zoom! : base.zoom,
      pianoOpen: typeof v.pianoOpen === 'boolean' ? v.pianoOpen : base.pianoOpen,
    };
  } catch {
    return base;
  }
}

export function useViewSettings(coarse: boolean): [ViewSettings, (patch: Partial<ViewSettings>) => void] {
  const [view, setView] = useState(() => readView(coarse));
  const update = useCallback((patch: Partial<ViewSettings>) => {
    setView((v) => {
      const next = { ...v, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // 覚えておけなくても表示は変える（プライベートブラウズなど）
      }
      return next;
    });
  }, []);
  return [view, update];
}

/** CSSのメディアクエリ（画面の条件）が当てはまるか。途中で変わったら描き直す */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (!window.matchMedia) return () => {};
      const m = window.matchMedia(query);
      m.addEventListener('change', onChange);
      return () => m.removeEventListener('change', onChange);
    },
    () => !!window.matchMedia?.(query).matches,
    () => false,
  );
}

/** 指で操作する画面か（iPad） */
export const useCoarse = () => useMedia('(pointer: coarse)');
/** ライト・ダーク。設定で選んでいればそれ、「端末に合わせる」なら端末の設定（L3） */
export const useTheme = (): 'light' | 'dark' => {
  const choice = useThemeChoice();
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  if (choice !== 'system') return choice;
  return systemDark ? 'dark' : 'light';
};
/** 楽譜の右にパネルを出せる画面か（マウスで操作する広い画面＝PC） */
export const useSidePanel = () => useMedia('(hover: hover) and (pointer: fine) and (min-width: 1100px)');
