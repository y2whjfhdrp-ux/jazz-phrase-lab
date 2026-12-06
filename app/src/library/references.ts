// L2 参考音源の開始時刻（Phase 2設計§5.2、2026-12-06の追加の要望）。
// 「1:23」のように入れた開始時刻を秒にし、URLを開くときにその箇所から始まるようにする。
// YouTube（youtube.com・youtu.be・music.youtube.com）は URL に t=秒 を付ける。
// 開始の位置を指定できないサイトは、URLをそのまま開き、画面に「1:23から」と出しておく。

/** 開始時刻の文字を秒にする。空なら null（指定なし）、読めなければ undefined。
 *  受け付ける形：「83」「1:23」「1:02:03」「1分23秒」（全角の数字・コロンも可） */
export function parseStart(text: string): number | null | undefined {
  const s = text.normalize('NFKC').trim().replace(/\s+/g, '');
  if (!s) return null;
  const jp = /^(?:(\d+)時間)?(?:(\d+)分)?(?:(\d+)秒)?$/.exec(s);
  if (jp && (jp[1] || jp[2] || jp[3])) return Number(jp[1] ?? 0) * 3600 + Number(jp[2] ?? 0) * 60 + Number(jp[3] ?? 0);
  if (/^\d+$/.test(s)) return Number(s);
  const m = /^(?:(\d+):)?(\d+):(\d{1,2})$/.exec(s);
  if (!m) return undefined;
  const sec = Number(m[3]);
  const min = Number(m[2]);
  if (sec >= 60 || (m[1] !== undefined && min >= 60)) return undefined;
  return Number(m[1] ?? 0) * 3600 + min * 60 + sec;
}

/** 秒を「1:23」「1:02:03」の形に */
export function formatStart(sec: number): string {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be']);

/** URLの文字を読む。「https://」を付け忘れたものは付けて読む。http・https 以外（javascript: など）は開かない */
export function parseUrl(text: string): URL | undefined {
  const s = text.trim();
  if (!s) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    if (!u.hostname.includes('.')) return undefined;
    return u;
  } catch {
    return undefined;
  }
}

export const isYouTube = (u: URL) => YOUTUBE_HOSTS.has(u.hostname.toLowerCase());

export interface OpenTarget {
  /** 開くURL。開けないURLなら undefined */
  href: string | undefined;
  /** URLで開始の位置を指定できた（YouTube） */
  seeks: boolean;
}

/** 開くURLを作る。YouTubeで開始の秒があれば t=秒 を付け替える（前から付いていた t・start・#t= は外す） */
export function openTarget(url: string, start: number | undefined): OpenTarget {
  const u = parseUrl(url);
  if (!u) return { href: undefined, seeks: false };
  if (!isYouTube(u)) return { href: u.href, seeks: false };
  if (start === undefined) return { href: u.href, seeks: false };
  u.searchParams.delete('t');
  u.searchParams.delete('start');
  if (/^#t=/.test(u.hash)) u.hash = '';
  u.searchParams.set('t', String(Math.floor(start)));
  return { href: u.href, seeks: true };
}

/** 「▶ 1:23から聴く」などのボタンの文字 */
export function listenLabel(start: number | undefined): string {
  return start === undefined ? '▶ 聴く' : `▶ ${formatStart(start)}から聴く`;
}
