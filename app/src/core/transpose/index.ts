// 移調の芯（Phase 3設計§4.1）。音は出さない。正本は変えずに、新しい楽譜を返す。
// 約束（型と関数の形）はH0、中身はT1。練習タブの画面（T2）と上書きのコマンド score.transpose（T2）が使う。
// POC-05の決定：
// - 音符・コードネーム（根音・分数コードのベース）・調号・分析用調性・基準キーを同じ音程で動かす
// - 12キーの既定の綴り：長調はD♭・G♭・B、短調はC♯・F♯・G♯
// - 移調で新しく生まれたダブル♯・ダブル♭は簡単な綴りに直す。もとからあるものは残す
// - 調号が8個以上になる区間は異名同音の調に直す。分析用調性だけが8個以上なら直さずに知らせる
// - 移調は常に正本から計算する（移調した楽譜をさらに移調しない）。音符のidは変えない
// T1で決めたこと：増4度・減5度（同じ距離）は上へ。臨時記号の「必ず表示」の印はMusicXML読込と同じ規則で付け直す
// （かっこ付きなどの注意書きは引き継ぐ）。基準キーが未設定なら未設定のまま。
// 計算の部品は spell.ts（音名と音程）・notes.ts（音符の列）にあり、MusicXML読込の実音変換（io/musicxml/concert.ts）と共通。
import type { KeyName, Pitch, Score } from '../model/score';
import { moveNotes, refreshAccidentals, type Ev } from './notes';
import { add, addTo, between, D2, defaultTonic, keyFifths, li, midi, mod, moveKey, neg, octaves, pc, plainest, simplifyIfNew, SpellError, tonicOf, type Iv, type Spelled } from './spell';
import type { Interval } from './types';

export { Interval, Octave } from './types';

/** 移調の知らせ（画面に出す。楽譜は返す） */
export type TransposeNotice =
  /** 調号が8個以上になる区間を、異名同音の調に直した（from は直す前、to は直した後の調号。measure は0から） */
  | { kind: 'key-respelled'; measure: number; from: number; to: number }
  /** 分析用調性が調号8個以上の調になった（直さずに知らせる） */
  | { kind: 'analysis-key-far'; measure: number; key: KeyName }
  /** 加線4本以上の音がある（「オクターブを動かせます」と知らせる、設計§4.4） */
  | { kind: 'ledger-lines'; ids: string[]; dir: 'up' | 'down' };

export interface TransposeOptions {
  interval: Interval;
  /** −2〜＋2 */
  octave?: number;
  /** 一時移調中の綴りの手直し（音符id → 綴り。鳴る高さは同じ）。§4.5 */
  respell?: ReadonlyArray<{ id: string; pitch: Pitch }>;
}

export interface TransposeResult {
  score: Score;
  notices: TransposeNotice[];
}

/** 移調できないとき（調号が8個以上になるキーを選んだ、楽譜に書けない高さになる、手直しの高さが違う など） */
export class TransposeError extends Error {}

const toIv = (i: Interval): Iv => ({ steps: i.steps, semis: i.semitones });
const fromIv = (i: Iv): Interval => ({ steps: i.steps, semitones: i.semis });
const keyName = (t: Spelled, mode: KeyName['mode']): KeyName => ({ tonic: { step: t.step as Pitch['step'], alter: t.alter }, mode });
/** 調号を7個以内に（主音に±減2度）。そのうえで主音の臨時記号を1つまでに */
function tameKey(t: Spelled, mode: KeyName['mode']): Spelled {
  let r = t;
  const f = keyFifths(r, mode);
  if (f > 7) r = addTo(r, D2);
  else if (f < -7) r = addTo(r, neg(D2));
  return Math.abs(r.alter) > 1 ? plainest(r) : r;
}
const spellErr = <X>(fn: () => X): X => {
  try {
    return fn();
  } catch (e) {
    if (e instanceof SpellError) throw new TransposeError(e.message);
    throw e;
  }
};

/** 加線4本以上：ト音記号は G6 以上・D3 以下、ヘ音記号は B4 以上・F1 以下（音名の位置で数える） */
const LEDGER: Record<Score['clef'], { up: number; down: number }> = { treble: { up: 46, down: 22 }, bass: { up: 34, down: 10 } };

/** 音符と前打音の id と高さ（楽譜の順） */
function pitchList(score: Score): { id: string; pitch: Pitch }[] {
  const out: { id: string; pitch: Pitch }[] = [];
  for (const e of score.events) {
    for (const g of e.graces ?? []) out.push({ id: g.id, pitch: g.pitch });
    if (e.pitch) out.push({ id: e.id, pitch: e.pitch });
  }
  return out;
}

/**
 * 加線4本以上の音の知らせ。楽譜の音部記号（score.clef）で数える。
 * 練習タブで低い音域をヘ音記号で見せるときは、見せる記号の楽譜で数え直す（practice/transpose-view.ts）
 */
export function ledgerNotices(score: Score): TransposeNotice[] {
  const ledger = LEDGER[score.clef];
  const up: string[] = [], down: string[] = [];
  for (const { id, pitch } of pitchList(score)) {
    const pos = li(pitch.step) + 7 * pitch.octave;
    if (pos >= ledger.up) up.push(id);
    else if (pos <= ledger.down) down.push(id);
  }
  const out: TransposeNotice[] = [];
  if (up.length) out.push({ kind: 'ledger-lines', ids: up, dir: 'up' });
  if (down.length) out.push({ kind: 'ledger-lines', ids: down, dir: 'down' });
  return out;
}

/** 楽譜全体を移調する（正本は書き換えない） */
export function transposeScore(score: Score, options: TransposeOptions): TransposeResult {
  return spellErr(() => transposeInner(score, options));
}

function transposeInner(score: Score, options: TransposeOptions): TransposeResult {
  const s = structuredClone(score) as Score;
  const notices: TransposeNotice[] = [];
  // 音程として書けるもの（Cから動かして重変化記号まで。例：{ steps: 1, semitones: -7 } は2度なのに7半音下で、書けない）だけ
  if (Math.abs(addTo({ step: 'C', alter: 0 }, toIv(options.interval)).alter) > 2) throw new TransposeError('この音程では移調できません');
  const interval = add(toIv(options.interval), octaves(options.octave ?? 0));

  // 調号の区間ごとの音程（8個以上になる区間は減2度を足して直す）
  const secs: { measure: number; fifths: number; iv: Iv }[] = [];
  if (score.keys[0]!.measure > 0) {
    const r = moveKey(0, interval);
    secs.push({ measure: 0, fifths: r.fifths, iv: add(interval, r.fix) });
  }
  for (const k of score.keys) {
    const r = moveKey(k.fifths, interval);
    if (r.fix.steps) notices.push({ kind: 'key-respelled', measure: k.measure, from: r.raw, to: r.fifths });
    secs.push({ measure: k.measure, fifths: r.fifths, iv: add(interval, r.fix) });
  }
  const secOf = (measure: number) => {
    let cur = secs[0]!;
    for (const x of secs) if (x.measure <= measure) cur = x;
    return cur;
  };
  const starts = score.measures.map((m) => m.at);
  const measureOf = (at: number) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= at) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const ivAt = (at: number) => secOf(measureOf(at)).iv;

  s.keys = score.keys.map((k) => ({ measure: k.measure, fifths: secOf(k.measure).fifths }));
  moveNotes(s.events as Ev[], score.events as Ev[], ivAt);
  const one = (src: { step: string; alter: number }, iv: Iv) => simplifyIfNew(src, addTo(src, iv));
  s.chords.forEach((c, i) => {
    const sc = score.chords[i]!;
    const r = one(sc.root, ivAt(c.at));
    c.root = { step: r.step as Pitch['step'], alter: r.alter };
    if (c.bass) {
      const b = one(sc.bass!, ivAt(c.at));
      c.bass = { ...c.bass, step: b.step as Pitch['step'], alter: b.alter };
    }
  });
  // 分析用調性：その区間の音程で動かす（音符・コードとの度数を保つ）。8個以上でも直さずに知らせる
  s.analysisKeys = score.analysisKeys.map((a) => {
    const t = addTo(a.key.tonic, secOf(a.measure).iv);
    const key = keyName(Math.abs(t.alter) > 1 ? plainest(t) : t, a.key.mode);
    if (Math.abs(keyFifths(key.tonic, key.mode)) > 7) notices.push({ kind: 'analysis-key-far', measure: a.measure, key });
    return { measure: a.measure, key };
  });
  // 基準キー：未設定は未設定のまま（調号から決まる）。設定済みは同じ音程で動かす
  if (score.referenceKey) s.referenceKey = keyName(tameKey(addTo(score.referenceKey.tonic, interval), score.referenceKey.mode), score.referenceKey.mode);

  // 一時移調中の綴りの手直し（鳴る高さは同じ）
  if (options.respell?.length) {
    const byId = new Map<string, { pitch?: Pitch }>();
    for (const e of s.events) { byId.set(e.id, e); for (const g of e.graces ?? []) byId.set(g.id, g); }
    for (const r of options.respell) {
      const n = byId.get(r.id);
      if (!n?.pitch) throw new TransposeError(`綴りを直す音符が見つかりません（${r.id}）`);
      if (midi(n.pitch) !== midi(r.pitch)) throw new TransposeError('綴りの手直しは同じ高さの音名だけにできます');
      n.pitch = { ...r.pitch };
    }
  }

  // 楽譜に書ける高さか（オクターブ0〜9）・加線の知らせ
  for (const p of pitchList(s)) {
    if (p.pitch.octave < 0 || p.pitch.octave > 9) throw new TransposeError('楽譜に書けない高さになります。オクターブを動かしてください');
  }
  notices.push(...ledgerNotices(s));

  const bars = score.measures.map((m, i) => ({ at: m.at, len: m.len, fifths: secOf(i).fifths }));
  refreshAccidentals(s.events as Ev[], score.events as Ev[], bars);
  return { score: s, notices };
}

/** 調号が7個以内のキーか確かめる */
function checkKey(k: KeyName): void {
  if (Math.abs(keyFifths(k.tonic, k.mode)) > 7) throw new TransposeError(`${k.tonic.step}${k.tonic.alter > 0 ? '♯' : k.tonic.alter < 0 ? '♭' : ''}${k.mode === 'minor' ? 'マイナー' : 'メジャー'}は調号が8個以上になります`);
}

/**
 * 基準キー from を to にする音程。上か下かは、元の高さに近いほうを選ぶ（同じ距離なら上、設計§4.2）
 * 例：F → B♭ は完全4度上 { steps: 3, semitones: 5 }
 */
export function intervalBetween(from: KeyName, to: KeyName): Interval {
  checkKey(to);
  return spellErr(() => fromIv(between(from.tonic, to.tonic, -5, 6)));
}

/** 半音の数（−11〜＋11）から音程を選ぶ。綴りは移った先の調が既定の綴りになるもの */
export function intervalOfSemitones(semitones: number, from: KeyName): Interval {
  if (!Number.isInteger(semitones) || Math.abs(semitones) > 11) throw new TransposeError('半音の数は −11〜＋11 です');
  return spellErr(() => {
    // 0なら元のキーの綴りのまま（C♯はC♯のまま）
    const target = mod(semitones, 12) === 0 ? from.tonic : defaultTonic(pc(from.tonic) + semitones, from.mode);
    const lo = 12 * Math.floor(semitones / 12);
    return fromIv(between(from.tonic, target, lo, lo + 11));
  });
}

/** 基準キー。未設定なら最初の調号の長調（「（調号から）」と出すため fromSignature を返す。設計§4.2） */
export function referenceKeyOf(score: Score): { key: KeyName; fromSignature: boolean } {
  if (score.referenceKey) return { key: score.referenceKey, fromSignature: false };
  const fifths = score.keys[0]?.measure === 0 ? score.keys[0].fifths : 0;
  return { key: keyName(tonicOf(fifths, 'major'), 'major'), fromSignature: true };
}
