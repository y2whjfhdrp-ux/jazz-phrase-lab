// db.mjs の型（Playwrightの偽のクラウドから使うため）
import type pg from 'pg';
export const U: { O: string; X: string; Y: string };
export function freshDb(name: string, schema?: string): Promise<{ db: pg.Client; url: string }>;
export function rpc(db: pg.Client, who: string, fn: string, args?: Record<string, unknown>): Promise<{ ok: true; data: unknown } | { ok: false; code?: string; message?: string }>;
