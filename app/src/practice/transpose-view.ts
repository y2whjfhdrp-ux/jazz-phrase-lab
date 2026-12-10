// 練習タブの移調（Phase 3設計§4.2〜4.5、T2）。画面を持たない計算の部品。
// - 一時移調の設定（practice/settings.ts の TransposeSetting）と一時の綴り直しから、練習タブで見せて鳴らす楽譜を作る
// - 移調は常に正本から計算する（移調した楽譜をさらに移調しない。§4.1）
// - 上書き（score.transpose）のコマンド、別名保存の新しいフレーズもここで作る
import type { Command } from '../core/edit/commands';
import type { KeyName, Pitch, Score } from '../core/model/score';
import { intervalBetween, intervalOfSemitones, ledgerNotices, referenceKeyOf, TransposeError, transposeScore, type Interval, type TransposeNotice } from '../core/transpose';
import { centerOf, chooseOctave, pitchesOf, type PitchRange, type RangeNotice } from '../core/transpose/range';
import { midi, tonicOf } from '../core/transpose/spell';
import { spellings } from '../input/pitch';
import { newSyncInfo, type Phrase, type PhraseStore } from '../storage/types';
import { octaveModeOf, type TransposeSetting } from './settings';

/** 一時の綴り直し（音符id → 移調後の綴り。鳴る高さは同じ）。§4.5 */
export interface Respell {
  id: string;
  pitch: Pitch;
}

export const NO_TRANSPOSE: TransposeSetting = { key: null, semitones: 0, octave: 0 };
export const OCTAVE_RANGE = { min: -2, max: 2 } as const;
export const SEMITONE_RANGE = { min: -11, max: 11 } as const;

const ACC: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };

/** キーの名前（B♭・C♯m） */
export const keyLabel = (k: KeyName) => `${k.tonic.step}${ACC[k.tonic.alter] ?? ''}${k.mode === 'minor' ? 'm' : ''}`;
/** キーを1つの文字列に（選択肢の値） */
export const keyValue = (k: KeyName) => `${k.tonic.step}${k.tonic.alter}${k.mode === 'minor' ? 'm' : ''}`;
export const sameTonic = (a: KeyName, b: KeyName) => a.tonic.step === b.tonic.step && a.tonic.alter === b.tonic.alter;

/** 元のまま（移調もオクターブも動かさない）か */
export const isIdentity = (t: TransposeSetting) => !t.key && t.semitones === 0 && t.octave === 0;

/**
 * 移調先に選べるキー（基準キーと同じ長短、調号7個以内の15キー）。C から半音ずつ上へ、
 * 異名同音の組（F♯／G♭ など）は並べる
 */
export function targetKeys(mode: KeyName['mode']): KeyName[] {
  const out: { key: KeyName; pc: number }[] = [];
  for (let f = -7; f <= 7; f++) {
    const t = tonicOf(f, mode);
    const key: KeyName = { tonic: { step: t.step as Pitch['step'], alter: t.alter }, mode };
    const pc = ((({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[key.tonic.step] + key.tonic.alter) % 12 + 12) % 12;
    out.push({ key, pc });
  }
  return out.sort((a, b) => a.pc - b.pc || b.key.tonic.alter - a.key.tonic.alter).map((x) => x.key);
}

/** 一時移調の音程（オクターブは別）。元のままなら 0 */
export function intervalOf(score: Score, t: TransposeSetting): Interval {
  const ref = referenceKeyOf(score).key;
  if (t.key) return sameTonic(t.key, ref) ? { steps: 0, semitones: 0 } : intervalBetween(ref, t.key);
  return intervalOfSemitones(t.semitones, ref);
}

/** 練習タブに出す知らせ（移調の知らせと、音域の自動調整の知らせ） */
export type ViewNotice = TransposeNotice | RangeNotice;

export type TransposeView =
  | {
      ok: true;
      /** 練習タブで見せて鳴らす楽譜。元のまま（移調も綴り直しもなし）なら null */
      score: Score | null;
      interval: Interval;
      /** 使ったオクターブ（自動のときは音域から選んだもの） */
      octave: number;
      /** オクターブを音域から自動で選んだか（Phase 5 O1） */
      auto: boolean;
      /** 移調した後の基準キー */
      key: KeyName;
      notices: ViewNotice[];
    }
  | { ok: false; message: string };

/**
 * 正本と一時移調の設定・綴り直しから、練習タブの楽譜を作る。
 * オクターブが自動（octaveMode: 'auto'）で音域 range があれば、音域に収まるオクターブを選ぶ（Phase 5 O1）
 */
export function transposeView(score: Score, t: TransposeSetting, respell: readonly Respell[] = [], range?: PitchRange): TransposeView {
  try {
    const interval = intervalOf(score, t);
    const auto = !!range && octaveModeOf(t) === 'auto';
    let octave = t.octave;
    let rangeNotices: RangeNotice[] = [];
    if (auto) {
      // オクターブ0で移調した音から選ぶ（綴り直しは高さを変えないので、ここでは使わない）
      const base = interval.semitones === 0 && interval.steps === 0 ? score : transposeScore(score, { interval, octave: 0 }).score;
      const ps = pitchesOf(base);
      const c = chooseOctave(ps.map(midi), centerOf(score) ?? 0, range, (o) => ps.every((p) => p.octave + o >= 0 && p.octave + o <= 9));
      octave = c.octave;
      rangeNotices = c.notices;
    }
    const plain = { ...t, octave };
    if (isIdentity(plain) && !respell.length) return { ok: true, score: null, interval, octave: 0, auto, key: referenceKeyOf(score).key, notices: rangeNotices };
    const r = transposeScore(score, { interval, octave, respell });
    let notices: TransposeNotice[] = r.notices;
    // 低い音域はヘ音記号で見せる（見せる楽譜だけ。加線の知らせは見せる記号で数え直す）
    const clef = displayClef(r.score);
    if (clef !== r.score.clef) {
      r.score.clef = clef;
      notices = [...r.notices.filter((n) => n.kind !== 'ledger-lines'), ...ledgerNotices(r.score)];
    }
    return { ok: true, score: r.score, interval, octave, auto, key: referenceKeyOf(r.score).key, notices: [...notices, ...rangeNotices] };
  } catch (e) {
    if (e instanceof TransposeError) return { ok: false, message: e.message };
    throw e;
  }
}

/** これより低い高さ（一番低い音と一番高い音の真ん中）はヘ音記号で見せる。C4（真ん中のド）。
 *  ト音記号の真ん中の線 B4（71）とヘ音記号の真ん中の線 D3（50）のほぼ中間 */
export const BASS_CLEF_BELOW = 60;

/**
 * 練習タブで見せる音部記号。ト音記号で、楽譜の高さが C4 より低ければヘ音記号（2026-12-10 追加）。
 * ヘ音記号の楽譜はそのまま（高くてもト音記号にはしない）。正本・上書き・別名保存の記号は変えない
 */
export function displayClef(score: Score): Score['clef'] {
  if (score.clef !== 'treble') return score.clef;
  const c = centerOf(score);
  return c !== null && c < BASS_CLEF_BELOW ? 'bass' : 'treble';
}

/** 上書きのコマンド（一時移調と綴り直しを正本にする）。octave は使ったオクターブ（自動のときは選ばれたもの） */
export function overwriteCommand(score: Score, t: TransposeSetting, respell: readonly Respell[] = [], octave = t.octave): Command {
  return { type: 'score.transpose', interval: intervalOf(score, t), octave, ...(respell.length && { respell: [...respell] }) };
}

/** 一時の綴り直しの候補（同じ高さのほかの書き方。𝄫〜𝄪） */
export function respellChoices(p: Pitch): Pitch[] {
  return spellings(p).filter((q) => !(q.step === p.step && q.octave === p.octave));
}

/** 綴り直しを1つ足す（同じ音の前の手直しは置き換える） */
export function withRespell(list: readonly Respell[], r: Respell): Respell[] {
  return [...list.filter((x) => x.id !== r.id), r];
}

/** 知らせの文（画面に出す）。auto はオクターブが自動のとき（▲▼を案内しない） */
export function noticeText(n: ViewNotice, auto = false): string {
  switch (n.kind) {
    case 'key-respelled':
      return `${n.measure + 1}小節目からの調号が8個以上になるので、異名同音の調（${signLabel(n.to)}）で書きました`;
    case 'analysis-key-far':
      return `${n.measure + 1}小節目からの分析用調性が ${keyLabel(n.key)}（調号8個以上）になりました`;
    case 'ledger-lines':
      if (auto) return `加線4本以上の音が${n.ids.length}個あります`;
      return `加線4本以上の音が${n.ids.length}個あります。オクターブを${n.dir === 'up' ? '下げられます（▼）' : '上げられます（▲）'}`;
    case 'range-out':
      return `設定の音域から${n.count}音はみ出しています`;
    case 'range-too-wide':
      return `フレーズの音域（${n.width}半音）が設定の音域（${n.range}半音）より広いので、${n.count}音はみ出しています`;
  }
}
const signLabel = (f: number) => (f === 0 ? '調号なし' : f > 0 ? `♯${f}` : `♭${-f}`);

/** 別名保存の名前の候補「元の名前（B♭）」。前に付けたキーの名前は付け替える */
export function copyTitle(title: string, key: KeyName): string {
  const base = title.replace(/（[A-G][♯♭𝄪𝄫]?m?）$/u, '').trimEnd();
  return `${base}（${keyLabel(key)}）`;
}

export interface CopyDeps {
  now?: () => Date;
  newId?: () => string;
  /** Phase 5 M1：習熟度を引き継ぐ（keep、既定）か初期化する（reset）か（FR-TR-03、AT-36） */
  mastery?: 'keep' | 'reset';
}

/**
 * 移調した楽譜で新しいフレーズを作って保存する（§4.3の別名保存）。
 * 音部記号は元のフレーズのまま。メタデータ・タグ・参考音源は写す。習熟度は deps.mastery で引き継ぐか初期化するか選ぶ（M1）。同期の記録は新しくする（保存すると送信待ちになり、同期される）
 */
export async function saveTransposedCopy(store: PhraseStore, src: Phrase, score: Score, title: string, deps: CopyDeps = {}): Promise<Phrase> {
  const t = (deps.now ?? (() => new Date()))().toISOString();
  const base = structuredClone(src);
  if (deps.mastery === 'reset') delete base.meta.mastery;
  const copy: Phrase = {
    ...base,
    id: (deps.newId ?? (() => crypto.randomUUID()))(),
    title: title.trim() || src.title,
    // 音部記号は元のまま（練習タブで低い音域をヘ音記号で見せていても、保存する記号は変えない）
    score: { ...structuredClone(score), clef: src.score.clef },
    createdAt: t,
    updatedAt: t,
    deleted: false,
    sync: newSyncInfo(),
  };
  return store.save(copy);
}
