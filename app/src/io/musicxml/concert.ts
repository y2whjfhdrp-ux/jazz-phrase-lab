// 移調楽器のパート（トランペット・サックス・ホルンなど）を実音（コンサートピッチ）にして読む。
// POC-05の poc-05/concert.js をTypeScriptに移したもの。規則は変えていない。
// 音程の計算（音名と音程・調号の直し・綴り・臨時記号の付け直し）は移調の芯 core/transpose と共通（Phase 3 T1で1か所にまとめた）。
// 音程は {steps（音名の数）, semis（半音の数）} で持つので、綴り（♯か♭か）は音程から決まる。
import { moveNotes, refreshAccidentals } from '../../core/transpose/notes';
import { add, addTo, intervalLabel, moveKey, name, simplifyIfNew, SpellError, type Iv } from '../../core/transpose/spell';
import { ImportReject as Reject } from './reject';
import { checkUnsafe, decode, LIMITS, readXml, rootfilePath, unzip, type ImportWarning, type RawScore } from './read';

export type Interval = Iv;
/** MusicXMLの <transpose>（記譜→実音） */
export interface TransposeSpec { diatonic: number; chromatic: number; octaveChange: number }

/** 楽譜全体に音程を足す（元の楽譜は変えない）。POC-05の applyInterval（オプションなし）と同じ */
export function applyInterval(score: RawScore, interval: Interval): { score: RawScore } {
  try {
    return { score: applyIntervalRaw(score, interval) };
  } catch (e) {
    if (e instanceof SpellError) throw new Reject('J09', e.message);
    throw e;
  }
}

function applyIntervalRaw(score: RawScore, interval: Interval): RawScore {
  const s = structuredClone(score);
  // 調号の区間（曲の頭に調号がなければハ長調の区間を置く）
  const secs: { at: number; fifths: number; iv: Iv }[] = [];
  const first = score.measures[0]?.at ?? 0;
  for (const m of score.measures) if (m.key) {
    const r = moveKey(m.key.fifths, interval);
    secs.push({ at: m.at, fifths: r.fifths, iv: add(interval, r.fix) });
  }
  if (!secs.length || secs[0]!.at > first) {
    const r = moveKey(0, interval);
    secs.unshift({ at: first, fifths: r.fifths, iv: add(interval, r.fix) });
  }
  const ivAt = (at: number) => {
    let cur = secs[0]!;
    for (const x of secs) if (x.at <= at) cur = x;
    return cur.iv;
  };
  for (const m of s.measures) if (m.key) m.key = { ...m.key, fifths: secs.find((q) => q.at === m.at)!.fifths };
  moveNotes(s.events, score.events, ivAt);
  const one = (src: { step: string; alter: number }, iv: Iv) => simplifyIfNew(src, addTo(src, iv));
  s.chords.forEach((c, i) => {
    const sc = score.chords[i]!;
    const r = one({ step: sc.root.step!, alter: sc.root.alter }, ivAt(c.at));
    c.root = { step: r.step, alter: r.alter };
    if (c.bass) {
      const b = one({ step: sc.bass!.step!, alter: sc.bass!.alter }, ivAt(c.at));
      c.bass = { ...c.bass, step: b.step, alter: b.alter };
    }
  });
  let fifths = 0;
  const bars = s.measures.map((m) => {
    if (m.key) fifths = m.key.fifths;
    return { at: m.at, len: m.len, fifths };
  });
  refreshAccidentals(s.events, score.events, bars);
  return s;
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
export { intervalLabel };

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
