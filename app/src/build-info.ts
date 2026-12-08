import type { DbTarget } from './auth/db-target';

declare const __BUILD_INFO__: { version: string; builtAt: string; commit: string; db: DbTarget };

/** 画面に出す版・作った日時・コミット・つながるSupabase（vite.config.ts で埋め込む） */
export const buildInfo = __BUILD_INFO__;

/** 版の表示の後ろに付ける印。試し用のSupabaseにつながる版だけ「・試し用DB」（設計§6.2） */
export const dbLabel = (db: DbTarget = buildInfo.db) => (db === 'test' ? '・試し用DB' : '');
