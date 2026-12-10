// 再生（S2の最小版）。POC-06 の audio.js の鳴らし方を、POC-14 で直した iPad の始め方つきで書き直した。
//
// iPad Safari の決まり（POC-14で実機で確かめた）：
//  - 音は「ボタンを押した直後」にしか始められない。何かを待つ（読み込み・await）と許可が切れる。
//    → play() の最初で、何も待たずに音の出口（AudioContext）を起こし、無音を1つ鳴らす。Tone.jsはその後で読み込んでつなぐ。
//  - 消音モード（横のスイッチ）では Web の音が鳴らない。
//    → navigator.audioSession.type = 'playback'（「音楽の再生」と伝える）。対応していない環境では何もしない。
// POC-06 から引き継ぐこと：MP3の頭の無音の切りそろえ、停止は10 msのフェード、タブが隠れたら止める、0.2秒先までだけ予約する。
//
// P1（Phase 3設計§3）：「いつ何を鳴らすか」は core/timeline/schedule.ts（小節ごとに予定を作る係）が決め、
// ここは0.2秒先までの予定を音源に渡すだけにした。音源（AudioEngine）は差し替えられる：
// ふだんは Tone.js のピアノ（ToneEngine）、テストでは「予定を書き留めるだけの偽の音源」。
import type { Score } from '../core/model/score';
import { Schedule, type PlanItem } from '../core/timeline/schedule';
import type { LiveOptions, PlayOptions, PlaySession, Player, ToneOptions } from './types';

type ToneModule = typeof import('tone');

/** 22音（短3度おき）。POC-06 の音源（Salamander Grand Piano、CC BY 3.0。public/samples/CREDITS.md） */
export const SAMPLE_NAMES = ['A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4',
  'C5', 'Ds5', 'Fs5', 'A5', 'C6', 'Ds6', 'Fs6', 'A6', 'C7'] as const;
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as Record<string, number>;
const nameMidi = (n: string) => {
  const m = /^([A-G])(s?)(\d)$/.exec(n)!;
  return 12 * (Number(m[3]) + 1) + NOTE[m[1]!]! + (m[2] ? 1 : 0);
};
export const LOOKAHEAD = 0.2;
const TICK_MS = 25;
export const START_DELAY = 0.03;
const STOP_FADE = 0.01;

interface AudioSessionNavigator {
  audioSession?: { type: string };
}

let rawCtx: AudioContext | null = null;

/**
 * 押した瞬間に呼ぶ（同期。awaitの前）。音の出口を作って起こし、無音を1つ鳴らす。
 * 2回目以降も呼んでよい（止まっていれば起こし直す）。
 */
export function unlockAudio(): AudioContext {
  try {
    const nav = navigator as Navigator & AudioSessionNavigator;
    if (nav.audioSession) nav.audioSession.type = 'playback'; // 消音モードでも鳴らす
  } catch {
    /* 古いSafari */
  }
  if (!rawCtx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    rawCtx = new Ctor();
  }
  if (rawCtx.state !== 'running') void rawCtx.resume();
  const src = rawCtx.createBufferSource();
  src.buffer = rawCtx.createBuffer(1, 1, rawCtx.sampleRate);
  src.connect(rawCtx.destination);
  src.start(0);
  return rawCtx;
}

/** §3.9：MP3の頭に残る無音を切りそろえる（ピークの−20 dBに届く所の5 ms前から） */
export function trimHead(buf: AudioBuffer, ctx: BaseAudioContext): AudioBuffer {
  const d = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]!));
  const thr = peak * 0.1;
  let i = 0;
  while (i < d.length && Math.abs(d[i]!) < thr) i++;
  const start = Math.max(0, i - Math.round(buf.sampleRate * 0.005));
  const out = ctx.createBuffer(buf.numberOfChannels, buf.length - start, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(start), c);
  return out;
}

async function loadSamples(ctx: AudioContext, base: string, onProgress?: (done: number, all: number) => void) {
  const buffers: Record<number, AudioBuffer> = {};
  let done = 0;
  await Promise.all(
    SAMPLE_NAMES.map(async (name) => {
      const res = await fetch(`${base}${name}.mp3`);
      if (!res.ok) throw new Error(`音源 ${name}.mp3 を読み込めません（${res.status}）`);
      const ab = await res.arrayBuffer();
      // 古いSafariのために、コールバックの形で呼ぶ
      const decoded = await new Promise<AudioBuffer>((ok, ng) => ctx.decodeAudioData(ab, ok, ng));
      buffers[nameMidi(name)] = trimHead(decoded, ctx);
      onProgress?.(++done, SAMPLE_NAMES.length);
    }),
  );
  return buffers;
}

/** 音源の差し替え口（P1）。ふだんは ToneEngine、テストでは偽の音源 */
export interface AudioEngine {
  /** 押した瞬間に呼ぶ（同期。iPadの決まり） */
  unlock(): void;
  /** 音源の読み込み（2回目からはすぐ終わる） */
  prepare(onLoading?: (done: number, all: number) => void): Promise<void>;
  /** 音の時計（秒） */
  now(): number;
  /** いま鳴らした音が耳に届くまでの遅れ（秒） */
  latency(): number;
  /** 1回の再生の出口を開く（止めるときは stop でまとめて消す） */
  open(tone: ToneOptions): EngineVoice;
}
export interface EngineVoice {
  note(item: PlanItem, at: number): void;
  click(item: PlanItem, at: number): void;
  stop(at: number): void;
}

/** 音色の直し「余韻」：音の終わりで急に消さず、これだけかけて消す（秒）。なしのときはPOC-06の0.15秒 */
export const RELEASE = { off: 0.15, on: 0.5 } as const;

/**
 * 音色の直し「強弱の揺れ」（設計§3.4）：拍の頭は＋1 dB、ほかは−1 dB、そこに±1 dBの揺れ。合わせて±2 dB以内。
 * rnd は 0〜1 の数を返す関数（テストで結果を決められるように）
 */
export function shapeVelocity(vel: number, onBeat: boolean, rnd: () => number): number {
  const db = (onBeat ? 1 : -1) + (rnd() * 2 - 1);
  return Math.min(1, vel * 10 ** (db / 20));
}

/** 種から決まる 0〜1 の数（mulberry32） */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** メトロノームの短い音（POC-06：強 1600 Hz・弱 1000 Hz、40 ms）と、測定用の短い音（12 ms、最初から最大の大きさ） */
export function makeClicks(ctx: BaseAudioContext) {
  const mk = (freq: number, ms: number, decay: number, amp: number) => {
    const n = Math.round((ctx.sampleRate * ms) / 1000);
    const b = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const t = i / ctx.sampleRate;
      d[i] = amp * Math.cos(2 * Math.PI * freq * t) * Math.exp(-t / decay);
    }
    return b;
  };
  return { strong: mk(1600, 40, 0.008, 0.9), weak: mk(1000, 40, 0.006, 0.7), test: mk(1000, 12, 0.0015, 0.8) };
}

/** Tone.js のピアノ（Salamander）で鳴らす音源 */
export class ToneEngine implements AudioEngine {
  private Tone: ToneModule | null = null;
  private buffers: Record<number, AudioBuffer> | null = null;
  private clicks: ReturnType<typeof makeClicks> | null = null;
  private loading: Promise<void> | null = null;
  private seed = 1;

  constructor(private readonly opts: { samplesBase?: string; sound?: 'piano' | 'test'; tap?: AudioNode } = {}) {}

  /** 読み込んだ音源（測定用のオフライン描画で使う） */
  get bank() {
    return this.buffers && this.clicks ? { buffers: this.buffers, clicks: this.clicks } : null;
  }

  unlock(): void {
    unlockAudio();
  }

  now(): number {
    return rawCtx?.currentTime ?? 0;
  }

  latency(): number {
    return rawCtx ? rawCtx.outputLatency || rawCtx.baseLatency || 0 : 0;
  }

  async prepare(onLoading?: (done: number, all: number) => void): Promise<void> {
    const ctx = rawCtx ?? unlockAudio();
    if (!this.loading)
      this.loading = (async () => {
        const Tone = await import('tone');
        Tone.setContext(ctx);
        this.buffers = await loadSamples(ctx, this.opts.samplesBase ?? `${import.meta.env.BASE_URL}samples/`, onLoading);
        this.clicks = makeClicks(ctx);
        this.Tone = Tone;
      })().catch((e: unknown) => {
        this.loading = null;
        throw e;
      });
    await this.loading;
    await this.Tone!.start();
  }

  open(tone: ToneOptions): EngineVoice {
    const Tone = this.Tone!;
    const gain = new Tone.Gain(1).toDestination();
    if (this.opts.tap) Tone.connect(gain, this.opts.tap);
    return makeVoice(Tone, rawCtx!, gain, { buffers: this.buffers!, clicks: this.clicks! }, tone, seeded(this.seed++), this.opts.sound ?? 'piano');
  }
}

/**
 * 1回の再生の出口（ToneEngine と、測定用のオフライン描画 audio/check.ts で同じものを使う）。
 * sound：'piano' がふだん。'test' は測定用（音符も短い音にして、発音の時刻を正確に拾えるようにする。POC-06と同じ）
 */
export function makeVoice(
  Tone: ToneModule,
  raw: BaseAudioContext,
  gain: InstanceType<ToneModule['Gain']>,
  bank: { buffers: Record<number, AudioBuffer>; clicks: ReturnType<typeof makeClicks> },
  tone: ToneOptions,
  rnd: () => number,
  sound: 'piano' | 'test' = 'piano',
): EngineVoice {
  const sampler =
    sound === 'piano'
      ? new Tone.Sampler({ urls: bank.buffers, release: tone.release ? RELEASE.on : RELEASE.off, context: gain.context }).connect(gain)
      : null;
  const playBuf = (buf: AudioBuffer, time: number, vel: number) => {
    const src = raw.createBufferSource();
    src.buffer = buf;
    const g = raw.createGain();
    g.gain.value = vel;
    src.connect(g);
    Tone.connect(g, gain);
    src.start(time);
  };
  return {
    note(item, time) {
      const vel = tone.dynamics ? shapeVelocity(item.vel ?? 0.6, !!item.onBeat, rnd) : (item.vel ?? 0.6);
      if (sampler) sampler.triggerAttackRelease(Tone.Frequency(item.midi!, 'midi').toNote(), Math.max(0.01, item.dur ?? 0.01), time, vel);
      else playBuf(bank.clicks.test, time, vel / 0.6);
    },
    click(item, time) {
      playBuf(item.strong ? bank.clicks.strong : bank.clicks.weak, time, item.strong ? 0.9 : 0.6);
    },
    stop(at) {
      // 停止は10 msのフェード（プツッという音を防ぐ）
      gain.gain.cancelScheduledValues(at);
      gain.gain.setValueAtTime(1, at);
      gain.gain.linearRampToValueAtTime(0, at + STOP_FADE);
      setTimeout(() => {
        try {
          sampler?.releaseAll();
          sampler?.dispose();
          gain.dispose();
        } catch {
          /* もう片付いている */
        }
      }, (STOP_FADE + 0.3) * 1000);
    },
  };
}

export interface TonePlayerOptions {
  /** 音源のフォルダー（末尾に /） */
  samplesBase?: string;
  /** 音源の差し替え（テスト）。省略なら Tone.js のピアノ */
  engine?: AudioEngine;
  /** ループの回数の上限（テスト・測定用）。省略なら止めるまで */
  passes?: number;
  /** 準備の進み具合（画面に「音源を準備中…」を出す） */
  onLoading?: (done: number, all: number) => void;
  /** 再生が終わった・止めた */
  onStop?: (why: 'end' | 'stop') => void;
  /** ボタンを押してから最初の音が耳に届くまで（ms）。?perf の「再生開始」（NFR-P07 0.3秒以内） */
  onFirstSound?: (ms: number) => void;
  /** 音色の直しの既定（E5、?tone）。再生の指定（PlayOptions.tone）があればそちらを使う */
  tone?: Partial<ToneOptions>;
}

const frame = (f: () => void): number =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : (setTimeout(f, 16) as unknown as number);
const cancelFrame = (id: number) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id));

/** ピアノで鳴らすプレーヤー */
export class TonePlayer implements Player {
  private readonly engine: AudioEngine;
  private timer: ReturnType<typeof setInterval> | null = null;
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private raf = 0;
  private voice: EngineVoice | null = null;
  private schedule: Schedule | null = null;
  private listeners = new Set<(at: number | null) => void>();
  private sessionListeners = new Set<(e: PlaySession) => void>();
  private segmentListeners = new Set<(index: number | null) => void>();
  private lastSegment: number | null = null;
  private segments: PlayOptions['segments'] | null = null;
  /** 再生の通し番号。音源の準備を待つ間に停止・次の再生が来たら、古い方は鳴らさない */
  private gen = 0;
  /** 予約した音の数（テストで「鳴らす予定に入ったか」を見る） */
  scheduled = 0;

  constructor(private readonly opts: TonePlayerOptions = {}) {
    this.engine = opts.engine ?? new ToneEngine(opts.samplesBase !== undefined ? { samplesBase: opts.samplesBase } : {});
    // POC-06：タブが隠れたら止める（AT-22）
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.playing) this.stop();
      });
  }

  /** 鳴っている（音源の準備中は含まない） */
  get playing(): boolean {
    return this.voice !== null;
  }

  /** ボタンを押した流れの中で呼ぶこと（最初の行が同期で音の出口を起こす） */
  play(score: Score, options: PlayOptions): Promise<void> {
    const pressed = performance.now();
    this.engine.unlock();
    this.stop();
    return this.start(score, options, ++this.gen, pressed);
  }

  private async start(score: Score, options: PlayOptions, gen: number, pressed: number) {
    await this.engine.prepare(this.opts.onLoading);
    // 待っている間に停止（または次の再生）が来ていたら、鳴らさない
    if (gen !== this.gen) return;
    const schedule = new Schedule(
      score,
      {
        bpm: options.bpm,
        swing: options.swing ?? null,
        metronome: !!options.metronome,
        countIn: options.countIn ?? 0,
        ...(options.from !== undefined ? { from: options.from } : {}),
        loop: options.loop ?? null,
        ...(this.opts.passes !== undefined ? { passes: this.opts.passes } : {}),
        ...(options.segments ? { segments: options.segments } : {}),
      },
      this.engine.now() + START_DELAY,
    );
    const tone = options.tone ?? this.opts.tone;
    const voice = this.engine.open({ release: !!tone?.release, dynamics: !!tone?.dynamics });
    this.schedule = schedule;
    this.voice = voice;
    this.segments = options.segments ?? null;
    this.sessionListeners.forEach((l) => l({ kind: 'start', options }));
    let first = true;
    const run = () => {
      for (const it of schedule.take(this.engine.now() + LOOKAHEAD)) {
        if (first) {
          first = false;
          this.opts.onFirstSound?.(performance.now() - pressed + (it.time - this.engine.now() + this.engine.latency()) * 1000);
        }
        if (it.kind === 'note' || it.kind === 'grace') voice.note(it, it.time);
        else voice.click(it, it.time);
        this.scheduled++;
      }
      if (schedule.finished && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
        const wait = Math.max(0, (schedule.end - this.engine.now()) * 1000 + 300);
        this.endTimer = setTimeout(() => {
          this.endTimer = null;
          if (this.schedule === schedule) this.finish('end');
        }, wait);
      }
    };
    this.timer = setInterval(run, TICK_MS);
    run();
    this.followPosition(schedule);
  }

  /** 再生位置（Tick）を画面の描き替えに合わせて知らせる（スウィング・途中の変更込み） */
  private followPosition(schedule: Schedule) {
    cancelFrame(this.raf);
    const step = () => {
      if (this.schedule !== schedule) return;
      const heard = this.engine.now() - this.engine.latency();
      // セグメントが変わったら先に知らせる（画面が楽譜を切り替えてから、位置を描けるように）
      const segment = schedule.segmentAt(heard);
      if (segment !== null && segment !== this.lastSegment) {
        this.lastSegment = segment;
        this.segmentListeners.forEach((l) => l(segment));
      }
      const at = schedule.positionAt(heard);
      if (at !== null) this.listeners.forEach((l) => l(Math.round(at)));
      this.raf = frame(step);
    };
    this.raf = frame(step);
  }

  private finish(why: 'end' | 'stop') {
    cancelFrame(this.raf);
    const passes = this.schedule?.passes ?? 0;
    this.segments?.dispose?.();
    this.segments = null;
    this.schedule = null;
    this.voice = null;
    this.listeners.forEach((l) => l(null));
    if (this.lastSegment !== null) {
      this.lastSegment = null;
      this.segmentListeners.forEach((l) => l(null));
    }
    this.sessionListeners.forEach((l) => l({ kind: 'stop', why, passes }));
    this.opts.onStop?.(why);
  }

  stop(): void {
    this.gen++;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.endTimer) {
      clearTimeout(this.endTimer);
      this.endTimer = null;
    }
    if (this.voice) {
      this.voice.stop(this.engine.now());
      this.finish('stop');
    }
  }

  /** 再生中の設定の変更。BPM・Swing・メトロノームは次の小節の頭から、ループ区間は次の繰り返しから（判断点5） */
  update(options: Partial<LiveOptions>): void {
    this.schedule?.update(options);
  }

  onSession(listener: (e: PlaySession) => void): () => void {
    this.sessionListeners.add(listener);
    return () => this.sessionListeners.delete(listener);
  }

  onSegment(listener: (index: number | null) => void): () => void {
    this.segmentListeners.add(listener);
    return () => this.segmentListeners.delete(listener);
  }

  onPosition(listener: (at: number | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
