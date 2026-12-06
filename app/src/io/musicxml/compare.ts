// MusicXMLの意味の比較（POC-04の poc-04/compare.js を移したもの。規則は変えていない）。
// 変換の部品（read.ts）とは別にMusicXMLを直接読んで「事実」の一覧にする。
// 変換に不具合があっても、ここに同じ不具合があって見逃す、ということが起きないようにするため（POC-04 仕様§1）。
// 長さは四分音符＝960に直して比べる。X1ではテストで使い、X2の往復試験（読込→書出→読込）でも使う。
const TPQ = 960;
const KEEP_ARTIC = ['accent', 'staccato', 'tenuto'];

export interface Fact { key: string; value: string | number | boolean }
export interface Extract { facts: Fact[]; unsupported: { element: string; bar: number }[] }
export interface Mismatch { key: string; a: string | null; b: string | null }

export function extract(xmlText: string): Extract {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const part = doc.querySelector('score-partwise > part');
  const facts: Fact[] = [];
  const unsupported: Extract['unsupported'] = [];
  const F = (key: string, value: Fact['value']) => facts.push({ key, value });
  const title = doc.querySelector('work > work-title')?.textContent?.trim() ?? doc.querySelector('movement-title')?.textContent?.trim() ?? '';
  F('title', title);
  let divisions = 0;
  const slurOpen: Record<string, string> = {};
  let bar = 0;
  for (const m of el(part).filter((x) => x.nodeName === 'measure')) {
    bar++;
    const B = `M${bar}`;
    F(`${B}.implicit`, m.getAttribute('implicit') === 'yes');
    let pos = 0, idx = 0, g = 0;
    for (const c of el(m)) {
      const n = c.nodeName;
      if (n === 'attributes') {
        for (const a of el(c)) {
          if (a.nodeName === 'divisions') divisions = +(a.textContent ?? 0);
          else if (a.nodeName === 'key') F(`${B}.key`, `${t(a, 'fifths')}${t(a, 'mode') ? ' ' + t(a, 'mode') : ''}`);
          else if (a.nodeName === 'time') F(`${B}.time`, `${t(a, 'beats')}/${t(a, 'beat-type')}${a.getAttribute('symbol') ? ' ' + a.getAttribute('symbol') : ''}`);
          else if (a.nodeName === 'clef') F(`${B}.clef`, `${t(a, 'sign')}${t(a, 'line') ?? ''}${t(a, 'clef-octave-change') ? '/' + t(a, 'clef-octave-change') : ''}`);
        }
      } else if (n === 'harmony') {
        const off = c.querySelector(':scope > offset');
        const at = pos + (off ? (+(off.textContent ?? 0) * TPQ) / divisions : 0);
        const root = c.querySelector(':scope > root');
        if (!root) { unsupported.push({ element: 'harmony', bar }); continue; }
        const kind = c.querySelector(':scope > kind');
        const deg = [...c.querySelectorAll(':scope > degree')].map((d) => `${t(d, 'degree-type')}${t(d, 'degree-value')}${alt(t(d, 'degree-alter'))}`).join(',');
        const bass = c.querySelector(':scope > bass');
        F(`${B}.chord@${at}`, [
          t(root, 'root-step') + alt(t(root, 'root-alter')),
          kind?.textContent?.trim(), 'text=' + (kind?.getAttribute('text') ?? ''),
          ...['use-symbols', 'parentheses-degrees', 'stack-degrees', 'bracket-degrees'].filter((a) => kind?.hasAttribute(a)).map((a) => `${a}=${kind!.getAttribute(a)}`),
          deg && 'deg=' + deg,
          bass && 'bass=' + t(bass, 'bass-step') + alt(t(bass, 'bass-alter')),
          c.getAttribute('print-object') === 'no' && 'hidden',
        ].filter(Boolean).join(' '));
        for (const x of el(c)) if (x.nodeName === 'frame' || x.nodeName === 'inversion') unsupported.push({ element: x.nodeName, bar });
      } else if (n === 'note') {
        const grace = c.querySelector(':scope > grace');
        const id = grace ? `${B}.G${idx + 1}.${++g}` : `${B}.E${++idx}`;
        if (!grace) g = 0;
        const parts: string[] = [];
        const pitch = c.querySelector(':scope > pitch');
        const rest = c.querySelector(':scope > rest');
        if (!grace) {
          const len = (+(t(c, 'duration') ?? 0) * TPQ) / divisions;
          parts.push(`at=${pos}`, `len=${len}`);
          pos += len;
        } else parts.push(grace.getAttribute('slash') === 'yes' ? 'grace/' : 'grace');
        parts.push(rest ? (rest.getAttribute('measure') === 'yes' ? 'R(measure)' : 'R') : `${t(pitch, 'step')}${alt(t(pitch, 'alter'))}${t(pitch, 'octave')}`);
        if (t(c, 'type')) parts.push(t(c, 'type')!);
        const dots = c.querySelectorAll(':scope > dot').length;
        if (dots) parts.push('dots=' + dots);
        const acc = c.querySelector(':scope > accidental');
        if (acc) parts.push('acc=' + (acc.textContent ?? '').trim() + (acc.getAttribute('parentheses') === 'yes' ? '()' : '') + (acc.getAttribute('cautionary') === 'yes' ? '!' : ''));
        const ties = [...c.querySelectorAll(':scope > tie')].map((x) => x.getAttribute('type')).sort();
        if (ties.length) parts.push('tie=' + ties.join('+'));
        const tm = c.querySelector(':scope > time-modification');
        if (tm) parts.push(`tuplet=${t(tm, 'actual-notes')}:${t(tm, 'normal-notes')}${t(tm, 'normal-type') ? ' ' + t(tm, 'normal-type') : ''}`);
        const tupl = [...c.querySelectorAll(':scope > notations > tuplet')].map((x) => x.getAttribute('type'));
        if (tupl.length) parts.push('tupletMark=' + tupl.sort().join('+'));
        const artic = [...c.querySelectorAll(':scope > notations > articulations > *')].map((x) => x.nodeName);
        const keep = artic.filter((a) => KEEP_ARTIC.includes(a)).sort();
        if (keep.length) parts.push('artic=' + keep.join('+'));
        for (const a of artic) if (!KEEP_ARTIC.includes(a)) unsupported.push({ element: a, bar });
        for (const s of c.querySelectorAll(':scope > notations > slur')) {
          const num = s.getAttribute('number') || '1';
          if (s.getAttribute('type') === 'start') slurOpen[num] = id;
          else if (s.getAttribute('type') === 'stop' && slurOpen[num]) { F(`slur ${slurOpen[num]}`, id); delete slurOpen[num]; }
        }
        for (const x of c.querySelectorAll(':scope > notations > *')) {
          if (['fermata', 'arpeggiate', 'glissando', 'slide', 'dynamics', 'non-arpeggiate', 'other-notation'].includes(x.nodeName)) unsupported.push({ element: x.nodeName, bar });
          if (x.nodeName === 'ornaments' || x.nodeName === 'technical') for (const y of el(x)) unsupported.push({ element: y.nodeName, bar });
        }
        for (const _ of c.querySelectorAll(':scope > lyric')) unsupported.push({ element: 'lyric', bar });
        F(id, parts.join(' '));
      } else if (n === 'direction') {
        for (const x of c.querySelectorAll(':scope > direction-type > *')) unsupported.push({ element: x.nodeName, bar });
        if (c.querySelector(':scope > sound')) unsupported.push({ element: 'sound', bar });
      } else if (n === 'barline') {
        const loc = c.getAttribute('location') || 'right';
        const style = t(c, 'bar-style');
        if (loc === 'right' && style) F(`${B}.barRight`, style);
        for (const x of el(c)) if (['repeat', 'ending', 'fermata', 'segno', 'coda'].includes(x.nodeName)) unsupported.push({ element: x.nodeName, bar });
      } else if (n === 'sound') unsupported.push({ element: 'sound', bar });
    }
    F(`${B}.len`, pos);
  }
  return { facts, unsupported };
}

/** 2つの事実の一覧を比べる。片方にしかない事実・値が違う事実が「不一致」 */
export function diff(a: Extract, b: Extract): { compared: number; mismatches: Mismatch[] } {
  const ma = toMap(a.facts), mb = toMap(b.facts);
  const out: Mismatch[] = [];
  for (const [k, v] of ma) if (!mb.has(k)) out.push({ key: k, a: v, b: null }); else if (mb.get(k) !== v) out.push({ key: k, a: v, b: mb.get(k)! });
  for (const [k, v] of mb) if (!ma.has(k)) out.push({ key: k, a: null, b: v });
  return { compared: ma.size, mismatches: out };
}

/** 元のファイルにある対応外の要素は、すべて変換の警告に名前が出ていなければならない（黙って落とさない） */
export function silentDrops(source: Extract, warnings: { element: string; bars: number[] }[]): Extract['unsupported'] {
  const named = new Set(warnings.flatMap((w) => w.bars.map((b) => w.element + '@' + b)));
  return source.unsupported.filter((u) => !named.has(u.element + '@' + u.bar));
}

function toMap(facts: Fact[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const f of facts) m.set(f.key, String(f.value));
  return m;
}
function el(x: Element | null): Element[] {
  return x ? [...x.childNodes].filter((n): n is Element => n.nodeType === 1) : [];
}
function t(x: Element | null, name: string): string | null {
  const c = x && x.querySelector(`:scope > ${name}`);
  return c ? (c.textContent ?? '').trim() : null;
}
function alt(a: string | null): string {
  const n = +(a ?? 0);
  return n === 0 ? '' : n > 0 ? '#'.repeat(n) : 'b'.repeat(-n);
}
