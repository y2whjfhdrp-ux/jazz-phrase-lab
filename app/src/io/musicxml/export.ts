// MusicXMLの書き出しの入口（設計文書§6.2、X2）。
//   exportMusicXml(フレーズ, 形式) → ファイル名・中身・種類
// 画面（screens/phrase/ExportButton.tsx）はこれだけを使う。
import type { Phrase } from '../../storage/types';
import { toMxl, writeMusicXml } from './write';

export type ExportFormat = 'mxl' | 'musicxml';

export interface ExportedFile {
  fileName: string;
  bytes: Uint8Array;
  /** ファイルの種類（MIME） */
  mime: string;
}

export const SOFTWARE = 'Jazz Phrase Lab';
export const MIME: Record<ExportFormat, string> = {
  mxl: 'application/vnd.recordare.musicxml',
  musicxml: 'application/vnd.recordare.musicxml+xml',
};

export interface ExportDeps {
  now?: () => Date;
}

/** 書き出すフレーズ（画面に出ている今の中身。保存前の直しも含む） */
export type ExportSource = Pick<Phrase, 'title' | 'score' | 'origin'>;

export function exportMusicXml(phrase: ExportSource, format: ExportFormat, deps: ExportDeps = {}): ExportedFile {
  const now = (deps.now ?? (() => new Date()))();
  const base = exportBaseName(phrase.title, now);
  const xml = writeMusicXml(phrase.score, {
    title: phrase.title.trim(),
    partName: exportPartName(phrase),
    software: SOFTWARE,
    date: ymd(now, '-'),
  });
  const bytes = format === 'mxl' ? toMxl(xml, `${base}.musicxml`) : new TextEncoder().encode(xml);
  return { fileName: `${base}.${format}`, bytes, mime: MIME[format] };
}

/**
 * ファイル名（拡張子なし）。日本語などの名前はブラウザーに無視されることがある（POC-14）ので英数字にする。
 * フレーズ名が英数字と記号だけなら、記号と空白を「-」にした名前。日本語などを含むときや空になるときは phrase-YYYYMMDD-HHMM。
 */
export function exportBaseName(title: string, now: Date): string {
  const t = title.trim();
  // eslint-disable-next-line no-control-regex
  if (t && /^[\x20-\x7e]+$/.test(t)) {
    const s = t.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
    if (s) return s;
  }
  return `phrase-${ymd(now, '')}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/**
 * パート名：取り込んだフレーズなら元のパート名、アプリで作ったフレーズなら空。
 * 移調楽器を実音にして取り込んだものは後ろに「(in C)」を付ける（POC-05の持ち越し）。
 */
export function exportPartName(phrase: Pick<Phrase, 'origin'>): string {
  const o = phrase.origin;
  if (!o) return '';
  const name = o.partName.trim();
  if (!o.transpose) return name;
  return `${name || o.instrument || ''} (in C)`.trim();
}

function ymd(d: Date, sep: string): string {
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join(sep);
}
function pad(n: number): string {
  return String(n).padStart(2, '0');
}
