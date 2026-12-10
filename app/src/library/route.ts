// 画面の切り替え（D1、Phase 2設計§2）。URLの「#」の後ろで、どの画面かを表す。
//   #/                       一覧（ライブラリ）
//   #/phrase/<id>            そのフレーズの編集画面
//   #/phrase/<id>/practice   そのフレーズの練習タブ（Phase 3 H0）
//   #/phrase/<id>/conflict   競合の見比べ（G2）
//   #/login                  ログイン（F1・L3）
//   #/trash                  ゴミ箱（L3）
//   #/settings               設定（L3）
//   #/selftest               自己テスト（F1。開発用で、一覧からは見えない）
//   #/print?ids=a,b          印刷用ページ（Phase 5 Q0。中身はD1）。ids はフレーズのidをカンマで並べる（コレクションは呼ぶ側がidに直す）。
//                            ids 以外の項目（移調した楽譜で出す、など）は opts にそのまま入れる。D1はこのファイルを触らずに opts を読む
// 「#」の後ろはサーバーに送られないので、Cloudflareの設定はいらない。再読み込みしても同じ画面に戻れ、ブラウザーの「戻る」も使える。
// 画面はF0で全部ここに登録した（Phase 3の練習タブはH0で足した）。各作業は自分の画面のファイルだけを書く（このファイルは触らない）。
import { useEffect, useState } from 'react';

export type Route =
  | { name: 'library' }
  | { name: 'phrase'; id: string }
  | { name: 'practice'; id: string }
  | { name: 'conflict'; id: string }
  | { name: 'login' }
  | { name: 'trash' }
  | { name: 'settings' }
  | { name: 'selftest' }
  | { name: 'print'; ids: string[]; opts: Record<string, string> };

const SIMPLE = ['login', 'trash', 'settings', 'selftest'] as const;

export function parseRoute(hash: string): Route {
  const m = /^#\/phrase\/([^/?#]+)(\/conflict|\/practice)?$/.exec(hash);
  if (m) {
    const id = decodeURIComponent(m[1]!);
    if (m[2] === '/conflict') return { name: 'conflict', id };
    if (m[2] === '/practice') return { name: 'practice', id };
    return { name: 'phrase', id };
  }
  const pm = /^#\/print(?:\?(.*))?$/.exec(hash);
  if (pm) {
    const q = new URLSearchParams(pm[1] ?? '');
    const ids = (q.get('ids') ?? '').split(',').filter(Boolean).map(decodeURIComponent);
    q.delete('ids');
    return { name: 'print', ids, opts: Object.fromEntries(q) };
  }
  const name = SIMPLE.find((n) => hash === `#/${n}`);
  return name ? { name } : { name: 'library' };
}

export function hrefOf(r: Route): string {
  switch (r.name) {
    case 'phrase':
      return `#/phrase/${encodeURIComponent(r.id)}`;
    case 'practice':
      return `#/phrase/${encodeURIComponent(r.id)}/practice`;
    case 'conflict':
      return `#/phrase/${encodeURIComponent(r.id)}/conflict`;
    case 'library':
      return '#/';
    case 'print': {
      // idの中のカンマ・記号は二重に包む（ids の区切りと取り違えない）
      const q = new URLSearchParams(r.opts);
      const ids = r.ids.map(encodeURIComponent).join(',');
      return `#/print?ids=${encodeURIComponent(ids)}${q.size ? `&${q}` : ''}`;
    }
    default:
      return `#/${r.name}`;
  }
}

export function go(r: Route) {
  window.location.hash = hrefOf(r);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
