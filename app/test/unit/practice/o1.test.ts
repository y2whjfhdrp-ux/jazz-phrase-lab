// Phase 5 O1：音域の自動調整（設計§3、FR-TR-04の自動、AT-19・35）。
// 計算の部品 core/transpose/range.ts と、練習タブの楽譜を作る transposeView の自動のとき。
import { describe, expect, it } from 'vitest';
import { parseScore } from '../../../src/core/model/check';
import type { KeyName, Pitch, Score } from '../../../src/core/model/score';
import { chooseOctave, midiName, pitchesOf, spanOf, type RangeNotice } from '../../../src/core/transpose/range';
import { midi } from '../../../src/core/transpose/spell';
import { DEFAULT_RANGE, type TransposeSetting } from '../../../src/practice/settings';
import { NO_TRANSPOSE, noticeText, overwriteCommand, targetKeys, transposeView } from '../../../src/practice/transpose-view';
import { emptyScore, FIXTURE_NAMES, loadFixture, P } from '../core/fixtures';

const fixture = (name: (typeof FIXTURE_NAMES)[number]): Score => {
  const r = parseScore(loadFixture(name));
  if (!r.ok) throw new Error('譜例が読めません');
  return r.score;
};
/** 4分音符を並べた1小節〜の楽譜（ハ長調） */
function line(pitches: string[]): Score {
  const bars = Math.ceil(pitches.length / 4);
  const s = emptyScore('4/4', bars);
  s.events = pitches.map((p, i) => ({ id: `n${i}`, at: i * 960, len: 960, pitch: P(p) }));
  for (let i = pitches.length; i < bars * 4; i++) s.events.push({ id: `r${i}`, at: i * 960, len: 960, rest: true });
  const r = parseScore(s);
  if (!r.ok) throw new Error(JSON.stringify(r.problems));
  return r.score;
}
const auto = (t: Partial<TransposeSetting> = {}): TransposeSetting => ({ ...NO_TRANSPOSE, octaveMode: 'auto', ...t });
const midis = (s: Score) => pitchesOf(s).map(midi);

describe('音名（設定画面の選択肢）', () => {
  it('黒鍵は♭で書く。初期値の音域は E2〜B♭4', () => {
    expect(midiName(DEFAULT_RANGE.low)).toBe('E2');
    expect(midiName(DEFAULT_RANGE.high)).toBe('B♭4');
    expect(midiName(60)).toBe('C4');
    expect(midiName(21)).toBe('A0');
    expect(midiName(108)).toBe('C8');
  });
});

describe('オクターブの選び方 chooseOctave（§3）', () => {
  const R = { low: 40, high: 70 };
  it('収まる候補のうち、元の高さ（一番低い音と一番高い音の真ん中）に一番近いものを選ぶ', () => {
    // C5〜C6（72〜84）を元の高さのまま：1オクターブ下（60〜72）は B♭4 を超える、2オクターブ下（48〜60）が収まる
    expect(chooseOctave([72, 76, 79, 84], 78, R)).toMatchObject({ octave: -2, outside: 0, notices: [] });
    // もう収まっていれば動かさない
    expect(chooseOctave([48, 52, 55], 51.5, R)).toMatchObject({ octave: 0, notices: [] });
  });
  it('同じ近さなら低い方', () => {
    // 音域を鍵盤全体にして、どの候補も収まる場合を作る
    const wide = { low: 21, high: 108 };
    // 移調後の真ん中が 60、元の真ん中も 60：0 が一番近い
    expect(chooseOctave([54, 66], 60, wide).octave).toBe(0);
    // 移調後の真ん中が 66、元の真ん中が 60：0（差6）と −1（差6）が同じ近さ → 低い方の −1
    expect(chooseOctave([60, 72], 60, wide).octave).toBe(-1);
  });
  it('どれも収まらないときは、はみ出す半音の合計が一番少ないものを選び、はみ出す音の数を知らせる', () => {
    // 幅は音域より狭いが、オクターブ単位では収まらない：音域 60〜66、楽譜 C4 と F♯4（60・66）から半音上の 61・67
    const c = chooseOctave([61, 67], 64, { low: 60, high: 66 });
    expect(c.octave).toBe(0); // 0 なら 67 が1半音はみ出し、−1 なら 49・55 が大きくはみ出す
    expect(c.outside).toBe(1);
    expect(c.notices).toEqual<RangeNotice[]>([{ kind: 'range-out', count: 1 }]);
  });
  it('フレーズの幅が音域より広いときは「広い」と知らせる（旋律は変えない）', () => {
    const c = chooseOctave([40, 50, 75], 57.5, { low: 40, high: 70 });
    expect(c.notices).toEqual<RangeNotice[]>([{ kind: 'range-too-wide', width: 35, range: 30, count: 1 }]);
  });
  it('候補はオクターブ −2〜＋2（手動と同じ。上書きのコマンドもこの範囲）', () => {
    const c = chooseOctave([100, 101], 100.5, { low: 40, high: 41 });
    expect(c.octave).toBe(-2);
  });
  it('音がない（休符だけ）なら動かさない', () => {
    expect(chooseOctave([], 0, DEFAULT_RANGE)).toEqual({ octave: 0, outside: 0, notices: [] });
  });
});

describe('練習タブの楽譜（自動のとき、AT-19・35）', () => {
  it('手動なら今までどおり（オクターブは設定のまま）', () => {
    const s = line(['C5', 'E5', 'G5', 'C6']);
    const v = transposeView(s, { ...NO_TRANSPOSE, octave: 1 }, [], DEFAULT_RANGE);
    if (!v.ok) throw new Error(v.message);
    expect(v.octave).toBe(1);
    expect(v.auto).toBe(false);
  });

  it('自動：C5〜C6 のフレーズは E2〜B♭4 に収まる高さ（2オクターブ下）へ。正本は変えない', () => {
    const s = line(['C5', 'E5', 'G5', 'C6']);
    const before = structuredClone(s);
    const v = transposeView(s, auto(), [], DEFAULT_RANGE);
    if (!v.ok || !v.score) throw new Error('移調できません');
    expect(v.octave).toBe(-2);
    expect(v.auto).toBe(true);
    expect(midis(v.score)).toEqual([48, 52, 55, 60]);
    // 音域の知らせはない。C3〜C4 は C4 より低いのでヘ音記号で見せ、加線の知らせも出ない（2026-12-10 ヘ音記号の追加で変更）
    expect(v.score.clef).toBe('bass');
    expect(v.notices).toEqual([]);
    expect(s).toEqual(before);
  });

  it('自動：もう収まっていて移調もしないなら、楽譜を作らない（正本をそのまま見せる）', () => {
    const v = transposeView(line(['C3', 'E3', 'G3']), auto(), [], DEFAULT_RANGE);
    expect(v).toMatchObject({ ok: true, score: null, octave: 0 });
  });

  it('自動：手動のオクターブの値は使わない（切り替えて戻せば手動の値が残っている）', () => {
    const s = line(['C3', 'E3', 'G3']);
    const v = transposeView(s, auto({ octave: 2 }), [], DEFAULT_RANGE);
    expect(v).toMatchObject({ ok: true, score: null, octave: 0 });
  });

  it('自動：はみ出すときは知らせて、旋律は変えない', () => {
    const s = line(['C3', 'C6']); // 3オクターブ、音域（30半音）より広い
    const v = transposeView(s, auto(), [], DEFAULT_RANGE);
    if (!v.ok) throw new Error(v.message);
    expect(v.notices.map((n) => n.kind)).toContain('range-too-wide');
    const got = v.score ? midis(v.score) : midis(s);
    expect(got[1]! - got[0]!).toBe(36);
  });

  it('X01〜X05 を12キーすべてで：音程の関係が全部保たれ、収まるなら全部の音が音域の中', () => {
    for (const name of FIXTURE_NAMES) {
      const s = fixture(name);
      const orig = midis(s);
      if (!orig.length) continue;
      const mode = (s.referenceKey ?? { mode: 'major' as const }).mode;
      for (const key of targetKeys(mode as KeyName['mode'])) {
        const v = transposeView(s, auto({ key }), [], DEFAULT_RANGE);
        if (!v.ok) throw new Error(`${name} ${key.tonic.step}${key.tonic.alter}: ${v.message}`);
        const got = v.score ? midis(v.score) : orig;
        const shift = got[0]! - orig[0]!;
        expect(got.map((m, i) => m - orig[i]!), `${name}→${key.tonic.step}${key.tonic.alter}`).toEqual(orig.map(() => shift));
        expect(Math.abs(v.octave)).toBeLessThanOrEqual(2);
        const span = spanOf(got)!;
        const fits = span.low >= DEFAULT_RANGE.low && span.high <= DEFAULT_RANGE.high;
        if (!v.notices.some((n) => n.kind === 'range-out' || n.kind === 'range-too-wide')) expect(fits, `${name}→${key.tonic.step}${key.tonic.alter}`).toBe(true);
      }
    }
  });

  it('上書きは自動で選ばれたオクターブで書き換える', () => {
    const s = line(['C5', 'E5', 'G5', 'C6']);
    const v = transposeView(s, auto(), [], DEFAULT_RANGE);
    if (!v.ok) throw new Error(v.message);
    expect(overwriteCommand(s, auto(), [], v.octave)).toMatchObject({ type: 'score.transpose', octave: -2 });
  });

  it('自動のときの綴り直しは、選ばれたオクターブの楽譜の上で効く', () => {
    const s = line(['C5', 'E5', 'G5', 'C6']);
    const v = transposeView(s, auto(), [{ id: 'n1', pitch: { step: 'F', alter: -1, octave: 3 } as Pitch }], DEFAULT_RANGE);
    if (!v.ok || !v.score) throw new Error('移調できません');
    expect(v.score.events[1]!.pitch).toEqual({ step: 'F', alter: -1, octave: 3 });
  });
});

describe('知らせの文', () => {
  it('はみ出し・広すぎ', () => {
    expect(noticeText({ kind: 'range-out', count: 3 })).toBe('設定の音域から3音はみ出しています');
    expect(noticeText({ kind: 'range-too-wide', width: 35, range: 30, count: 2 })).toBe('フレーズの音域（35半音）が設定の音域（30半音）より広いので、2音はみ出しています');
  });
  it('自動のときの加線の知らせは、オクターブのボタンを案内しない', () => {
    expect(noticeText({ kind: 'ledger-lines', ids: ['a'], dir: 'up' }, true)).toBe('加線4本以上の音が1個あります');
    expect(noticeText({ kind: 'ledger-lines', ids: ['a'], dir: 'up' })).toContain('オクターブを下げられます');
  });
});
