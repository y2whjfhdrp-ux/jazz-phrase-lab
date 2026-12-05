// 画面の切り替え（D1）。URLの「#」の後ろで、どの画面かを表す。
//   #/              一覧
//   #/phrase/<id>   そのフレーズの編集画面
// 「#」の後ろはサーバーに送られないので、Cloudflareの設定はいらない。再読み込みしても同じ画面に戻れ、ブラウザーの「戻る」も使える。
import { useEffect, useState } from 'react';

export type Route = { name: 'library' } | { name: 'phrase'; id: string };

export function parseRoute(hash: string): Route {
  const m = /^#\/phrase\/([^/?#]+)$/.exec(hash);
  return m ? { name: 'phrase', id: decodeURIComponent(m[1]!) } : { name: 'library' };
}

export const hrefOf = (r: Route) => (r.name === 'phrase' ? `#/phrase/${encodeURIComponent(r.id)}` : '#/');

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
