// A3 小節の設定のテスト。POC-01のM03〜M05、AT-27〜29、弱起（AT-30の弱起の扱い）。
// 楽譜は「鳴る音の列」（タイでつながった片を1つにまとめたもの）で見比べる。
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import type { Command } from '../../../src/core/edit/commands';
import { toSounding } from '../../../src/core/edit/renotate';
import type { ApplyResult } from '../../../src/core/edit/types';
import { checkScore, parseScore } from '../../../src/core/model/check';
import type { Pitch, Score } from '../../../src/core/model/score';
import { METERS, measureLength, type Meter } from '../../../src/core/model/tick';
import { FIXTURE_NAMES, P, emptyScore, loadFixture } from './fixtures';

const name = (p?: Pitch) => (p ? p.step + ['bb', 'b', '', '#', '##'][p.alter + 2]! + p.octave : 'r');
/** 鳴る音の列。隣り合う休符は1つにまとめる */
const view = (s: Score) => {
  const out: { p?: Pitch; at: number; len: number }[] = [];
  for (const n of toSounding(s.events)) {
    const prev = out.at(-1);
    if (prev && !prev.p && !n.pitch && !n.fixed) prev.len += n.len;
    else out.push({ p: n.pitch, at: n.at, len: n.len });
  }
  return out.map((n) => `${name(n.p)} ${n.at} ${n.len}`);
};
const bars = (s: Score) => s.measures.map((m) => `${m.time}@${m.at}${m.pickup ? 'p' : ''}`);

function run(s: Score, c: Command): Extract<ApplyResult, { ok: true }> {
  const r = apply(s, c);
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  expect(checkScore(r.score)).toEqual([]);
  return r;
}
const go = (s: Score, ...cs: Command[]) => cs.reduce((x, c) => run(x, c).score, s);
const refused = (s: Score, c: Command, code: string) => {
  const r = apply(s, c);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.code).toBe(code);
};
const enter = (at: number, len: number, p: string | null): Command => ({
  type: 'note.enter', at, len, pitch: p ? P(p) : null, mode: 'overwrite',
});
const setTime = (index: number, time: Meter): Command => ({ type: 'measure.setTime', index, time });
const setKey = (index: number, fifths: number): Command => ({ type: 'measure.setKey', index, fifths });
const pickup = (len: number | null): Command => ({ type: 'score.setPickup', len });
const Q = 960;

describe('拍子を変える（AT-27・AT-28）', () => {
  it('M05 4/4×3 → 2小節目から3/4 → 3小節目から7/8。音の位置と長さは変わらず、小節線を引き直す', () => {
    // C4[0,4) D4[4,8) E4[8,10) F4[10,12)（単位は4分）
    let s = go(emptyScore('4/4', 3), enter(0, 4 * Q, 'C4'), enter(4 * Q, 4 * Q, 'D4'), enter(8 * Q, 2 * Q, 'E4'), enter(10 * Q, 2 * Q, 'F4'));
    s = go(s, setTime(1, '3/4'));
    expect(bars(s)).toEqual(['4/4@0', '3/4@3840', '3/4@6720', '3/4@9600']);
    s = go(s, setTime(2, '7/8'));
    expect(s.measures.map((m) => m.at).concat(13440)).toEqual([0, 3840, 6720, 10080, 13440]);
    expect(bars(s)).toEqual(['4/4@0', '3/4@3840', '7/8@6720', '7/8@10080']);
    expect(view(s)).toEqual(['C4 0 3840', 'D4 3840 3840', 'E4 7680 1920', 'F4 9600 1920', 'r 11520 1920']);
    // D4は3/4と7/8の小節線（6720）で、F4は7/8どうしの小節線（10080）でタイに分かれる
    const d4 = s.events.filter((e) => e.pitch?.step === 'D');
    expect(d4.map((e) => [e.at, e.len])).toEqual([[3840, 2880], [6720, 960]]);
    const f4 = s.events.filter((e) => e.pitch?.step === 'F');
    expect(f4[0]!.at).toBe(9600);
    expect(f4.at(-1)!.at + f4.at(-1)!.len).toBe(11520);
    expect(f4.some((e) => e.at === 10080 && e.tie?.stop)).toBe(true);
  });

  it('M03 全10種類の拍子に変えられる（空の楽譜は1小節のまま）', () => {
    for (const t of METERS) {
      const s = go(emptyScore('4/4', 1), setTime(0, t));
      expect(s.measures).toHaveLength(1);
      expect(s.measures[0]!.time).toBe(t);
      expect(s.measures[0]!.len).toBe(measureLength(t));
    }
  });

  it('4分4つを3/4にすると2小節になり、足りない分は休符', () => {
    const s = go(emptyScore('4/4', 1), ...['C4', 'D4', 'E4', 'F4'].map((p, i) => enter(i * Q, Q, p)), setTime(0, '3/4'));
    expect(bars(s)).toEqual(['3/4@0', '3/4@2880']);
    expect(view(s)).toEqual(['C4 0 960', 'D4 960 960', 'E4 1920 960', 'F4 2880 960', 'r 3840 1920']);
  });

  it('変えるのは次の拍子変更の前まで。後ろの小節・音・コード・調号は一緒にずれる', () => {
    let s = go(emptyScore('4/4', 2), setTime(1, '3/4'), enter(3840, Q, 'G4'));
    s = { ...s, keys: [{ measure: 0, fifths: 0 }, { measure: 1, fifths: 2 }] };
    s = { ...s, chords: [{ id: 'c1', at: 3840, root: { step: 'D', alter: 0 }, kind: 'minor-seventh' }] };
    s = go(s, enter(0, Q, 'C4'), setTime(0, '2/4'));
    expect(bars(s)).toEqual(['2/4@0', '3/4@1920']);
    expect(view(s)).toEqual(['C4 0 960', 'r 960 960', 'G4 1920 960', 'r 2880 1920']);
    expect(s.chords[0]!.at).toBe(1920);
    expect(s.keys).toEqual([{ measure: 0, fifths: 0 }, { measure: 1, fifths: 2 }]);
  });

  it('小節の数は減らさない（短い拍子にしても休みの小節は残る）', () => {
    const s = go(emptyScore('4/4', 4), enter(0, Q, 'C4'), setTime(0, '2/4'));
    expect(bars(s)).toEqual(['2/4@0', '2/4@1920', '2/4@3840', '2/4@5760']);
  });
  it('小節を増やすときは、音のない最後の休みを詰める（空の16小節は3/4にできる）', () => {
    const s = go(emptyScore('4/4', 16), setTime(0, '3/4'));
    expect(s.measures).toHaveLength(16);
  });

  it('同じ拍子なら何も変えない', () => {
    const s = emptyScore('4/4', 2);
    expect(run(s, setTime(0, '4/4')).score).toEqual(s);
  });

  it('通常16小節を超えるときは断る', () => {
    const s = go(emptyScore('4/4', 16), enter(15 * 3840, Q, 'C4'));
    refused(s, setTime(0, '3/4'), 'too-many-measures');
  });

  it('連符が新しい小節線をまたぐときは断る', () => {
    const s = go(emptyScore('4/4', 1), { type: 'tuplet.make', at: 1920, unit: Q, actual: 3, normal: 2 });
    refused(s, setTime(0, '3/4'), 'tuplet-bar');
  });

  it('弱起の小節から変えると、弱起の長さはそのまま', () => {
    const s = go(emptyScore('4/4', 2, Q), setTime(0, '3/4'));
    expect(bars(s)).toEqual(['3/4@0p', '3/4@960', '3/4@3840']);
    expect(s.measures[0]!.len).toBe(Q);
  });

  it('弱起が新しい拍子の1小節以上になるときは断る', () => {
    refused(go(emptyScore('4/4', 1, 3 * Q)), setTime(0, '2/4'), 'pickup-length');
  });

  it('連桁のまとめ方は、変えた小節では拍子の既定に戻る', () => {
    let s = go(emptyScore('7/8', 1), { type: 'measure.setBeams', index: 0, beams: [1440, 960, 960] });
    s = go(s, setTime(0, '4/4'));
    expect(s.measures[0]!.beams).toBeUndefined();
  });
});

describe('調号を変える（AT-29）', () => {
  it('その小節から次の調号まで。音高は変わらない', () => {
    const s0 = go(emptyScore('4/4', 3), enter(0, Q, 'F#4'), enter(3840, Q, 'F#4'));
    const s = go(s0, setKey(1, 1));
    expect(s.keys).toEqual([{ measure: 0, fifths: 0 }, { measure: 1, fifths: 1 }]);
    expect(view(s)).toEqual(view(s0));
  });
  it('前と同じ調になる区間は消す。曲頭は置き換える', () => {
    let s = go(emptyScore('4/4', 3), setKey(1, 2), setKey(2, 3));
    expect(s.keys.map((k) => k.measure)).toEqual([0, 1, 2]);
    s = go(s, setKey(2, 2));
    expect(s.keys).toEqual([{ measure: 0, fifths: 0 }, { measure: 1, fifths: 2 }]);
    s = go(s, setKey(0, 2));
    expect(s.keys).toEqual([{ measure: 0, fifths: 2 }]);
  });
  it('変えた区間の臨時記号の見た目（MuseScoreの印）は外して、新しい調で付け直す。注意の括弧は残す', () => {
    let s = go(emptyScore('4/4', 2), enter(0, Q, 'F#4'), enter(3840, Q, 'F#4'), enter(4800, Q, 'C#5'));
    s = {
      ...s,
      events: s.events.map((e) =>
        e.at === 0 || e.at === 3840 ? { ...e, acc: { value: 'sharp' } } : e.at === 4800 ? { ...e, acc: { value: 'sharp', parentheses: true } } : e,
      ),
    };
    s = go(s, setKey(1, 1));
    expect(s.events.find((e) => e.at === 0)!.acc).toEqual({ value: 'sharp' });
    expect(s.events.find((e) => e.at === 3840)!.acc).toBeUndefined();
    expect(s.events.find((e) => e.at === 4800)!.acc).toEqual({ value: 'sharp', parentheses: true });
  });
  it('ない小節は断る', () => refused(emptyScore('4/4', 1), setKey(3, 1), 'out-of-range'));
});

describe('連桁のまとめ方（設計文書§8の3）', () => {
  it('M04 7/8を2＋2＋3から3＋2＋2に変え、既定に戻す。音は変わらない', () => {
    const s0 = go(emptyScore('7/8', 1), ...['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4'].map((p, i) => enter(i * 480, 480, p)));
    const s = go(s0, { type: 'measure.setBeams', index: 0, beams: [1440, 960, 960] });
    expect(s.measures[0]!.beams).toEqual([1440, 960, 960]);
    expect(view(s)).toEqual(view(s0));
    const back = go(s, { type: 'measure.setBeams', index: 0, beams: null });
    expect(back.measures[0]!.beams).toBeUndefined();
  });
  it('既定と同じ並びは、既定に戻すのと同じ', () => {
    const s = go(emptyScore('7/8', 1), { type: 'measure.setBeams', index: 0, beams: [960, 960, 1440] });
    expect(s.measures[0]!.beams).toBeUndefined();
  });
  it('合計が小節の長さと合わなければ断る', () =>
    refused(emptyScore('7/8', 1), { type: 'measure.setBeams', index: 0, beams: [960, 960] }, 'beams-sum'));
});

describe('弱起', () => {
  it('付ける：曲頭に休みの小節が入り、後ろは全部ずれる。調号は曲頭のまま', () => {
    let s = go(emptyScore('4/4', 2), enter(0, Q, 'C4'));
    s = { ...s, keys: [{ measure: 0, fifths: 0 }, { measure: 1, fifths: -1 }] };
    s = go(s, pickup(Q));
    expect(bars(s)).toEqual(['4/4@0p', '4/4@960', '4/4@4800']);
    expect(view(s)).toEqual(['r 0 960', 'C4 960 960', 'r 1920 6720']);
    expect(s.keys).toEqual([{ measure: 0, fifths: 0 }, { measure: 2, fifths: -1 }]);
  });
  it('長くする：前に休みが足され、弱起の音は小節の後ろ側のまま', () => {
    const s = go(emptyScore('4/4', 1, Q), enter(0, Q, 'G4'), pickup(2 * Q));
    expect(view(s)).toEqual(['r 0 960', 'G4 960 960', 'r 1920 3840']);
    expect(s.measures[0]!.len).toBe(2 * Q);
  });
  it('短くする：前の休みだけなら縮められる。音にかかるなら断る', () => {
    const s = go(emptyScore('4/4', 1, 2 * Q), enter(Q, Q, 'G4'));
    expect(view(go(s, pickup(Q)))).toEqual(['G4 0 960', 'r 960 3840']);
    refused(go(emptyScore('4/4', 1, 2 * Q), enter(0, Q, 'G4')), pickup(Q), 'pickup-not-empty');
  });
  it('やめる：中が休みだけならやめられる。音があれば断る', () => {
    const s = go(emptyScore('4/4', 1, Q), pickup(null));
    expect(bars(s)).toEqual(['4/4@0']);
    refused(go(emptyScore('4/4', 1, Q), enter(0, Q, 'G4')), pickup(null), 'pickup-not-empty');
  });
  it('弱起は通常小節の数に入らない（16小節でも付けられる）', () => {
    const s = go(emptyScore('4/4', 16), pickup(Q));
    expect(s.measures).toHaveLength(17);
  });
  it('1小節以上の長さは断る', () => refused(emptyScore('4/4', 1), pickup(3840), 'pickup-length'));
});

describe('音部記号・分析用調性・基準キー', () => {
  it('音部記号は変えても音高はそのまま', () => {
    const s0 = go(emptyScore('4/4', 1), enter(0, Q, 'C3'));
    const s = go(s0, { type: 'score.setClef', clef: 'bass' });
    expect(s.clef).toBe('bass');
    expect(view(s)).toEqual(view(s0));
  });
  it('分析用調性の区間を置く・消す', () => {
    const F = { tonic: { step: 'F' as const, alter: 0 }, mode: 'major' as const };
    let s = go(emptyScore('4/4', 3), { type: 'measure.setAnalysisKey', index: 1, key: F });
    expect(s.analysisKeys).toEqual([{ measure: 1, key: F }]);
    s = go(s, { type: 'measure.setAnalysisKey', index: 1, key: null });
    expect(s.analysisKeys).toEqual([]);
  });
  it('基準キーを決める・やめる', () => {
    const Bb = { tonic: { step: 'B' as const, alter: -1 }, mode: 'major' as const };
    const s = go(emptyScore('4/4', 1), { type: 'score.setReferenceKey', key: Bb });
    expect(s.referenceKey).toEqual(Bb);
    expect(go(s, { type: 'score.setReferenceKey', key: null }).referenceKey).toBeNull();
  });
});

describe('POC-04の譜例で、拍子と調号を変えても音は消えない', () => {
  // 鳴る音（休符以外）の高さ・頭・長さの列。拍子を変えても、ずれた分を戻せば同じになる
  const pitched = (s: Score) => toSounding(s.events).filter((n) => n.pitch).map((n) => `${name(n.pitch)} ${n.at} ${n.len}`);
  for (const f of FIXTURE_NAMES) {
    it(`${f}：全部の拍子と調号に変える`, () => {
      const r0 = parseScore(loadFixture(f));
      if (!r0.ok) throw new Error('譜例が読めません');
      const s0 = r0.score;
      const allSame = s0.measures.every((m) => m.time === s0.measures[0]!.time);
      for (const t of METERS) {
        const r = apply(s0, setTime(0, t));
        if (!r.ok) {
          expect(['tuplet-bar', 'too-many-measures', 'pickup-length']).toContain(r.code);
          continue;
        }
        expect(checkScore(r.score)).toEqual([]);
        // 曲全体が1つの拍子なら、どの音も位置そのまま
        if (allSame) expect(pitched(r.score)).toEqual(pitched(s0));
        else expect(pitched(r.score)).toHaveLength(pitched(s0).length);
      }
      const k = run(s0, setKey(Math.min(1, s0.measures.length - 1), -3)).score;
      expect(pitched(k)).toEqual(pitched(s0));
    });
  }
});
