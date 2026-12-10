// Phase 5 R2：12キー練習の画面の芯（practice/twelve-play.ts）。
// 位置の表示（「4/12 E♭（2回目）」）、キーごとの楽譜（オクターブの手動・自動とヘ音記号の決まり）、
// 再生中の設定の変更の扱い、鳴っているセグメントを練習タブの状態（session.twelve）へ渡す仕組み。
import { describe, expect, it } from 'vitest';
import type { Player, PlayOptions } from '../../../src/audio/types';
import { parseScore } from '../../../src/core/model/check';
import type { Score } from '../../../src/core/model/score';
import { pitchesOf } from '../../../src/core/transpose/range';
import { midi, pc } from '../../../src/core/transpose/spell';
import { createPracticeSession } from '../../../src/practice/session';
import { DEFAULT_PRACTICE, DEFAULT_RANGE, DEFAULT_TWELVE, type PracticeSettings } from '../../../src/practice/settings';
import type { TwelveSegment } from '../../../src/practice/twelve';
import { bindTwelve, startTwelve, stopTwelve, twelveChange, twelveLabel, twelveScoreFor } from '../../../src/practice/twelve-play';
import { emptyScore, P } from '../core/fixtures';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

/** 4分音符を並べた楽譜（ハ長調、ト音記号） */
function line(pitches: string[]): Score {
  const bars = Math.ceil(pitches.length / 4);
  const s = emptyScore('4/4', bars);
  s.events = pitches.map((p, i) => ({ id: `n${i}`, at: i * 960, len: 960, pitch: P(p) }));
  for (let i = pitches.length; i < bars * 4; i++) s.events.push({ id: `r${i}`, at: i * 960, len: 960, rest: true });
  const r = parseScore(s);
  if (!r.ok) throw new Error(JSON.stringify(r.problems));
  return r.score;
}
const seg = (o: Partial<TwelveSegment>): TwelveSegment => ({
  index: 0,
  cycle: 0,
  keyIndex: 0,
  pc: 0,
  key: { tonic: { step: 'C', alter: 0 }, mode: 'major' },
  rep: 0,
  repeats: 1,
  countIn: 0,
  ...o,
});
const settings = (o: Partial<PracticeSettings> = {}): PracticeSettings => ({ ...structuredClone(DEFAULT_PRACTICE), ...o });
const twelve = (o: Partial<typeof DEFAULT_TWELVE> = {}) => ({ ...DEFAULT_TWELVE, enabled: true, ...o });

describe('位置の表示 twelveLabel', () => {
  it('「何番目/12 キー（何回目）」。反復が1回なら回数は出さない', () => {
    expect(twelveLabel(seg({ keyIndex: 3, key: { tonic: { step: 'E', alter: -1 }, mode: 'major' }, rep: 1, repeats: 2 }))).toBe('4/12 E♭（2回目）');
    expect(twelveLabel(seg({ keyIndex: 0, repeats: 1 }))).toBe('1/12 C');
    expect(twelveLabel(seg({ keyIndex: 11, key: { tonic: { step: 'F', alter: 1 }, mode: 'minor' }, repeats: 1 }))).toBe('12/12 F♯m');
  });
  it('「最初から繰り返す」の2巡目からは、何巡目かを前に付ける', () => {
    expect(twelveLabel(seg({ cycle: 1, keyIndex: 0, repeats: 2 }))).toBe('2巡目 1/12 C（1回目）');
  });
});

describe('キーごとの楽譜 twelveScoreFor', () => {
  const score = line(['C4', 'E4', 'G4', 'C5']);
  it('主音のキーへ移調する。基準キーと同じなら元の楽譜', () => {
    const f = twelveScoreFor(score, settings(), DEFAULT_RANGE);
    expect(f(0)).toBe(score);
    const g = f(7);
    expect(pc(pitchesOf(g)[0]!)).toBe(7);
    // 音符のidは変わらない（再生位置の表示がそのまま効く）
    expect(g.events.map((e) => e.id)).toEqual(score.events.map((e) => e.id));
  });
  it('オクターブが手動のときは、どのキーでも同じオクターブ数を足す', () => {
    const f0 = twelveScoreFor(score, settings(), DEFAULT_RANGE);
    const f1 = twelveScoreFor(score, settings({ transpose: { key: null, semitones: 0, octave: -1, octaveMode: 'manual' } }), DEFAULT_RANGE);
    for (const k of [2, 5, 9]) expect(midi(pitchesOf(f1(k))[0]!)).toBe(midi(pitchesOf(f0(k))[0]!) - 12);
  });
  it('一時移調のキー・半音は使わない（キーは12キーの並びが決める）', () => {
    const f = twelveScoreFor(score, settings({ transpose: { key: null, semitones: 3, octave: 0 } }), DEFAULT_RANGE);
    expect(f(0)).toBe(score);
  });
  it('オクターブが自動のときは、各キーで音域に収まる高さ。記号はキーごとに決まりどおり', () => {
    const f = twelveScoreFor(score, settings({ transpose: { key: null, semitones: 0, octave: 0, octaveMode: 'auto' } }), DEFAULT_RANGE);
    for (let k = 0; k < 12; k++) {
      const s = f(k);
      for (const p of pitchesOf(s)) {
        expect(midi(p)).toBeGreaterThanOrEqual(DEFAULT_RANGE.low);
        expect(midi(p)).toBeLessThanOrEqual(DEFAULT_RANGE.high);
      }
      // ヘ音記号の決まり（高さの真ん中が C4 より低ければヘ音）はキーごと（判断点3）
      const ms = pitchesOf(s).map(midi);
      expect(s.clef).toBe((Math.min(...ms) + Math.max(...ms)) / 2 < 60 ? 'bass' : 'treble');
    }
  });
  it('同じキーは1回だけ計算する', () => {
    const f = twelveScoreFor(score, settings(), DEFAULT_RANGE);
    expect(f(5)).toBe(f(5));
  });
});

describe('再生中の設定の変更 twelveChange', () => {
  const a = settings({ twelve: twelve() });
  it('反復・カウントイン・終わったらは鳴らしたまま次のキーから（live）', () => {
    expect(twelveChange(a, settings({ twelve: twelve({ repeat: 4 }) }))).toBe('live');
    expect(twelveChange(a, settings({ twelve: twelve({ countInEvery: 'key' }) }))).toBe('live');
    expect(twelveChange(a, settings({ twelve: twelve({ atEnd: 'loop' }) }))).toBe('live');
    expect(twelveChange(a, settings({ twelve: twelve(), countIn: 2 }))).toBe('live');
  });
  it('オン・オフ、順番、開始キー、任意の順、ループを変えたら止める', () => {
    expect(twelveChange(a, settings({ twelve: twelve({ enabled: false }) }))).toBe('stop');
    expect(twelveChange(a, settings({ twelve: twelve({ order: 'up' }) }))).toBe('stop');
    expect(twelveChange(a, settings({ twelve: twelve({ start: 3 }) }))).toBe('stop');
    expect(twelveChange(a, settings({ twelve: twelve({ custom: [1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }) }))).toBe('stop');
    expect(twelveChange(a, settings({ twelve: twelve(), loop: { kind: 'all' } }))).toBe('stop');
  });
  it('BPMなど12キーに関わらない変更は何もしない（再生の操作の側が伝える）', () => {
    expect(twelveChange(a, settings({ twelve: twelve(), bpm: 90 }))).toBe('none');
  });
});

/** onSegment を手で起こせる偽の Player */
function fakePlayer() {
  const listeners = new Set<(i: number | null) => void>();
  const plays: PlayOptions[] = [];
  const player: Player = {
    play: (_s, o) => {
      plays.push(o);
      return Promise.resolve();
    },
    stop: () => listeners.forEach((l) => l(null)),
    update: () => {},
    onPosition: () => () => {},
    onSession: () => () => {},
    onSegment: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { player, plays, emit: (i: number | null) => listeners.forEach((l) => l(i)) };
}

describe('鳴らす・今のキーを練習タブの状態へ渡す', () => {
  const score = line(['C4', 'E4', 'G4', 'C5']);
  it('鳴っているセグメントのキー・表示・楽譜を session.twelve に入れ、止まったら null に戻す', () => {
    const { player, plays, emit } = fakePlayer();
    const session = createPracticeSession(new MemoryStorage());
    session.getState().open('p1');
    const off = bindTwelve(player, session);
    const s = settings({ twelve: twelve({ order: 'up', repeat: 2 }) });
    let played: { score?: Score; options?: PlayOptions } | undefined;
    startTwelve((p) => {
      played = p;
      void player.play(p.score!, p.options!);
    }, score, s, DEFAULT_RANGE, { seed: 1, defer: () => {} });
    expect(played?.score).toBe(score);
    expect(plays[0]!.segments).toBeDefined();
    // 予定係が最初の3セグメントを作ったとする
    plays[0]!.segments!.at(2);
    emit(0);
    expect(session.getState().twelve).toMatchObject({ pc: 0, label: '1/12 C（1回目）' });
    expect(session.getState().twelve!.score).toBe(score);
    emit(2);
    const now = session.getState().twelve!;
    expect(now.pc).toBe(1);
    expect(now.label).toBe('2/12 D♭（1回目）');
    expect(pc(pitchesOf(now.score)[0]!)).toBe(1);
    emit(null);
    expect(session.getState().twelve).toBeNull();
    off();
  });
  it('12キーでない再生の onSegment（ループの何回目か）は無視する', () => {
    const { player, emit } = fakePlayer();
    const session = createPracticeSession(new MemoryStorage());
    session.getState().open('p1');
    const off = bindTwelve(player, session);
    stopTwelve();
    emit(0);
    emit(1);
    expect(session.getState().twelve).toBeNull();
    off();
  });
  it('練習タブを開き直すと twelve は null', () => {
    const session = createPracticeSession(new MemoryStorage());
    session.getState().open('p1');
    session.getState().setTwelve({ pc: 3, label: 'x', score: emptyScore() });
    session.getState().open('p1');
    expect(session.getState().twelve).toBeNull();
  });
});
