// アプリの楽譜データ（Score）を MusicXML の文字列にする（設計文書§6.2、X2）。
// POC-04の poc-04/musicxml.js の書き出し部分（writeXml・writeHarmony・writeNote・toMxl）をTypeScriptに移したもの。
// 書き方の規則は変えていない。違いは「POC-04の内部データ」ではなく「アプリの楽譜データ」から書くことだけ：
//   - 拍子は小節ごとの "4/4" から、拍子が変わる小節にだけ書く
//   - 調号は区間（keys）の始まりの小節に書く
//   - 音部記号は楽譜全体で1つ（ト音記号＝G2、ヘ音記号＝F4）を最初の小節に書く
//   - 弱起の小節は implicit="yes"・小節番号0（MuseScoreと同じ）
//   - 書き方（type）のない音符・休符は、長さから決める（連符は本来の長さに直してから。画面の描き方と同じ）
// 書かないもの（アプリだけの情報）：基準キー・分析用調性・連桁のまとめ方。
import { zipSync } from 'fflate';
import type { ChordEvent, GraceNote, NoteEvent, Score } from '../../core/model/score';
import { writeAs } from '../../core/model/tick';
import { TPQ } from './read';

export interface WriteOptions {
  /** 曲名（work-title）。空なら書かない */
  title: string;
  /** パート名（part-name）。空でよい */
  partName: string;
  /** 書き出したソフトの名前（identification/encoding/software） */
  software: string;
  /** 書き出した日（YYYY-MM-DD）。なければ書かない */
  date?: string;
}

/** 音符の種類と長さ（POC-04と同じ表。type が書かれていないときの最後の手段） */
const TYPES: [string, number][] = [['maxima', 30720], ['long', 15360], ['breve', 7680], ['whole', 3840], ['half', 1920], ['quarter', 960], ['eighth', 480], ['16th', 240], ['32nd', 120], ['64th', 60], ['128th', 30]];
const CLEFS = { treble: { sign: 'G', line: 2 }, bass: { sign: 'F', line: 4 } } as const;

type Attrs = Record<string, string | number | null | undefined>;
type Writable = NoteEvent | (GraceNote & { at?: undefined; len?: undefined; rest?: undefined; measureRest?: undefined; tie?: undefined; tuplet?: undefined; artic?: undefined; dots?: undefined });

export function writeMusicXml(score: Score, opt: WriteOptions): string {
  const doc = document.implementation.createDocument(null, 'score-partwise', null);
  const top = doc.documentElement;
  top.setAttribute('version', '4.0');
  const E = (parent: Element, name: string, text?: string | number | null, attrs?: Attrs): Element => {
    const e = doc.createElement(name);
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, String(v));
    if (text !== undefined && text !== null) e.textContent = String(text);
    parent.appendChild(e);
    return e;
  };
  if (opt.title) E(E(top, 'work'), 'work-title', opt.title);
  const ident = E(top, 'identification');
  const enc = E(ident, 'encoding');
  E(enc, 'software', opt.software);
  if (opt.date) E(enc, 'encoding-date', opt.date);
  const pl = E(top, 'part-list');
  const sp = E(pl, 'score-part', null, { id: 'P1' });
  E(sp, 'part-name', opt.partName);
  const part = E(top, 'part', null, { id: 'P1' });

  const slurStart = new Map<string, number[]>(), slurStop = new Map<string, number[]>();
  score.slurs.forEach((s, i) => { push(slurStart, s.from, i); push(slurStop, s.to, i); });
  // スラーの番号：空いている一番小さい番号を使う（MuseScoreと同じ）
  const slurNum = new Map<number, number>();
  {
    const open = new Set<number>();
    const order: string[] = [];
    for (const ev of score.events) { for (const g of ev.graces ?? []) order.push(g.id); order.push(ev.id); }
    for (const id of order) {
      for (const i of slurStop.get(id) ?? []) if (slurNum.has(i)) open.delete(slurNum.get(i)!);
      for (const i of slurStart.get(id) ?? []) { let n = 1; while (open.has(n)) n++; open.add(n); slurNum.set(i, n); }
    }
  }
  const groupMembers = new Map<string, string[]>();
  for (const ev of score.events) if (ev.tuplet) push(groupMembers, ev.tuplet.group, ev.id);
  const keyAt = new Map(score.keys.map((k) => [k.measure, k.fifths]));
  const chordsSorted = [...score.chords].sort((a, b) => a.at - b.at);

  const writeHarmony = (me: Element, ch: ChordEvent, offset: number) => {
    const h = E(me, 'harmony', null, { 'print-object': ch.hidden ? 'no' : null });
    const r = E(h, 'root');
    E(r, 'root-step', ch.root.step);
    if (ch.root.alter) E(r, 'root-alter', ch.root.alter);
    E(h, 'kind', ch.kind, ch.kindAttrs);
    if (ch.bass) {
      const b = E(h, 'bass');
      if (ch.bass.separator !== undefined) E(b, 'bass-separator', ch.bass.separator);
      E(b, 'bass-step', ch.bass.step);
      if (ch.bass.alter) E(b, 'bass-alter', ch.bass.alter);
    }
    for (const d of ch.degrees ?? []) {
      const de = E(h, 'degree', null, { 'print-object': d.hidden ? 'no' : null });
      E(de, 'degree-value', d.value, { text: d.valueText });
      E(de, 'degree-alter', d.alter);
      E(de, 'degree-type', d.type ?? null, { text: d.typeText });
    }
    if (offset) E(h, 'offset', offset);
  };

  const writeNote = (me: Element, ev: Writable, grace: boolean) => {
    const n = E(me, 'note');
    if (grace) E(n, 'grace', null, { slash: (ev as GraceNote).slash ? 'yes' : null });
    if (ev.rest) E(n, 'rest', null, { measure: ev.measureRest ? 'yes' : null });
    else {
      const p = E(n, 'pitch');
      E(p, 'step', ev.pitch!.step);
      if (ev.pitch!.alter) E(p, 'alter', ev.pitch!.alter);
      E(p, 'octave', ev.pitch!.octave);
    }
    if (!grace) E(n, 'duration', ev.len!);
    if (ev.tie?.stop) E(n, 'tie', null, { type: 'stop' });
    if (ev.tie?.start) E(n, 'tie', null, { type: 'start' });
    E(n, 'voice', 1);
    const w = written(ev, grace);
    if (w) E(n, 'type', w.type);
    for (let i = 0; i < (w?.dots ?? 0); i++) E(n, 'dot');
    if (ev.acc) E(n, 'accidental', ev.acc.value, { parentheses: ev.acc.parentheses ? 'yes' : null, bracket: ev.acc.bracket ? 'yes' : null, cautionary: ev.acc.cautionary ? 'yes' : null, editorial: ev.acc.editorial ? 'yes' : null });
    if (ev.tuplet) {
      const tm = E(n, 'time-modification');
      E(tm, 'actual-notes', ev.tuplet.actual);
      E(tm, 'normal-notes', ev.tuplet.normal);
      if (ev.tuplet.normalType) E(tm, 'normal-type', ev.tuplet.normalType);
    }
    let nots: Element | null = null;
    const N = () => (nots ??= E(n, 'notations'));
    if (ev.tie?.stop) E(N(), 'tied', null, { type: 'stop' });
    if (ev.tie?.start) E(N(), 'tied', null, { type: 'start' });
    if (ev.tuplet) {
      const members = groupMembers.get(ev.tuplet.group)!;
      if (members[0] === ev.id) E(N(), 'tuplet', null, { type: 'start', bracket: 'yes' });
      if (members[members.length - 1] === ev.id) E(N(), 'tuplet', null, { type: 'stop' });
    }
    for (const i of slurStop.get(ev.id) ?? []) E(N(), 'slur', null, { type: 'stop', number: slurNum.get(i) });
    for (const i of slurStart.get(ev.id) ?? []) E(N(), 'slur', null, { type: 'start', number: slurNum.get(i) });
    if (ev.artic?.length) {
      const a = E(N(), 'articulations');
      for (const x of ev.artic) E(a, x);
    }
  };

  let evi = 0, ci = 0;
  let prevTime: string | null = null;
  const hasPickup = !!score.measures[0]?.pickup;
  score.measures.forEach((m, mi) => {
    const me = E(part, 'measure', null, { number: hasPickup ? mi : mi + 1, implicit: m.pickup ? 'yes' : null });
    const timeChanged = m.time !== prevTime;
    prevTime = m.time;
    const fifths = keyAt.get(mi);
    if (mi === 0 || timeChanged || fifths !== undefined) {
      const at = E(me, 'attributes');
      if (mi === 0) E(at, 'divisions', TPQ);
      if (fifths !== undefined) E(E(at, 'key'), 'fifths', fifths);
      if (timeChanged) {
        const [beats, beatType] = m.time.split('/');
        const t = E(at, 'time');
        E(t, 'beats', beats);
        E(t, 'beat-type', beatType);
      }
      if (mi === 0) {
        const c = E(at, 'clef');
        E(c, 'sign', CLEFS[score.clef].sign);
        E(c, 'line', CLEFS[score.clef].line);
      }
    }
    const end = m.at + m.len;
    let pos = m.at;
    while (evi < score.events.length && score.events[evi]!.at < end) {
      const ev = score.events[evi++]!;
      // 音符の間に始まるコードは、その音符の前に「音符の頭からのずれ」を付けて書く
      while (ci < chordsSorted.length && chordsSorted[ci]!.at < ev.at + ev.len) { writeHarmony(me, chordsSorted[ci]!, chordsSorted[ci]!.at - ev.at); ci++; }
      for (const g of ev.graces ?? []) writeNote(me, g as Writable, true);
      writeNote(me, ev, false);
      pos = ev.at + ev.len;
    }
    // 小節の最後の音より後ろのコード（ふつうは無い）も落とさない
    while (ci < chordsSorted.length && chordsSorted[ci]!.at < end) { writeHarmony(me, chordsSorted[ci]!, chordsSorted[ci]!.at - pos); ci++; }
    if (m.barRight) { const b = E(me, 'barline', null, { location: 'right' }); E(b, 'bar-style', m.barRight); }
  });
  const xml = new XMLSerializer().serializeToString(doc);
  return '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' + pretty(xml);
}

/** .mxl（圧縮したMusicXML）にする。中のファイル名は name */
export function toMxl(xml: string, name = 'score.musicxml'): Uint8Array {
  const enc = new TextEncoder();
  const container = `<?xml version="1.0" encoding="UTF-8"?>\n<container>\n  <rootfiles>\n    <rootfile full-path="${name}" media-type="application/vnd.recordare.musicxml+xml"/>\n  </rootfiles>\n</container>\n`;
  return zipSync({
    mimetype: [enc.encode('application/vnd.recordare.musicxml'), { level: 0 }],
    'META-INF/container.xml': enc.encode(container),
    [name]: enc.encode(xml),
  });
}

/** 書く音符の種類と付点。データにあればそれ、なければ長さから（連符は本来の長さに直して） */
function written(ev: Writable, grace: boolean): { type: string; dots: number } | null {
  if (ev.type) return { type: ev.type, dots: ev.dots ?? 0 };
  if (grace) return { type: 'eighth', dots: 0 };
  if (ev.measureRest) return null;
  const len = ev.tuplet ? (ev.len! * ev.tuplet.actual) / ev.tuplet.normal : ev.len!;
  const w = writeAs(len);
  if (w) return { type: w.type, dots: w.dots };
  const t = TYPES.find(([, l]) => l === len);
  return t ? { type: t[0], dots: 0 } : null;
}

/** 要素だけの中身に字下げを付ける（文字の中身はそのまま）。POC-04と同じ */
function pretty(xml: string): string {
  let out = '', depth = 0;
  const tokens = xml.replace(/>\s*</g, '><').split(/(?=<)|(?<=>)/);
  for (const t of tokens) {
    if (!t) continue;
    if (t.startsWith('</')) { depth--; if (out.endsWith('>')) out += '\n' + '  '.repeat(depth); out += t; }
    else if (t.startsWith('<')) { if (out) out += '\n' + '  '.repeat(depth); out += t; if (!t.endsWith('/>') && !t.startsWith('<?') && !t.startsWith('<!')) depth++; }
    else out += t;
  }
  return out.replace(/>\n\s*([^<\n]+)\n\s*<\//g, '>$1</') + '\n';
}

function push<K, V>(map: Map<K, V[]>, k: K, v: V) {
  const a = map.get(k);
  if (a) a.push(v); else map.set(k, [v]);
}
