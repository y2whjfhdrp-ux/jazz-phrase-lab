// L2 検索・絞り込み・並べ替えと、参考音源の開始時刻
import { describe, expect, it } from 'vitest';
import { chordKey, emptyQuery, facetValues, fold, search, type Query } from '../../../src/library/search';
import { formatStart, listenLabel, openTarget, parseStart, parseUrl } from '../../../src/library/references';
import type { LibraryItem } from '../../../src/library/phrases';
import { emptyMeta, type Meta } from '../../../src/storage/types';

let n = 0;
function item(title: string, meta: Partial<Meta> = {}, at = n): LibraryItem {
  n++;
  const t = new Date(Date.UTC(2026, 11, 1) + at * 60_000).toISOString();
  return {
    id: `p${n}`,
    schema: 2,
    title,
    meta: { ...emptyMeta(), ...meta },
    createdAt: t,
    updatedAt: t,
    deleted: false,
    sync: 'synced',
    readOnly: false,
  };
}
const q = (p: Partial<Omit<Query, 'filters'>> & { filters?: Partial<Query['filters']> } = {}): Query => {
  const e = emptyQuery();
  return { ...e, ...p, filters: { ...e.filters, ...p.filters } };
};
const titles = (xs: LibraryItem[]) => xs.map((x) => x.title);

describe('検索', () => {
  const a = item('Joy Spring の頭', { performer: 'Clifford Brown', song: 'Joy Spring', tags: ['ビバップ', 'ii-V'], progression: 'D-7 G7 C△7' });
  const b = item('Blues の締め', { performer: 'J.J. Johnson', album: 'The Eminent', scales: ['ブルース'], techniques: ['ベンド'], progression: 'F7 B♭7' });
  const c = item('ﾊﾞﾗｰﾄﾞ ２番', { performer: 'Curtis Fuller', tags: ['ばらーど'], progression: 'Dm7♭5' });
  const all = [a, b, c];

  it('空なら全部（更新日の新しい順）', () => {
    expect(titles(search(all, q()))).toEqual([c.title, b.title, a.title]);
  });
  it('名前・演奏者・出典曲・アルバム・タグ・スケール・技法で当たる（部分一致）', () => {
    expect(titles(search(all, q({ text: 'joy' })))).toEqual([a.title]);
    expect(titles(search(all, q({ text: 'clifford' })))).toEqual([a.title]);
    expect(titles(search(all, q({ text: 'eminent' })))).toEqual([b.title]);
    expect(titles(search(all, q({ text: 'ビバ' })))).toEqual([a.title]);
    expect(titles(search(all, q({ text: 'ブルース' })))).toEqual([b.title]);
    expect(titles(search(all, q({ text: 'ベンド' })))).toEqual([b.title]);
  });
  it('全角・半角、大文字・小文字は同じ。ひらがなとカタカナは区別する', () => {
    expect(titles(search(all, q({ text: 'バラード 2' })))).toEqual([c.title]);
    expect(titles(search(all, q({ text: 'ＪＯＹ' })))).toEqual([a.title]);
    expect(titles(search(all, q({ text: 'ばらーど' })))).toEqual([c.title]);
    expect(titles(search(all, q({ text: 'びばっぷ' })))).toEqual([]);
  });
  it('空白で区切ると「すべて含む」', () => {
    expect(titles(search(all, q({ text: 'brown joy' })))).toEqual([a.title]);
    expect(titles(search(all, q({ text: 'brown blues' })))).toEqual([]);
  });
  it('コードは書き方が違っても同じものに当たる：Dm7＝D-7＝Dmi7、Cmaj7＝C△7、Bb7＝B♭7、Bø7＝Bm7b5', () => {
    for (const w of ['Dm7', 'D-7', 'Dmi7', 'dm7', 'Ｄｍ７']) expect(titles(search(all, q({ text: w }))), w).toEqual([a.title]);
    expect(titles(search(all, q({ text: 'Cmaj7' })))).toEqual([a.title]);
    expect(titles(search(all, q({ text: 'Bb7' })))).toEqual([b.title]);
    expect(titles(search(all, q({ text: 'Dø7' })))).toEqual([c.title]);
    expect(titles(search(all, q({ text: 'Dm7b5' })))).toEqual([c.title]);
    // 種類が違えば当たらない
    expect(titles(search(all, q({ text: 'D7' })))).toEqual([]);
    expect(chordKey('Dm7')).toBe(chordKey('D-7'));
    expect(chordKey('C△7')).toBe(chordKey('CM7'));
    expect(chordKey('G7(♭9)')).toBe(chordKey('G7b9'));
    expect(chordKey('C/E')).not.toBe(chordKey('C'));
  });
  it('絞り込み：選んだものを「すべて含む」。大文字・小文字の違いは同じ', () => {
    expect(titles(search(all, q({ filters: { tags: ['ii-V'] } })))).toEqual([a.title]);
    expect(titles(search(all, q({ filters: { tags: ['II-V', 'ビバップ'] } })))).toEqual([a.title]);
    expect(titles(search(all, q({ filters: { tags: ['ii-V', 'ばらーど'] } })))).toEqual([]);
    expect(titles(search(all, q({ filters: { performer: ['J.J. Johnson'] } })))).toEqual([b.title]);
    expect(titles(search(all, q({ text: 'joy', filters: { performer: ['J.J. Johnson'] } })))).toEqual([]);
  });
  it('並べ替え：登録日・名前・演奏者（空は後ろ）', () => {
    const x = item('b', { performer: '' }, 100);
    const y = item('a10', { performer: 'Zoot' }, 0);
    const z = item('a9', { performer: 'Art' }, 50);
    const xs = [x, y, z];
    expect(titles(search(xs, q({ sort: 'created' })))).toEqual(['b', 'a9', 'a10']);
    expect(titles(search(xs, q({ sort: 'title' })))).toEqual(['a9', 'a10', 'b']);
    expect(titles(search(xs, q({ sort: 'performer' })))).toEqual(['a9', 'a10', 'b']);
    // 元の並びは変えない
    expect(titles(xs)).toEqual(['b', 'a10', 'a9']);
  });
  it('候補：使われている数の多い順。書き方の違いは1つにまとめる', () => {
    const xs = [item('1', { tags: ['Bebop', 'ii-V'] }), item('2', { tags: ['bebop'] }), item('3', { tags: ['ＢＥＢＯＰ', ' '] })];
    expect(facetValues(xs, 'tags')).toEqual([
      { value: 'Bebop', count: 3 },
      { value: 'ii-V', count: 1 },
    ]);
    expect(facetValues([item('4')], 'performer')).toEqual([]);
  });
  it('5,000件で0.5秒以内（NFR-P03）', () => {
    const many = Array.from({ length: 5000 }, (_, i) =>
      item(`試験フレーズ ${i}`, { performer: `P${i % 7}`, tags: [`t${i % 13}`], progression: 'D-7 G7 C△7 B♭7' }),
    );
    const t0 = performance.now();
    const r1 = search(many, q({ text: 'Dm7 p3', filters: { tags: ['t5'] } }));
    const t1 = performance.now();
    const r2 = search(many, q({ text: 'フレーズ 12', sort: 'title' }));
    const t2 = performance.now();
    expect(r1.length).toBeGreaterThan(0);
    expect(r2.length).toBeGreaterThan(0);
    expect(t1 - t0).toBeLessThan(500);
    expect(t2 - t1).toBeLessThan(500);
  });
  it('fold：全角英数を半角に、大文字を小文字に', () => {
    expect(fold('ＡＢＣ１２３')).toBe('abc123');
  });
});

describe('参考音源の開始時刻', () => {
  it('開始時刻の文字を秒にする', () => {
    expect(parseStart('')).toBeNull();
    expect(parseStart('83')).toBe(83);
    expect(parseStart('1:23')).toBe(83);
    expect(parseStart('１：２３')).toBe(83);
    expect(parseStart('1:02:03')).toBe(3723);
    expect(parseStart('1分23秒')).toBe(83);
    expect(parseStart('2分')).toBe(120);
    expect(parseStart('1:75')).toBeUndefined();
    expect(parseStart('abc')).toBeUndefined();
  });
  it('秒を「1:23」の形に', () => {
    expect(formatStart(83)).toBe('1:23');
    expect(formatStart(5)).toBe('0:05');
    expect(formatStart(3723)).toBe('1:02:03');
    expect(listenLabel(83)).toBe('▶ 1:23から聴く');
    expect(listenLabel(undefined)).toBe('▶ 聴く');
  });
  it('YouTubeは t=秒 を付けて開く（youtube.com・youtu.be・music.youtube.com）。前の t は付け替える', () => {
    expect(openTarget('https://www.youtube.com/watch?v=abc123', 83)).toEqual({ href: 'https://www.youtube.com/watch?v=abc123&t=83', seeks: true });
    expect(openTarget('https://youtu.be/abc123?si=x&t=10', 83)).toEqual({ href: 'https://youtu.be/abc123?si=x&t=83', seeks: true });
    expect(openTarget('https://music.youtube.com/watch?v=abc', 5).href).toBe('https://music.youtube.com/watch?v=abc&t=5');
    expect(openTarget('youtu.be/abc', 7).href).toBe('https://youtu.be/abc?t=7');
    expect(openTarget('https://www.youtube.com/watch?v=abc#t=30', 83).href).toBe('https://www.youtube.com/watch?v=abc&t=83');
    // 開始時刻がなければそのまま
    expect(openTarget('https://youtu.be/abc', undefined)).toEqual({ href: 'https://youtu.be/abc', seeks: false });
  });
  it('YouTube以外は URL をそのまま開く（開始の位置は画面に出すだけ）', () => {
    expect(openTarget('https://open.spotify.com/track/xyz', 83)).toEqual({ href: 'https://open.spotify.com/track/xyz', seeks: false });
  });
  it('開けないURL（javascript: など・空・ホスト名なし）は開かない', () => {
    expect(openTarget('javascript:alert(1)', 1).href).toBeUndefined();
    expect(openTarget('', 1).href).toBeUndefined();
    expect(parseUrl('hello')).toBeUndefined();
  });
});
