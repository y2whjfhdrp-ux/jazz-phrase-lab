// MusicXML（.musicxml・.xml・.mxl）を読み、POC-04の内部データ（RawScore）にする。
// POC-04の poc-04/musicxml.js の読み込み部分をTypeScriptに移したもの。規則は変えていない
// （test/unit/musicxml-read.test.ts で、POC-04の元のコードと全ファイルの結果が同じことを確かめている）。
// 時間はTick（四分音符＝960）。記譜どおり：書いた音符1つ＝1イベント、タイは印。
// 読み込みは「全部読めた」か「断る（ImportReject）」かのどちらかで、途中までの楽譜は返さない。
import { Unzip, UnzipInflate } from 'fflate';
import { ImportReject as Reject } from './reject';

export const TPQ = 960;
export const LIMITS = { xmlBytes: 1 << 20, mxlBytes: 1 << 20, unzipBytes: 5 << 20, zipEntries: 50, ms: 2000 };
export const METERS = ['2/2', '2/4', '3/4', '4/4', '5/4', '7/4', '6/8', '7/8', '9/8', '12/8'];
const MAX_BARS = 16;
const ARTIC = ['accent', 'staccato', 'tenuto'];
// 見た目・再生のidだけの要素。比べない・知らせない（POC-04 仕様§2.3）
const LAYOUT = new Set(['print', 'stem', 'beam', 'notehead', 'staff', 'instrument', 'voice', 'type', 'duration',
  'measure-style', 'staff-details', 'listen', 'listening', 'footnote', 'level']);
const DIRECTION_NAMES: Record<string, string> = {
  dynamics: '強弱記号', wedge: 'クレッシェンド・デクレッシェンド', metronome: 'メトロノーム記号', words: '文字の注釈',
  rehearsal: 'リハーサルマーク', segno: 'セーニョ', coda: 'コーダ', pedal: 'ペダル', 'octave-shift': 'オクターブ記号',
  bracket: '括弧線', dashes: '破線', 'other-direction': 'その他の指示',
};

export interface RawPitch { step: string; alter: number; octave: number }
export interface RawAccidental { value: string; parentheses?: boolean; bracket?: boolean; cautionary?: boolean; editorial?: boolean }
export interface RawTuplet { actual: number; normal: number; group: string; normalType?: string }
export interface RawEvent {
  id: string;
  at?: number;
  len?: number;
  rest?: true;
  measureRest?: true;
  pitch?: RawPitch;
  type?: string;
  dots?: number;
  acc?: RawAccidental;
  tie?: { start: boolean; stop: boolean };
  tuplet?: RawTuplet;
  artic?: string[];
  slash?: true;
  graces?: RawEvent[];
}
export interface RawTime { beats: number; beatType: number; symbol: string | null }
export interface RawKey { fifths: number; mode: string | null }
export interface RawClef { sign: string | null; line: string | null; octave: string | null }
export interface RawMeasure {
  number: string;
  implicit: boolean;
  at: number;
  len: number;
  time: RawTime | null;
  key: RawKey | null;
  clef: RawClef | null;
  barRight: string | null;
  pickup?: true;
}
export interface RawDegree { value: number; alter: number; type: string | null; typeText?: string; valueText?: string; hidden?: true }
export interface RawChord {
  at: number;
  root: { step: string | null; alter: number };
  kind: string;
  kindAttrs?: Record<string, string>;
  degrees?: RawDegree[];
  bass?: { step: string | null; alter: number; separator?: string | null };
  hidden?: true;
}
export interface RawScore {
  title: string;
  partName: string;
  measures: RawMeasure[];
  events: RawEvent[];
  chords: RawChord[];
  slurs: { from: string; to: string }[];
}
/** 読み込まなかった記号の知らせ。bars はファイルの中の何番目の小節か（1から。0は曲情報）、numbers はファイルに書かれた小節番号 */
export interface ImportWarning {
  label: string;
  element: string;
  bars: number[];
  numbers: (string | null)[];
  count: number;
  message: string;
}
export interface ReadResult {
  score: RawScore;
  warnings: ImportWarning[];
  meta: { version: string; software: string; container?: string | null; ms?: number };
  sourceText?: string;
}

// ---------- ファイル ----------
export function readFile(name: string, bytes: Uint8Array): ReadResult {
  const t0 = performance.now();
  let text: string, container: string | null = null;
  if (name.toLowerCase().endsWith('.mxl')) {
    if (bytes.length > LIMITS.mxlBytes) throw new Reject('J11', `ファイルが大きすぎます（${kb(bytes.length)}、上限${kb(LIMITS.mxlBytes)}）`);
    const files = unzip(bytes);
    const path = rootfilePath(files);
    container = path;
    text = decode(files[path]!);
  } else {
    if (bytes.length > LIMITS.xmlBytes) throw new Reject('J11', `ファイルが大きすぎます（${kb(bytes.length)}、上限${kb(LIMITS.xmlBytes)}）`);
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Reject('J08', 'ZIPファイルです。拡張子を.mxlにしてください');
    text = decode(bytes);
  }
  const res = readXml(text);
  res.meta.container = container;
  res.sourceText = text;
  res.meta.ms = performance.now() - t0;
  if (res.meta.ms > LIMITS.ms) throw new Reject('J11', `処理に${Math.round(res.meta.ms)} msかかりました（上限${LIMITS.ms} ms）`);
  return res;
}

export function unzip(bytes: Uint8Array): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  let count = 0, total = 0;
  let err: Reject | null = null;
  // 展開しながら大きさを数える：ヘッダーがうそでも、上限を超えて読み込む前に止まる
  const uz = new Unzip((file) => {
    if (err) return;
    if (++count > LIMITS.zipEntries) { err = new Reject('J11', `.mxlの中のファイルが多すぎます（上限${LIMITS.zipEntries}）`); return; }
    const chunks: Uint8Array[] = [];
    file.ondata = (e, chunk, final) => {
      if (err) return;
      if (e) { err = new Reject('J10', '.mxlの展開に失敗しました（ZIPが壊れています）'); return; }
      total += chunk.length;
      if (total > LIMITS.unzipBytes) {
        err = new Reject('J11', `.mxlの展開後のサイズが上限${kb(LIMITS.unzipBytes)}を超えます`);
        try { file.terminate(); } catch { /* 止められなくても結果は捨てる */ }
        return;
      }
      chunks.push(chunk);
      if (final) files[file.name] = concat(chunks);
    };
    try { file.start(); } catch { err = err || new Reject('J10', '.mxlの展開に失敗しました（対応外の圧縮方式）'); }
  });
  uz.register(UnzipInflate);
  try { uz.push(bytes, true); } catch { if (!err) err = new Reject('J10', '.mxlの展開に失敗しました（ZIPが壊れています）'); }
  if (err) throw err;
  if (!count) throw new Reject('J10', '.mxlではありません（ZIPとして読めません）');
  return files;
}

export function rootfilePath(files: Record<string, Uint8Array>): string {
  const c = files['META-INF/container.xml'];
  if (c) {
    const m = /<rootfile\b[^>]*\bfull-path\s*=\s*"([^"]+)"/.exec(decode(c));
    if (!m || !files[m[1]!]) throw new Reject('J10', '.mxlの中に楽譜が見つかりません（container.xmlの指す先がありません）');
    return m[1]!;
  }
  const xmls = Object.keys(files).filter((n) => !n.startsWith('META-INF/') && /\.(xml|musicxml)$/i.test(n));
  if (xmls.length !== 1) throw new Reject('J10', '.mxlの中に楽譜が見つかりません');
  return xmls[0]!;
}

export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  return new TextDecoder('utf-8').decode(bytes);
}

/** DOCTYPEの中の定義（実体の展開で何倍にもふくらむ）。MusicXMLでは使わないので、見つけたら断る */
export function checkUnsafe(text: string): void {
  const doctype = /<!DOCTYPE[^[>]*\[([\s\S]*?)\]\s*>/i.exec(text);
  if (/<!ENTITY/i.test(text) || doctype) throw new Reject('J12', '安全でない記述（DOCTYPE内の定義）が含まれています');
}

// ---------- XML → 内部データ ----------
interface State {
  divisions: number | null;
  time: RawTime | null;
  key: RawKey | null;
  clef: RawClef | null;
  at: number;
  nid: number;
  voice: string | null;
  normalBars: number;
  graces: RawEvent[];
  slurOpen: Record<string, { from: string; bar: number }>;
  tupletOpen: { group: string; actual: number; normal: number } | null;
  tupletSeq: number;
}

export function readXml(text: string): ReadResult {
  checkUnsafe(text);
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const perr = doc.getElementsByTagName('parsererror')[0];
  if (perr) {
    const line = /line\s*(\d+)/i.exec(perr.textContent ?? '');
    throw new Reject('J09', `ファイルが壊れています${line ? `（${line[1]}行目）` : ''}`);
  }
  const top = doc.documentElement;
  if (top.nodeName === 'score-timewise') throw new Reject('J08', 'score-timewise形式には対応していません（MusicXMLのpartwise形式で書き出してください）');
  if (top.nodeName !== 'score-partwise') throw new Reject('J08', `MusicXMLの楽譜ではありません（最上位が<${top.nodeName}>）`);
  const parts = kids(top, 'part');
  const scoreParts = kids(child(top, 'part-list'), 'score-part');
  if (parts.length !== 1 || scoreParts.length > 1) throw new Reject('J01', `パートが${Math.max(parts.length, scoreParts.length)}つあります。単旋律の1パートだけに対応しています`);

  const score: RawScore = {
    title: txt(child(child(top, 'work'), 'work-title')) ?? txt(child(top, 'movement-title')) ?? '',
    partName: txt(child(scoreParts[0] ?? null, 'part-name')) ?? '',
    measures: [], events: [], chords: [], slurs: [],
  };
  const warn = new Warnings((bar) => score.measures[bar - 1]?.number);
  const ident = child(top, 'identification');
  if (ident) {
    for (const c of kids(ident, 'creator')) warn.add('作曲者などの曲情報', `creator(${c.getAttribute('type') || ''})`, 0);
  }
  const st: State = { divisions: null, time: null, key: null, clef: null, at: 0, nid: 0, voice: null, normalBars: 0,
    graces: [], slurOpen: {}, tupletOpen: null, tupletSeq: 0 };
  const measures = kids(parts[0]!, 'measure');
  if (!measures.length) throw new Reject('J09', '小節がありません');
  measures.forEach((m, i) => readMeasure(m, i, st, score, warn));
  if (st.graces.length) {
    warn.add('後打音', 'grace', score.measures.length);
    st.graces = [];
  }
  for (const s of Object.values(st.slurOpen)) warn.add('終わりのないスラー', 'slur', s.bar);
  if (score.measures[0] && !score.measures[0].time) throw new Reject('J05', '拍子がありません');
  return { score, warnings: warn.list(), meta: { version: top.getAttribute('version') || '', software: softwareOf(top) } };
}

function softwareOf(top: Element): string {
  const enc = child(child(top, 'identification'), 'encoding');
  return enc ? kids(enc, 'software').map((e) => txt(e) ?? '').join(', ') : '';
}

function readMeasure(m: Element, i: number, st: State, score: RawScore, warn: Warnings): void {
  const label = m.getAttribute('number') || String(i + 1);
  const implicit = m.getAttribute('implicit') === 'yes';
  const meas: RawMeasure = { number: label, implicit, at: st.at, len: 0, time: null, key: null, clef: null, barRight: null };
  score.measures.push(meas);
  const barNo = score.measures.length; // 知らせ用の位置（1から）
  const where = `第${label}小節`;
  let pos = 0, sawNote = false;
  for (const el of elements(m)) {
    switch (el.nodeName) {
      case 'attributes': readAttributes(el, st, meas, pos, where, warn, barNo); break;
      case 'note': pos = readNote(el, st, score, pos, where, warn, barNo); sawNote = true; break;
      case 'backup': throw new Reject('J02', `${where}に2つ目の声部があります（単旋律だけに対応しています）`);
      case 'forward': throw new Reject('J02', `${where}に声部の空白（forward）があります`);
      case 'harmony': readHarmony(el, st, score, pos, where, warn, barNo); break;
      case 'direction': readDirection(el, warn, barNo); break;
      case 'barline': readBarline(el, meas, warn, barNo); break;
      case 'sound': warn.add('再生用の指定（テンポなど）', 'sound', barNo); break;
      case 'print': break;
      case 'figured-bass': warn.add('数字付き低音', 'figured-bass', barNo); break;
      default: warn.add(`対応外の要素 <${el.nodeName}>`, el.nodeName, barNo);
    }
  }
  if (!st.time) throw new Reject('J05', '拍子がありません');
  const full = barLen(st.time);
  meas.len = pos;
  if (!sawNote) throw new Reject('J13', `${where}に音符も休符もありません`);
  if (i === 0 && implicit) {
    if (pos >= full) throw new Reject('J13', `弱起の${where}が拍子の長さ以上あります`);
    meas.pickup = true;
  } else {
    if (implicit) throw new Reject('J04', `${where}が途中の不完全小節です（弱起は曲頭の1小節だけ）`);
    if (pos !== full) throw new Reject('J13', `${where}の長さが拍子と合いません（${pos / TPQ}拍分、必要${full / TPQ}拍分）`);
    if (++st.normalBars > MAX_BARS) throw new Reject('J04', `通常小節が${MAX_BARS}を超えています（上限${MAX_BARS}）`);
  }
  st.at += pos;
}

function readAttributes(el: Element, st: State, meas: RawMeasure, pos: number, where: string, warn: Warnings, barNo: number): void {
  for (const a of elements(el)) {
    const name = a.nodeName;
    if (name === 'divisions') {
      const d = Number(txt(a));
      if (!Number.isInteger(d) || d <= 0) throw new Reject('J09', `${where}のdivisionsが不正です`);
      st.divisions = d;
    } else if (name === 'staves') {
      if (Number(txt(a)) > 1) throw new Reject('J01', '譜表が2段以上あります。1段の単旋律だけに対応しています');
    } else if (name === 'transpose') {
      // 移調楽器は concert.ts が先に取り除いてから呼ぶ。ここに来るのは取り除けなかったとき
      throw new Reject('J07', 'B♭管などの移調楽器のパートです。実音（コンサートピッチ）のパートとして書き出してください');
    } else if (name === 'key') {
      if (pos) throw new Reject('J14', `${where}の途中で調号が変わっています（小節頭のみ対応）`);
      const fifths = child(a, 'fifths');
      if (!fifths) throw new Reject('J14', `${where}の調号は対応外の書き方です`);
      const key: RawKey = { fifths: Number(txt(fifths)), mode: txt(child(a, 'mode')) ?? null };
      meas.key = key; st.key = key;
    } else if (name === 'time') {
      if (pos) throw new Reject('J14', `${where}の途中で拍子が変わっています（小節頭のみ対応）`);
      const beats = txt(child(a, 'beats')), type = txt(child(a, 'beat-type'));
      if (kids(a, 'beats').length !== 1 || !beats || !type || !/^\d+$/.test(beats)) throw new Reject('J05', `${where}の拍子（${beats ?? '?'}/${type ?? '?'}）は対応していません`);
      const meter = `${beats}/${type}`;
      if (!METERS.includes(meter)) throw new Reject('J05', `${meter}拍子は対応していません`);
      const time: RawTime = { beats: Number(beats), beatType: Number(type), symbol: a.getAttribute('symbol') || null };
      meas.time = time; st.time = time;
    } else if (name === 'clef') {
      if (pos) throw new Reject('J14', `${where}の途中で音部記号が変わっています（小節頭のみ対応）`);
      const clef: RawClef = { sign: txt(child(a, 'sign')), line: txt(child(a, 'line')) ?? null, octave: txt(child(a, 'clef-octave-change')) ?? null };
      if (clef.sign === 'percussion' || clef.sign === 'TAB') throw new Reject('J14', '打楽器・TAB譜には対応していません');
      meas.clef = clef; st.clef = clef;
    } else if (!LAYOUT.has(name) && name !== 'instruments') {
      warn.add(`対応外の要素 <${name}>`, name, barNo);
    }
  }
}

function ticks(dur: number, st: State, where: string): number {
  if (!st.divisions) throw new Reject('J09', 'divisionsがありません');
  const t = (dur * TPQ) / st.divisions;
  if (!Number.isInteger(t) || t < 0) throw new Reject('J06', `${where}の音価を正確に扱えません（960 Tickで割り切れません）`);
  return t;
}

const NOTE_CHILDREN = ['chord', 'grace', 'cue', 'pitch', 'rest', 'unpitched', 'duration', 'tie', 'voice', 'type', 'dot', 'accidental',
  'time-modification', 'stem', 'notehead', 'notehead-text', 'staff', 'beam', 'notations', 'lyric', 'instrument', 'play', 'listen', 'footnote', 'level'];

function readNote(el: Element, st: State, score: RawScore, pos: number, where: string, warn: Warnings, barNo: number): number {
  if (child(el, 'chord')) throw new Reject('J03', `${where}に和音があります（単旋律だけに対応しています）`);
  if (child(el, 'cue')) throw new Reject('J14', `${where}にキュー音符があります`);
  if (child(el, 'unpitched')) throw new Reject('J14', `${where}に音高のない音符（打楽器）があります`);
  const voice = txt(child(el, 'voice')) ?? '1';
  if (st.voice === null) st.voice = voice;
  else if (voice !== st.voice) throw new Reject('J02', `${where}に2つ目の声部があります（単旋律だけに対応しています）`);
  const graceEl = child(el, 'grace');
  const id = 'n' + ++st.nid;
  const restEl = child(el, 'rest');
  const ev: RawEvent = { id };
  const p = child(el, 'pitch');
  if (restEl) {
    ev.rest = true;
    if (restEl.getAttribute('measure') === 'yes') ev.measureRest = true;
  } else if (p) {
    const pitch = { step: txt(child(p, 'step')) ?? '', alter: Number(txt(child(p, 'alter')) ?? 0), octave: Number(txt(child(p, 'octave'))) };
    ev.pitch = pitch;
    if (!/^[A-G]$/.test(pitch.step) || !Number.isInteger(pitch.octave)) throw new Reject('J09', `${where}の音高が読めません`);
    if (!Number.isInteger(pitch.alter)) throw new Reject('J14', `${where}に微分音があります`);
  } else throw new Reject('J09', `${where}の音符に音高も休符もありません`);
  const type = txt(child(el, 'type'));
  if (type) ev.type = type;
  const dots = kids(el, 'dot').length;
  if (dots) ev.dots = dots;
  const acc = child(el, 'accidental');
  if (acc) {
    const a: RawAccidental = { value: txt(acc) ?? '' };
    for (const k of ['parentheses', 'bracket', 'cautionary', 'editorial'] as const) if (acc.getAttribute(k) === 'yes') a[k] = true;
    ev.acc = a;
  }
  const tie: { start?: boolean; stop?: boolean } = {};
  const mark = (t: string | null) => { if (t === 'start' || t === 'stop') tie[t] = true; };
  for (const t of kids(el, 'tie')) mark(t.getAttribute('type'));
  const notations = kids(el, 'notations');
  for (const n of notations) for (const t of kids(n, 'tied')) mark(t.getAttribute('type'));
  if (tie.start || tie.stop) ev.tie = { start: !!tie.start, stop: !!tie.stop };

  // notations：スラー・奏法・連符。ほかは知らせる
  let tupStart = false, tupStop = false;
  for (const n of notations) for (const c of elements(n)) {
    switch (c.nodeName) {
      case 'tied': break;
      case 'slur': {
        const num = c.getAttribute('number') || '1', t = c.getAttribute('type');
        if (t === 'start') st.slurOpen[num] = { from: id, bar: barNo };
        else if (t === 'stop') {
          const s = st.slurOpen[num];
          if (s) { score.slurs.push({ from: s.from, to: id }); delete st.slurOpen[num]; }
          else warn.add('始まりのないスラー', 'slur', barNo);
        }
        break;
      }
      case 'tuplet':
        if (c.getAttribute('type') === 'start') tupStart = true;
        if (c.getAttribute('type') === 'stop') tupStop = true;
        break;
      case 'articulations':
        for (const a of elements(c)) {
          if (ARTIC.includes(a.nodeName)) (ev.artic ||= []).push(a.nodeName);
          else warn.add(`対応外の奏法記号 <${a.nodeName}>`, a.nodeName, barNo);
        }
        break;
      case 'fermata': warn.add('フェルマータ', 'fermata', barNo); break;
      case 'ornaments': for (const a of elements(c)) warn.add(`装飾記号 <${a.nodeName}>`, a.nodeName, barNo); break;
      case 'technical': for (const a of elements(c)) warn.add(`奏法の指示 <${a.nodeName}>`, a.nodeName, barNo); break;
      case 'dynamics': warn.add('強弱記号', 'dynamics', barNo); break;
      case 'arpeggiate': case 'non-arpeggiate': case 'glissando': case 'slide': case 'accidental-mark': case 'other-notation':
        warn.add(`対応外の記号 <${c.nodeName}>`, c.nodeName, barNo); break;
      default: if (!LAYOUT.has(c.nodeName)) warn.add(`対応外の記号 <${c.nodeName}>`, c.nodeName, barNo);
    }
  }
  for (const _ of kids(el, 'lyric')) warn.add('歌詞', 'lyric', barNo);
  for (const c of elements(el)) if (!NOTE_CHILDREN.includes(c.nodeName)) warn.add(`対応外の要素 <${c.nodeName}>`, c.nodeName, barNo);

  const tm = child(el, 'time-modification');
  if (graceEl) {
    if (ev.rest) throw new Reject('J14', `${where}に休符の装飾音があります`);
    if (tm) throw new Reject('J14', `${where}に連符の装飾音があります`);
    if (graceEl.getAttribute('slash') === 'yes') ev.slash = true;
    st.graces.push(ev);
    return pos;
  }
  // 連符：1段だけ。所属は time-modification、始まり・終わりは notations
  if (tm) {
    const actual = Number(txt(child(tm, 'actual-notes'))), normal = Number(txt(child(tm, 'normal-notes')));
    if (!(actual > 0 && normal > 0)) throw new Reject('J09', `${where}の連符の比が読めません`);
    if (st.tupletOpen && tupStart) throw new Reject('J14', `${where}に入れ子の連符があります`);
    if (!st.tupletOpen) st.tupletOpen = { group: 't' + ++st.tupletSeq, actual, normal };
    const g = st.tupletOpen;
    if (g.actual !== actual || g.normal !== normal) throw new Reject('J14', `${where}に入れ子または比の異なる連符があります`);
    ev.tuplet = { actual, normal, group: g.group };
    const nt = txt(child(tm, 'normal-type'));
    if (nt) ev.tuplet.normalType = nt;
    if (tupStop) st.tupletOpen = null;
  } else if (st.tupletOpen) {
    st.tupletOpen = null; // MuseScoreは必ず stop を書く。ない場合も許す
  }
  const dur = child(el, 'duration');
  if (!dur) throw new Reject('J09', `${where}の音符に長さ（duration）がありません`);
  ev.at = st.at + pos;
  ev.len = ticks(Number(txt(dur)), st, where);
  if (ev.len === 0) throw new Reject('J09', `${where}に長さ0の音符があります`);
  if (st.graces.length) {
    if (ev.rest) throw new Reject('J14', `${where}で装飾音の後が休符です`);
    ev.graces = st.graces;
    st.graces = [];
  }
  score.events.push(ev);
  return pos + ev.len;
}

function readHarmony(el: Element, st: State, score: RawScore, pos: number, where: string, warn: Warnings, barNo: number): void {
  const r = child(el, 'root');
  if (!r) { warn.add('ルートのないコード表記（機能和声・ローマ数字など）', 'harmony', barNo); return; }
  const off = child(el, 'offset');
  const offT = off ? (Number(txt(off)) * TPQ) / (st.divisions as number) : 0;
  if (!Number.isInteger(offT)) throw new Reject('J06', `${where}のコードの位置を正確に扱えません（960 Tickで割り切れません）`);
  const at = st.at + pos + offT;
  const k = child(el, 'kind');
  const ch: RawChord = {
    at,
    root: { step: txt(child(r, 'root-step')), alter: Number(txt(child(r, 'root-alter')) ?? 0) },
    kind: txt(k) ?? 'none',
  };
  const kattrs: Record<string, string> = {};
  for (const a of ['text', 'use-symbols', 'parentheses-degrees', 'stack-degrees', 'bracket-degrees']) if (k && k.hasAttribute(a)) kattrs[a] = k.getAttribute(a)!;
  if (Object.keys(kattrs).length) ch.kindAttrs = kattrs;
  const degrees = kids(el, 'degree').map((d) => {
    const out: RawDegree = { value: Number(txt(child(d, 'degree-value'))), alter: Number(txt(child(d, 'degree-alter')) ?? 0), type: txt(child(d, 'degree-type')) };
    const dt = child(d, 'degree-type');
    if (dt && dt.hasAttribute('text')) out.typeText = dt.getAttribute('text')!;
    const dv = child(d, 'degree-value');
    if (dv && dv.hasAttribute('text')) out.valueText = dv.getAttribute('text')!;
    if (d.getAttribute('print-object') === 'no') out.hidden = true;
    return out;
  });
  if (degrees.length) ch.degrees = degrees;
  const b = child(el, 'bass');
  if (b) {
    ch.bass = { step: txt(child(b, 'bass-step')), alter: Number(txt(child(b, 'bass-alter')) ?? 0) };
    const sep = child(b, 'bass-separator');
    if (sep) ch.bass.separator = txt(sep);
  }
  if (el.getAttribute('print-object') === 'no') ch.hidden = true;
  if (!/^[A-G]$/.test(ch.root.step || '')) throw new Reject('J09', `${where}のコードの根音が読めません`);
  for (const c of elements(el)) if (!['root', 'kind', 'degree', 'bass', 'offset', 'staff', 'frame', 'inversion', 'footnote', 'level'].includes(c.nodeName))
    warn.add(`コードの対応外の要素 <${c.nodeName}>`, c.nodeName, barNo);
  if (child(el, 'frame')) warn.add('コードダイアグラム', 'frame', barNo);
  if (child(el, 'inversion')) warn.add('コードの転回指定', 'inversion', barNo);
  score.chords.push(ch);
}

function readDirection(el: Element, warn: Warnings, barNo: number): void {
  for (const dt of kids(el, 'direction-type')) for (const c of elements(dt)) warn.add(DIRECTION_NAMES[c.nodeName] || `対応外の指示 <${c.nodeName}>`, c.nodeName, barNo);
  if (child(el, 'sound')) warn.add('再生用の指定（テンポなど）', 'sound', barNo);
}

function readBarline(el: Element, meas: RawMeasure, warn: Warnings, barNo: number): void {
  const loc = el.getAttribute('location') || 'right';
  for (const c of elements(el)) {
    if (c.nodeName === 'bar-style') {
      if (loc === 'right') meas.barRight = txt(c);
      else if (txt(c) !== 'regular') warn.add('小節頭の縦線', 'bar-style', barNo);
    } else if (c.nodeName === 'repeat') warn.add('反復記号', 'repeat', barNo);
    else if (c.nodeName === 'ending') warn.add('反復のカッコ', 'ending', barNo);
    else if (c.nodeName === 'fermata') warn.add('フェルマータ', 'fermata', barNo);
    else if (c.nodeName === 'segno' || c.nodeName === 'coda') warn.add(DIRECTION_NAMES[c.nodeName]!, c.nodeName, barNo);
    else warn.add(`小節線の対応外の要素 <${c.nodeName}>`, c.nodeName, barNo);
  }
}

export class Warnings {
  private map = new Map<string, Omit<ImportWarning, 'message'>>();
  constructor(private numberOf: (bar: number) => string | undefined = () => undefined) {}
  /** bar：ファイルの中の何番目の小節か（1から。0＝曲情報） */
  add(label: string, element: string, bar: number): void {
    const k = label + '\u0000' + element;
    let w = this.map.get(k);
    if (!w) { w = { label, element, bars: [], numbers: [], count: 0 }; this.map.set(k, w); }
    w.count++;
    if (!w.bars.includes(bar)) { w.bars.push(bar); w.numbers.push(bar ? (this.numberOf(bar) ?? String(bar)) : null); }
  }
  list(): ImportWarning[] {
    return [...this.map.values()].map((w) => ({
      ...w,
      message: `${w.label} ${w.count}個（${w.numbers.map((n) => (n === null ? '曲情報' : `第${n}小節`)).join('・')}）を読み込みませんでした`,
    }));
  }
}

// ---------- 小さな道具 ----------
export function barLen(time: RawTime): number {
  return (time.beats * 4 * TPQ) / time.beatType;
}
function elements(el: Element | null): Element[] {
  return el ? [...el.childNodes].filter((n): n is Element => n.nodeType === 1) : [];
}
function kids(el: Element | null, name: string): Element[] {
  return elements(el).filter((n) => n.nodeName === name);
}
function child(el: Element | null, name: string): Element | null {
  return el ? (elements(el).find((n) => n.nodeName === name) ?? null) : null;
}
function txt(el: Element | null): string | null {
  return el ? (el.textContent ?? '').trim() : null;
}
function concat(chunks: Uint8Array[]): Uint8Array {
  const n = chunks.reduce((s, c) => s + c.length, 0), out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
function kb(n: number): string {
  return n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}
