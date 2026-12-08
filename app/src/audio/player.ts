// 再生（S2の最小版）。POC-06 の audio.js の鳴らし方を、POC-14 で直した iPad の始め方つきで書き直した。
//
// iPad Safari の決まり（POC-14で実機で確かめた）：
//  - 音は「ボタンを押した直後」にしか始められない。何かを待つ（読み込み・await）と許可が切れる。
//    → play() の最初で、何も待たずに音の出口（AudioContext）を起こし、無音を1つ鳴らす。Tone.jsはその後で読み込んでつなぐ。
//  - 消音モード（横のスイッチ）では Web の音が鳴らない。
//    → navigator.audioSession.type = 'playback'（「音楽の再生」と伝える）。対応していない環境では何もしない。
// POC-06 から引き継ぐこと：MP3の頭の無音の切りそろえ、停止は10 msのフェード、タブが隠れたら止める、0.2秒先までだけ予約する。
import type { Score } from '../core/model/score';
import { TPQ } from '../core/model/tick';
import { buildTimeline, type TimedNote, type Timeline } from '../core/timeline/timeline';
import type { LiveOptions, PlayOptions, PlaySession, Player } from './types';

type ToneModule = typeof import('tone');

/** 22音（短3度おき）。POC-06 の音源（Salamander Grand Piano、CC BY 3.0。public/samples/CREDITS.md） */
export const SAMPLE_NAMES = ['A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4',
  'C5', 'Ds5', 'Fs5', 'A5', 'C6', 'Ds6', 'Fs6', 'A6', 'C7'] as const;
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as Record<string, number>;
const nameMidi = (n: string) => {
  const m = /^([A-G])(s?)(\d)$/.exec(n)!;
  return 12 * (Number(m[3]) + 1) + NOTE[m[1]!]! + (m[2] ? 1 : 0);
};
const LOOKAHEAD = 0.2;
const TICK_MS = 25;
const START_DELAY = 0.03;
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

export interface TonePlayerOptions {
  /** 音源のフォルダー（末尾に /） */
  samplesBase?: string;
  /** 準備の進み具合（画面に「音源を準備中…」を出す） */
  onLoading?: (done: number, all: number) => void;
  /** 再生が終わった・止めた */
  onStop?: (why: 'end' | 'stop') => void;
}

/** Tone.js のピアノで鳴らすプレーヤー */
export class TonePlayer implements Player {
  private Tone: ToneModule | null = null;
  private buffers: Record<number, AudioBuffer> | null = null;
  private loading: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private raf = 0;
  private session: { stop(at: number): void } | null = null;
  private listeners = new Set<(at: number | null) => void>();
  private sessionListeners = new Set<(e: PlaySession) => void>();
  /** 再生の通し番号。音源の準備を待つ間に停止・次の再生が来たら、古い方は鳴らさない */
  private gen = 0;
  /** 予約した音の数（テストで「鳴らす予定に入ったか」を見る） */
  scheduled = 0;

  constructor(private readonly opts: TonePlayerOptions = {}) {
    // POC-06：タブが隠れたら止める
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.playing) this.stop();
    });
  }

  get playing(): boolean {
    return this.timer !== null;
  }

  /** ボタンを押した流れの中で呼ぶこと（最初の行が同期で音の出口を起こす） */
  play(score: Score, options: PlayOptions): Promise<void> {
    const ctx = unlockAudio();
    this.stop();
    return this.start(ctx, score, options, ++this.gen);
  }

  private async prepare(ctx: AudioContext) {
    if (!this.loading)
      this.loading = (async () => {
        const Tone = await import('tone');
        Tone.setContext(ctx);
        this.buffers = await loadSamples(ctx, this.opts.samplesBase ?? `${import.meta.env.BASE_URL}samples/`, this.opts.onLoading);
        this.Tone = Tone;
      })().catch((e: unknown) => {
        this.loading = null;
        throw e;
      });
    await this.loading;
  }

  private async start(ctx: AudioContext, score: Score, options: PlayOptions, gen: number) {
    await this.prepare(ctx);
    if (gen !== this.gen) return;
    const Tone = this.Tone!;
    await Tone.start();
    // 待っている間に停止（または次の再生）が来ていたら、鳴らさない
    if (gen !== this.gen) return;
    const tl = buildTimeline(score, {
      bpm: options.bpm,
      loop: options.from ? { from: options.from, to: score.measures.at(-1)!.at + score.measures.at(-1)!.len } : null,
    });
    const session = this.makeSession(Tone);
    this.session = session;
    this.sessionListeners.forEach((l) => l({ kind: 'start', options }));
    const t0 = ctx.currentTime + START_DELAY;
    const queue = tl.notes.map((n) => ({ ...n, at: t0 + tl.musicStart + n.time }));
    let lastEnd = t0;
    const run = () => {
      const horizon = ctx.currentTime + LOOKAHEAD;
      while (queue.length && queue[0]!.at < horizon) {
        const it = queue.shift()!;
        session.note(it, it.at);
        this.scheduled++;
        lastEnd = Math.max(lastEnd, it.at + it.dur);
      }
      if (!queue.length && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
        const wait = Math.max(0, (lastEnd - ctx.currentTime) * 1000 + 300);
        setTimeout(() => {
          if (!this.playing && this.session === session) this.finish('end');
        }, wait);
      }
    };
    this.timer = setInterval(run, TICK_MS);
    run();
    this.followPosition(ctx, tl, t0);
  }

  private makeSession(Tone: ToneModule) {
    const gain = new Tone.Gain(1).toDestination();
    const sampler = new Tone.Sampler({ urls: this.buffers!, release: 0.15 }).connect(gain);
    return {
      note(item: TimedNote, time: number) {
        sampler.triggerAttackRelease(Tone.Frequency(item.midi, 'midi').toNote(), Math.max(0.01, item.dur), time, item.vel);
      },
      stop(at: number) {
        // 停止は10 msのフェード（プツッという音を防ぐ）
        gain.gain.cancelScheduledValues(at);
        gain.gain.setValueAtTime(1, at);
        gain.gain.linearRampToValueAtTime(0, at + STOP_FADE);
        setTimeout(() => {
          try {
            sampler.releaseAll();
            sampler.dispose();
            gain.dispose();
          } catch {
            /* もう片付いている */
          }
        }, (STOP_FADE + 0.3) * 1000);
      },
    };
  }

  /** 再生位置（Tick）を画面の描き替えに合わせて知らせる。S2はスウィングなしなので比例で戻す */
  private followPosition(ctx: AudioContext, tl: Timeline, t0: number) {
    cancelAnimationFrame(this.raf);
    const step = () => {
      if (!this.session) return;
      const sec = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) - t0 - tl.musicStart;
      const at = Math.min(tl.to, tl.from + Math.max(0, (sec / tl.qSec) * TPQ));
      this.listeners.forEach((l) => l(Math.round(at)));
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  private finish(why: 'end' | 'stop') {
    cancelAnimationFrame(this.raf);
    this.session = null;
    this.listeners.forEach((l) => l(null));
    // ループはP1で足す。それまでは1回だけ鳴らす
    this.sessionListeners.forEach((l) => l({ kind: 'stop', why, passes: 1 }));
    this.opts.onStop?.(why);
  }

  stop(): void {
    this.gen++;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.session && rawCtx) {
      this.session.stop(rawCtx.currentTime);
      this.finish('stop');
    }
  }

  /** 再生中の設定の変更（次の小節の頭から）。中身はP1。H0では何もしない */
  update(_options: Partial<LiveOptions>): void {}

  onSession(listener: (e: PlaySession) => void): () => void {
    this.sessionListeners.add(listener);
    return () => this.sessionListeners.delete(listener);
  }

  onPosition(listener: (at: number | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
