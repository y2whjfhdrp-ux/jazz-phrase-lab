// MusicXMLの読み込みの入口（設計文書§6.1）。
//   importMusicXml(ファイル名, 中身) → 楽譜・名前・警告、または断る理由
// MVP後の「画像から楽譜を取り込む」（OMR）も、外の道具でMusicXMLにしてからここを通す。
import type { Score } from '../../core/model/score';
import { SCHEMA, emptyMeta, newSyncInfo, type Phrase, type PhraseOrigin, type PhraseStore } from '../../storage/types';
import { readConcert } from './concert';
import { LIMITS, type ImportWarning } from './read';
import { ImportReject } from './reject';
import { toScore } from './to-score';

export type { ImportWarning } from './read';

/** 選べるファイルの種類（<input accept>） */
export const ACCEPT = '.musicxml,.xml,.mxl,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml';

export interface ImportOk {
  ok: true;
  score: Score;
  /** フレーズの名前：曲名（work-title・movement-title）、なければファイル名 */
  title: string;
  /** 曲名（メタデータの「出典曲」に入れる）。なければ空 */
  song: string;
  /** 読み込まなかった記号の一覧（黙って落とさない） */
  warnings: ImportWarning[];
  /** 移調楽器を実音にしたときの知らせ。実音のパートなら null */
  concertMessage: string | null;
  origin: PhraseOrigin;
}
export interface ImportNg {
  ok: false;
  /** POC-04・05の拒否ID（J01〜J14）。J15＝アプリの楽譜にできない内容 */
  code: string;
  message: string;
}
export type ImportResult = ImportOk | ImportNg;

const TIME_SYMBOLS: Record<string, string> = { common: 'C', cut: '¢' };

export function importMusicXml(fileName: string, bytes: Uint8Array): ImportResult {
  const t0 = performance.now();
  try {
    const res = readConcert(fileName, bytes);
    const score = toScore(res.score);
    const ms = performance.now() - t0;
    if (ms > LIMITS.ms) throw new ImportReject('J11', `処理に${Math.round(ms)} msかかりました（上限${LIMITS.ms} ms）`);
    const warnings = [...res.warnings];
    // 拍子記号の書き方（C・¢）はアプリの楽譜では持たない（数字で表示する）。黙って落とさない
    const sym = res.score.measures.filter((m) => m.time?.symbol && TIME_SYMBOLS[m.time.symbol]);
    if (sym.length) {
      const marks = [...new Set(sym.map((m) => TIME_SYMBOLS[m.time!.symbol!]))].join('・');
      warnings.push({
        label: `拍子記号の書き方（${marks}）`,
        element: 'time@symbol',
        bars: sym.map((m) => res.score.measures.indexOf(m) + 1),
        numbers: sym.map((m) => m.number),
        count: sym.length,
        message: `拍子記号の書き方（${marks}）${sym.length}個（${sym.map((m) => `第${m.number}小節`).join('・')}）は数字の拍子で表示します`,
      });
    }
    const song = res.score.title.trim();
    const origin: PhraseOrigin = { kind: 'musicxml', fileName, partName: res.score.partName, software: res.meta.software };
    if (res.concert) {
      origin.transpose = { ...res.concert.transpose };
      origin.instrument = res.concert.label;
    }
    return { ok: true, score, title: song || baseName(fileName), song, warnings, concertMessage: res.concert?.message ?? null, origin };
  } catch (e) {
    if (e instanceof ImportReject) return { ok: false, code: e.code, message: e.message };
    // 思わぬ失敗も「断る」にする（途中までの楽譜は保存しない）
    return { ok: false, code: 'J09', message: `ファイルを読めませんでした（${e instanceof Error ? e.message : String(e)}）` };
  }
}

/** 拡張子を除いたファイル名。.mxl.mxl のような二重の拡張子も外す */
export function baseName(fileName: string): string {
  const name = fileName.split(/[\\/]/).pop() ?? fileName;
  const out = name.replace(/(\.(musicxml|xml|mxl))+$/i, '').trim();
  return out || name;
}

export interface SaveDeps {
  now?: () => Date;
  newId?: () => string;
}

/** 読み込んだ結果を新しいフレーズとして保存する */
export async function saveImported(store: PhraseStore, r: ImportOk, deps: SaveDeps = {}): Promise<Phrase> {
  const t = (deps.now ?? (() => new Date()))().toISOString();
  const phrase: Phrase = {
    id: (deps.newId ?? (() => crypto.randomUUID()))(),
    schema: SCHEMA,
    title: r.title,
    meta: { ...emptyMeta(), song: r.song },
    score: r.score,
    createdAt: t,
    updatedAt: t,
    deleted: false,
    sync: newSyncInfo(),
    origin: r.origin,
  };
  return store.save(phrase);
}
