declare const __BUILD_INFO__: { version: string; builtAt: string; commit: string };

/** 画面に出す版・作った日時・コミット（vite.config.ts で埋め込む） */
export const buildInfo = __BUILD_INFO__;
