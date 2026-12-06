// 移調楽器のパート（トランペット・サックス・ホルンなど）を実音（コンサートピッチ）にして読む。
// POC-05の poc-05/concert.js と、poc-05/transpose.js のうち実音変換に使う部分をTypeScriptに移したもの。規則は変えていない。
// 音程は {steps（音名の数）, semis（半音の数）} で持つので、綴り（♯か♭か）は音程から決まる。
// 12キーへの移調（transpose・plan）はPhase 3で移す。
import { ImportReject as Reject } from './reject';
import { checkUnsafe, decode, LIMITS, readXml, rootfilePath, unzip, type ImportWarning, type RawAccidental, type RawEvent, type RawPitch, type RawScore } from './read';

const LETTERS = 'CDEFGAB';
const NAT = [0, 2, 4, 5, 7, 9, 11];
const LINE = 'FCGDAEB'; // 五度の並び（F＝-1）
const D2 = { steps: 1, semis: 0 }; // 減2度：同じ高さで隣の音名
const ACC_NAME: Record<string, string> = { '-2': 'flat-flat', '-1': 'flat', '0': 'natural', '1': 'sharp', '2': 'double-sharp' };

export interface Interval { steps: number; semis: number }
interface Spelled { step: string; alter: number; octave?: number }
/** MusicXMLの <transpose>（記譜→実音） */
export interface TransposeSpec { diatonic: number; chromatic: number; octaveChange: number }

const mod = (a: number, n: number) => ((a % n) + n) % n;
const li = (step: string) => {
  const i = LETTERS.indexOf(step);
  if (i < 0) throw new Reject('J09', `音名が読めません（${step}）`);
  return i;
};
const midi = (p: RawPitch) => 12 * (p.octave + 1) + NAT[li(p.step)]! + p.alter;
const add = (a: Interval, b: Interval): Interval => ({ steps: a.steps + b.steps, semis: a.semis + b.semis });
const neg = (a: Interval): Interval => ({ steps: -a.steps, semis: -a.semis });

function name(n: Spelled, withOctave = true): string {
  const a = n.alter > 0 ? '#'.repeat(n.alter) : 'b'.repeat(-n.alter);
  return n.step + a + (withOctave && n.octave !== undefined ? n.octave : '');
}

/** 綴った音（オクターブ付き・なし）に音程を足す */
function addTo<T extends Spelled>(n: T, iv: Interval): T {
  const hasOct = n.octave !== undefined;
  const oct = hasOct ? n.octave! : 4;
  const abs = li(n.step) + 7 * oct + iv.steps;
  const nl = mod(abs, 7), no = Math.floor(abs / 7);
  const target = 12 * (oct + 1) + NAT[li(n.step)]! + n.alter + iv.semis;
  const out: Spelled = { step: LETTERS[nl]!, alter: target - (12 * (no + 1) + NAT[nl]!) };
  if (hasOct) out.octave = no;
  return out as T;
}

// ---------- 調 ----------
const fifthsOf = (n: Spelled) => LINE.indexOf(n.step) - 1 + 7 * n.alter;
const isMinor = (mode: string | null | undefined) => mode === 'minor';
const keyFifths = (k: Spelled & { mode: string | null }) => fifthsOf(k) - (isMinor(k.mode) ? 3 : 0);
function tonicOf(fifths: number, mode: string | null): Spelled {
  const i = fifths + (isMinor(mode) ? 3 : 0) + 1;
  return { step: LINE[mod(i, 7)]!, alter: Math.floor(i / 7) };
}
function keyAlters(fifths: number): Record<string, number> {
  const alt: Record<string, number> = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  for (let i = 0; i < Math.abs(fifths); i++) {
    if (fifths > 0) alt['FCGDAEB'[i % 7]!]! += 1;
    else alt['BEADGCF'[i % 7]!]! -= 1;
  }
  return alt;
}
/** 調に音程を足し、調号が7個以内になるよう直す。fix は追加で足した音程（0か±減2度） */
function moveKey(k: Spelled & { mode: string | null }, iv: Interval) {
  let fix: Interval = { steps: 0, semis: 0 };
  let t = addTo({ step: k.step, alter: k.alter }, iv);
  if (keyFifths({ ...t, mode: k.mode }) > 7) { fix = D2; t = addTo(t, D2); }
  else if (keyFifths({ ...t, mode: k.mode }) < -7) { fix = neg(D2); t = addTo(t, neg(D2)); }
  return { key: { step: t.step, alter: t.alter, mode: k.mode }, fix };
}

// ---------- 綴り ----------
function enharmonics<T extends Spelled>(n: T): T[] {
  const out: T[] = [];
  for (let d = -2; d <= 2; d++) {
    const r = addTo(n, { steps: d, semis: 0 });
    if (Math.abs(r.alter) <= 2) out.push(r);
  }
  return out;
}
interface Stats { simplified: { from: string; to: string }[]; sections: { at: number; from: string; raw: string; to: string }[] }
/** 臨時記号が新しく2つ以上になったら、いちばん素直な綴りに直す（同点なら♯・♭の向きを保つ） */
function simplifyIfNew<T extends Spelled>(src: T, res: T, stats: Stats): T {
  if (Math.abs(res.alter) < 2 || Math.abs(res.alter) <= Math.abs(src.alter)) return res;
  const same = (a: T) => (Math.sign(a.alter) === Math.sign(res.alter) ? 1 : 0);
  const cand = enharmonics(res).sort((a, b) => Math.abs(a.alter) - Math.abs(b.alter) || same(b) - same(a));
  stats.simplified.push({ from: name(res), to: name(cand[0]!) });
  return cand[0]!;
}

function sectionsOf(score: RawScore) {
  const out: { at: number; fifths: number; mode: string | null }[] = [];
  for (const m of score.measures) if (m.key) out.push({ at: m.at, fifths: m.key.fifths, mode: m.key.mode });
  if (!out.length || out[0]!.at > (score.measures[0]?.at ?? 0)) out.unshift({ at: score.measures[0]?.at ?? 0, fifths: 0, mode: null });
  return out;
}

/** 楽譜全体に音程を足す（元の楽譜は変えない）。POC-05の applyInterval（オプションなし）と同じ */
export function applyInterval(score: RawScore, interval: Interval): { score: RawScore; report: Stats } {
  const s = structuredClone(score);
  const stats: Stats = { simplified: [], sections: [] };
  const secs = sectionsOf(score).map((x) => {
    const k = { ...tonicOf(x.fifths, x.mode), mode: x.mode };
    const r = moveKey(k, interval);
    const fifths = keyFifths(r.key);
    if (r.fix.steps) stats.sections.push({ at: x.at, from: name(k), raw: name(addTo(k, interval)), to: name(r.key) });
    return { at: x.at, iv: add(interval, r.fix), fifths, mode: x.mode };
  });
  const ivAt = (at: number) => {
    let cur = secs[0]!;
    for (const x of secs) if (x.at <= at) cur = x;
    return cur.iv;
  };
  for (const m of s.measures) if (m.key) m.key = { ...m.key, fifths: secs.find((q) => q.at === m.at)!.fifths };
  let prev: { src: RawEvent; res: RawEvent } | null = null; // 直前の音高のある主音（元・結果）
  const one = <T extends Spelled>(src: T, iv: Interval) => simplifyIfNew(src, addTo(src, iv), stats);
  s.events.forEach((e, i) => {
    const se = score.events[i]!;
    if (e.graces) e.graces.forEach((g, j) => { if (g.pitch) g.pitch = one(se.graces![j]!.pitch!, ivAt(e.at!)); });
    if (!e.pitch) return;
    const tiedFromPrev = e.tie?.stop && prev && prev.src.tie?.start && midi(prev.src.pitch!) === midi(se.pitch!);
    if (tiedFromPrev) e.pitch = { ...prev!.res.pitch! };
    else e.pitch = one(se.pitch!, ivAt(e.at!));
    prev = { src: se, res: e };
  });
  s.chords.forEach((c, i) => {
    const sc = score.chords[i]!;
    const r = one({ step: sc.root.step!, alter: sc.root.alter }, ivAt(c.at));
    c.root = { step: r.step, alter: r.alter };
    if (c.bass) {
      const b = one({ step: sc.bass!.step!, alter: sc.bass!.alter }, ivAt(c.at));
      c.bass = { ...c.bass, step: b.step, alter: b.alter };
    }
  });
  respellAccidentals(s, score);
  return { score: s, report: stats };
}

/**
 * 表示する臨時記号を、調号と小節の中の状態から付け直す（同じオクターブだけ。小節線をまたぐタイの音は表示しないが状態は変える）。
 * 元の音の注意書き（かっこ付きなど）は新しい値で引き継ぐ
 */
function respellAccidentals(s: RawScore, src: RawScore): void {
  const srcAcc = new Map<string, RawAccidental | undefined>();
  for (const e of src.events) { srcAcc.set(e.id, e.acc); for (const g of e.graces || []) srcAcc.set(g.id, g.acc); }
  let fifths = 0, ei = 0;
  let prevMain: RawEvent | null = null;
  for (const m of s.measures) {
    if (m.key) fifths = m.key.fifths;
    const keyAlt = keyAlters(fifths);
    const state = new Map<string, number>();
    const end = m.at + m.len;
    const setAcc = (n: RawEvent, overBar: boolean) => {
      const p = n.pitch!;
      const k = p.step + p.octave;
      const carried = state.has(k) ? state.get(k) : keyAlt[p.step];
      const old = srcAcc.has(n.id) ? srcAcc.get(n.id) : n.acc;
      const courtesy = old && (old.parentheses || old.bracket || old.cautionary || old.editorial);
      delete n.acc;
      if (overBar) { if (p.alter !== carried) state.set(k, p.alter); return; }
      if (p.alter !== carried) { n.acc = { value: ACC_NAME[p.alter]! }; state.set(k, p.alter); }
      else if (courtesy) n.acc = { value: ACC_NAME[p.alter]! };
      if (n.acc && courtesy) for (const f of ['parentheses', 'bracket', 'cautionary', 'editorial'] as const) if (old![f]) n.acc[f] = true;
    };
    while (ei < s.events.length && s.events[ei]!.at! < end) {
      const e = s.events[ei++]!;
      for (const g of e.graces || []) if (g.pitch) setAcc(g, false);
      if (e.pitch) {
        const pm: RawEvent | null = prevMain;
        const overBar = !!(e.tie?.stop && pm && pm.tie?.start && pm.at! < m.at && midi(pm.pitch!) === midi(e.pitch));
        setAcc(e, overBar);
        prevMain = e;
      } else if (e.rest) {
        if (e.acc) delete e.acc;
      }
    }
  }
}

// ---------- 移調楽器 ----------
export function instrumentInterval(t: TransposeSpec): Interval {
  const oc = t.octaveChange || 0;
  const iv = { steps: t.diatonic + 7 * oc, semis: t.chromatic + 12 * oc };
  const r = addTo({ step: 'C', alter: 0 }, { steps: t.diatonic, semis: t.chromatic });
  if (Math.abs(r.alter) > 1) throw new Reject('J07', `移調楽器の指定（diatonic ${t.diatonic}、chromatic ${t.chromatic}）が音程として成り立ちません`);
  return iv;
}
/** 記譜のCが鳴る音：「B♭管」「E♭管」「F管」 */
export function instrumentLabel(t: TransposeSpec): string {
  const r = addTo({ step: 'C', alter: 0 }, { steps: t.diatonic, semis: t.chromatic });
  return name(r).replace('b', '♭').replace('#', '♯') + '管';
}
const IV_NAMES: Record<string, string> = { '0,0': '同度', '1,2': '長2度', '1,1': '短2度', '2,4': '長3度', '2,3': '短3度', '3,5': '完全4度', '4,7': '完全5度', '5,9': '長6度', '5,8': '短6度', '6,11': '長7度', '6,10': '短7度', '7,12': '1オクターブ', '8,14': '長9度', '12,21': '長13度' };
export function intervalLabel(iv: Interval): string {
  const k = `${Math.abs(iv.steps)},${Math.abs(iv.semis)}`;
  return (IV_NAMES[k] || `${Math.abs(iv.steps) + 1}度`) + (iv.semis < 0 ? '下' : iv.semis > 0 ? '上' : '');
}

// ---------- ファイルを読んで実音にする ----------
function textOf(fileName: string, bytes: Uint8Array): string {
  if (fileName.toLowerCase().endsWith('.mxl')) {
    if (bytes.length > LIMITS.mxlBytes) throw new Reject('J11', `ファイルが大きすぎます（上限${LIMITS.mxlBytes >> 10} KB）`);
    const files = unzip(bytes);
    return decode(files[rootfilePath(files)]!);
  }
  if (bytes.length > LIMITS.xmlBytes) throw new Reject('J11', `ファイルが大きすぎます（上限${LIMITS.xmlBytes >> 10} KB）`);
  // POC-04の readFile と同じ確かめ（POC-05の textOf にはなかった）
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Reject('J08', 'ZIPファイルです。拡張子を.mxlにしてください');
  return decode(bytes);
}

export interface ConcertInfo {
  transpose: TransposeSpec;
  interval: Interval;
  /** 「B♭管」など */
  label: string;
  /** 「B♭管のパートを実音（コンサートピッチ）に変換しました（長2度下）」 */
  message: string;
}
export interface ConcertResult {
  score: RawScore;
  warnings: ImportWarning[];
  meta: { version: string; software: string };
  sourceText: string;
  /** 実音のパートなら null */
  concert: ConcertInfo | null;
}

/** POC-05の readConcert。移調楽器の指定（transpose）を取り除いてからPOC-04の規則で読み、楽譜全体を実音へ動かす */
export function readConcert(fileName: string, bytes: Uint8Array): ConcertResult {
  const text = textOf(fileName, bytes);
  checkUnsafe(text); // 読み始める前に、POC-04と同じ安全の確認
  if (!/<transpose[\s>]/.test(text)) {
    const res = readXml(text);
    return { score: res.score, warnings: res.warnings, meta: res.meta, sourceText: text, concert: null };
  }
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror')[0]) {
    const res = readXml(text); // 壊れたファイルの理由はPOC-04の規則で出す
    return { score: res.score, warnings: res.warnings, meta: res.meta, sourceText: text, concert: null };
  }
  const tr = [...doc.getElementsByTagName('transpose')];
  const measures = [...doc.getElementsByTagName('measure')];
  const first = tr[0]!;
  if (tr.length > 1) {
    const sameMeasure = tr.every((t) => t.closest('measure') === first.closest('measure'));
    throw new Reject('J07', sameMeasure ? '移調楽器の指定（transpose）が2つ以上あります' : `第${tr[1]!.closest('measure')?.getAttribute('number')}小節で移調楽器の指定が変わっています（楽器の持ち替えには対応していません）`);
  }
  if (first.closest('measure') !== measures[0] || first.parentNode?.nodeName !== 'attributes')
    throw new Reject('J07', '移調楽器の指定が曲の頭にありません（楽器の持ち替えには対応していません）');
  const kidsOf = [...first.children];
  const val = (n: string) => { const c = kidsOf.find((e) => e.nodeName === n); return c ? Number((c.textContent ?? '').trim()) : null; };
  if (kidsOf.some((e) => e.nodeName === 'double')) throw new Reject('J07', 'オクターブを重ねる移調楽器の指定（double）には対応していません');
  const t = { diatonic: val('diatonic') ?? 0, chromatic: val('chromatic'), octaveChange: val('octave-change') ?? 0 };
  if (!Number.isInteger(t.chromatic) || !Number.isInteger(t.diatonic) || !Number.isInteger(t.octaveChange)) throw new Reject('J07', '移調楽器の指定が読めません');
  const spec = t as TransposeSpec;
  const interval = instrumentInterval(spec);
  first.parentNode!.removeChild(first);
  const res = readXml(new XMLSerializer().serializeToString(doc));
  const conv = applyInterval(res.score, interval);
  const label = instrumentLabel(spec);
  return {
    score: conv.score, warnings: res.warnings, meta: res.meta, sourceText: text,
    concert: { transpose: spec, interval, label, message: `${label}のパートを実音（コンサートピッチ）に変換しました（${intervalLabel(interval)}）` },
  };
}
