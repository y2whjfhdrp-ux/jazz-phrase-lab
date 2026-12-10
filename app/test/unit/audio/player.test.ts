// @vitest-environment jsdom
// P1：再生の部品（audio/player.ts）を「予定を書き留めるだけの偽の音源」で確かめる（音は出さない）。
// AT-22：止める・タブが隠れる・次の再生が来たとき、予定が残らない（止めた後に鳴らす予定が渡らない）
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TonePlayer, shapeVelocity, type AudioEngine, type EngineVoice } from '../../../src/audio/player';
import type { PlanItem } from '../../../src/core/timeline/schedule';
import type { PlaySession } from '../../../src/audio/types';
import { TPQ } from '../../../src/core/model/tick';
import { phrase } from '../core/timeline-phrases';

const BARS = phrase(['4/4'], [
  ['C4 960', 'D4 960', 'E4 960', 'F4 960'],
  ['G4 960', 'A4 960', 'B4 960', 'C5 960'],
]);

interface Log {
  notes: { item: PlanItem; at: number; handed: number }[];
  clicks: { item: PlanItem; at: number }[];
  stops: number[];
  opened: number;
  unlocked: number;
}

/** 偽の音源：時計は自分で進める。渡された予定を書き留めるだけ */
function fakeEngine(prepareMs = 0) {
  let clock = 10;
  const log: Log = { notes: [], clicks: [], stops: [], opened: 0, unlocked: 0 };
  const engine: AudioEngine = {
    unlock: () => void log.unlocked++,
    prepare: () => new Promise((ok) => setTimeout(ok, prepareMs)),
    now: () => clock,
    latency: () => 0,
    open(): EngineVoice {
      log.opened++;
      return {
        note: (item, at) => log.notes.push({ item, at, handed: clock }),
        click: (item, at) => log.clicks.push({ item, at }),
        stop: (at) => log.stops.push(at),
      };
    },
  };
  const advance = async (sec: number) => {
    const steps = Math.round(sec / 0.025);
    for (let i = 0; i < steps; i++) {
      clock += 0.025;
      await vi.advanceTimersByTimeAsync(25);
    }
  };
  return { engine, log, advance, now: () => clock };
}

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame'] }));
afterEach(() => vi.useRealTimers());

describe('鳴らす・止める', () => {
  it('play の最初に音の出口を起こし、予定は0.2秒先までしか渡さない', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine });
    void p.play(BARS, { bpm: 120 });
    expect(f.log.unlocked).toBe(1); // 何も待たずに（iPadの決まり）
    await f.advance(1.0);
    expect(f.log.notes.length).toBeGreaterThan(0);
    for (const n of f.log.notes) expect(n.at - n.handed).toBeLessThanOrEqual(0.2 + 0.03 + 1e-9);
  });

  it('最後まで鳴ったら end を知らせ、回数は1', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine });
    const events: PlaySession[] = [];
    p.onSession((e) => events.push(e));
    void p.play(BARS, { bpm: 240 });
    await f.advance(4);
    expect(f.log.notes).toHaveLength(8);
    expect(events).toEqual([{ kind: 'start', options: { bpm: 240 } }, { kind: 'stop', why: 'end', passes: 1 }]);
    expect(p.playing).toBe(false);
  });

  it('AT-22：止めたら、それ以降は何も渡さず、音の出口をフェードで閉じる', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine });
    void p.play(BARS, { bpm: 120, loop: { from: 0, to: 8 * TPQ }, metronome: true });
    await f.advance(1);
    const handed = f.log.notes.length + f.log.clicks.length;
    const stopAt = f.now();
    p.stop();
    await f.advance(5);
    expect(f.log.notes.length + f.log.clicks.length).toBe(handed);
    expect(f.log.stops).toEqual([stopAt]);
    expect(p.playing).toBe(false);
  });

  it('AT-22：タブが隠れたら止める', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine });
    const events: PlaySession[] = [];
    p.onSession((e) => events.push(e));
    void p.play(BARS, { bpm: 120, loop: { from: 0, to: 4 * TPQ } });
    await f.advance(0.5);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    const n = f.log.notes.length;
    await f.advance(3);
    expect(f.log.notes.length).toBe(n);
    expect(events.at(-1)).toEqual({ kind: 'stop', why: 'stop', passes: 1 });
  });

  it('音源の準備中に止めたら、鳴らし始めない', async () => {
    const f = fakeEngine(500);
    const p = new TonePlayer({ engine: f.engine });
    void p.play(BARS, { bpm: 120 });
    await f.advance(0.1);
    p.stop();
    await f.advance(2);
    expect(f.log.notes).toHaveLength(0);
    expect(f.log.opened).toBe(0);
  });

  it('続けて play したら、前の再生の予定は残らない', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine });
    void p.play(BARS, { bpm: 120 });
    await f.advance(0.5);
    void p.play(BARS, { bpm: 60 });
    await f.advance(0.1);
    expect(f.log.stops).toHaveLength(1);
    const after = f.log.notes.filter((n) => n.handed > f.log.stops[0]!);
    // 新しい再生は BPM60：頭の C4 から（前の再生の続きの E4 などは来ない）
    expect(after[0]?.item.midi).toBe(60);
  });
});

describe('ループ・カウントイン・メトロノーム', () => {
  it('回数を決めたループは、その回数で end。passes を知らせる', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine, passes: 3 });
    const events: PlaySession[] = [];
    p.onSession((e) => events.push(e));
    void p.play(BARS, { bpm: 240, loop: { from: 4 * TPQ, to: 8 * TPQ }, countIn: 1, metronome: true });
    await f.advance(8);
    expect(f.log.notes.map((n) => n.item.midi)).toEqual([67, 69, 71, 72, 67, 69, 71, 72, 67, 69, 71, 72]);
    expect(f.log.clicks.filter((c) => c.item.kind === 'count')).toHaveLength(4);
    expect(f.log.clicks.filter((c) => c.item.kind === 'click')).toHaveLength(12);
    expect(events.at(-1)).toEqual({ kind: 'stop', why: 'end', passes: 3 });
  });
});

describe('再生中の変更（次の小節の頭から）', () => {
  it('update の BPM は次の小節から', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine });
    void p.play(BARS, { bpm: 120 });
    await f.advance(0.4);
    p.update({ bpm: 60 });
    await f.advance(8);
    const t = f.log.notes.map((n) => n.at);
    const d = t.slice(1).map((x, i) => +(x - t[i]!).toFixed(6));
    expect(d).toEqual([0.5, 0.5, 0.5, 0.5, 1, 1, 1]);
  });

  it('再生していなければ update は何もしない', () => {
    const p = new TonePlayer({ engine: fakeEngine().engine });
    expect(() => p.update({ bpm: 90 })).not.toThrow();
  });
});

describe('再生位置', () => {
  it('鳴っている所の Tick を知らせ、止めたら null', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine });
    const at: (number | null)[] = [];
    p.onPosition((x) => at.push(x));
    void p.play(BARS, { bpm: 120 });
    await f.advance(1.2);
    const last = at.filter((x): x is number => x !== null).at(-1)!;
    // 開始の0.03秒遅れを引いて約1.17秒＝2.3拍あたり
    expect(last).toBeGreaterThan(2 * TPQ);
    expect(last).toBeLessThan(2.5 * TPQ);
    p.stop();
    expect(at.at(-1)).toBeNull();
  });
});

describe('音色の手軽な直し：強弱の揺れ', () => {
  it('拍の頭は強め、ほかは弱めで、±2 dBに収まる。同じ種なら同じ結果', () => {
    const rnd = () => 0.999;
    const db = (a: number, b: number) => 20 * Math.log10(a / b);
    for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
      const on = shapeVelocity(0.6, true, () => r);
      const off = shapeVelocity(0.6, false, () => r);
      expect(Math.abs(db(on, 0.6))).toBeLessThanOrEqual(2 + 1e-9);
      expect(Math.abs(db(off, 0.6))).toBeLessThanOrEqual(2 + 1e-9);
      expect(on).toBeGreaterThan(off);
    }
    expect(shapeVelocity(0.6, true, rnd)).toBe(shapeVelocity(0.6, true, rnd));
  });
});

describe('音色の直しの既定（E5の聴き比べ、?tone）', () => {
  /** open に渡された音色の指定を書き留める偽の音源 */
  function toneLog() {
    const f = fakeEngine();
    const tones: unknown[] = [];
    const open = f.engine.open.bind(f.engine);
    f.engine.open = (tone) => {
      tones.push(tone);
      return open(tone);
    };
    return { f, tones };
  }
  it('プレーヤーの既定（tone）を使い、再生の指定に tone があればそちらが勝つ', async () => {
    const { f, tones } = toneLog();
    const p = new TonePlayer({ engine: f.engine, tone: { release: true, dynamics: false } });
    void p.play(BARS, { bpm: 120 });
    await f.advance(0.1);
    p.stop();
    void p.play(BARS, { bpm: 120, tone: { dynamics: true } });
    await f.advance(0.1);
    p.stop();
    expect(tones).toEqual([
      { release: true, dynamics: false },
      { release: false, dynamics: true },
    ]);
  });
  it('どちらも無ければ、どちらもなし', async () => {
    const { f, tones } = toneLog();
    const p = new TonePlayer({ engine: f.engine });
    void p.play(BARS, { bpm: 120 });
    await f.advance(0.1);
    expect(tones).toEqual([{ release: false, dynamics: false }]);
  });
});

describe('12キー練習（Phase 5 R1：セグメントの列）', () => {
  /** 2キー（C・F）×1回。120 BPM では1キー4秒 */
  const twoKeys = (log: number[] = []) => {
    const up5 = { ...BARS, events: BARS.events.map((e) => (e.pitch ? { ...e, pitch: { ...e.pitch, alter: e.pitch.alter + 5 } } : e)) };
    const list = [BARS, up5];
    return {
      at: (i: number) => {
        log.push(i);
        return list[i] ? { score: list[i]!, countIn: 0 as const, joinNext: false } : null;
      },
      disposed: 0,
      dispose() {
        this.disposed++;
      },
    };
  };

  it('2つのキーを途切れずに鳴らし、セグメントが変わるたび・止まったときに知らせる', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine });
    const segs: (number | null)[] = [];
    const events: PlaySession[] = [];
    p.onSegment((i) => segs.push(i));
    p.onSession((e) => events.push(e));
    const src = twoKeys();
    void p.play(BARS, { bpm: 120, segments: src });
    await f.advance(10);
    expect(f.log.notes.map((n) => n.item.midi)).toEqual([60, 62, 64, 65, 67, 69, 71, 72, 65, 67, 69, 70, 72, 74, 76, 77]);
    const t = f.log.notes.map((n) => n.at);
    expect(t[8]! - t[7]!).toBeCloseTo(0.5, 6); // キーの切れ目も四分1つ分（途切れない）
    expect(segs).toEqual([0, 1, null]);
    expect(events.at(-1)).toEqual({ kind: 'stop', why: 'end', passes: 2 });
    expect(src.disposed).toBe(1);
  });

  it('止めたら、次のセグメントを受け取らず、片付けを頼む', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine });
    const asked: number[] = [];
    const segs: (number | null)[] = [];
    p.onSegment((i) => segs.push(i));
    const src = twoKeys(asked);
    void p.play(BARS, { bpm: 120, segments: src });
    await f.advance(2);
    p.stop();
    await f.advance(6);
    expect(asked).toEqual([0]);
    expect(segs).toEqual([0, null]);
    expect(src.disposed).toBe(1);
  });

  it('ふだんの再生でも、ループの回が変わると知らせる', async () => {
    const f = fakeEngine();
    const p = new TonePlayer({ engine: f.engine, passes: 2 });
    const segs: (number | null)[] = [];
    p.onSegment((i) => segs.push(i));
    void p.play(BARS, { bpm: 240, loop: { from: 0, to: 8 * TPQ } });
    await f.advance(6);
    expect(segs).toEqual([0, 1, null]);
  });
});
