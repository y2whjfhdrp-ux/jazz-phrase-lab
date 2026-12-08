// 音の間隔の測定（Phase 3 P1、POC-06の段階B・Cと同じ考え方。基準：発音の間隔の誤差5 ms以内）。
// URLに「?audiocheck」を付けて開いたときだけ読み込む（ふだんは読み込まない）。自動テストが window.__jplAudioCheck を呼ぶ。
//   offline()  … 予定係（core/timeline/schedule.ts）の予定を、速回し（OfflineAudioContext）で音にして、発音の時刻を拾って比べる。
//                毎回同じ結果になるので、GitHubの自動テストで回す（判断点2）
//   realtime() … 本物のプレーヤー（TonePlayer）で実時間に鳴らし、出力を拾って比べる。途中でBPMを変える。
//                自動テストのマシンでは音の時計が不安定なので、手元のPCで1回だけ回す（判断点2）
// 音符も「測定用の短い音」で鳴らす（ピアノは音が重なって発音の時刻を拾いにくいため。POC-06と同じ）。
import { phraseForCheck } from './check-phrases';
import { Schedule, type PlanItem, type ScheduleOptions, type LiveChange } from '../core/timeline/schedule';
import { TonePlayer, ToneEngine, makeClicks, makeVoice, unlockAudio, type AudioEngine } from './player';
import type { PlayOptions } from './types';

export interface CheckResult {
  id: string;
  expected: number;
  detected: number;
  missing: number;
  extra: number;
  intervalP95Ms: number | null;
  intervalMaxMs: number | null;
  /** いちばんずれた間隔が何番目か（1なら1つ目と2つ目の間） */
  worstAt: number | null;
}

/** POC-06の発音の拾い方：しきい値を超えた所を発音とし、静かになる（4 ms）まで次を拾わない */
export function detectOnsets(data: Float32Array, sampleRate: number, { thr = 0.3, low = 0.02, quietMs = 4, relative = false } = {}) {
  let t = thr,
    l = low;
  if (relative) {
    let p = 0;
    for (let i = 0; i < data.length; i++) p = Math.max(p, Math.abs(data[i]!));
    t = p * thr;
    l = p * low;
  }
  const need = Math.round((sampleRate * quietMs) / 1000);
  const out: number[] = [];
  let armed = true,
    quiet = 0;
  for (let i = 0; i < data.length; i++) {
    const v = Math.abs(data[i]!);
    if (armed) {
      if (v > t) {
        out.push(i / sampleRate);
        armed = false;
        quiet = 0;
      }
    } else if (v < l) {
      if (++quiet >= need) armed = true;
    } else quiet = 0;
  }
  return out;
}

const pct = (arr: number[], p: number) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
};

/** 同じ時刻（1 ms以内）に重なる予定（音符とメトロノームなど）は、1つの発音として数える */
function uniqueTimes(items: { time: number }[]) {
  const t = items.map((i) => i.time).sort((a, b) => a - b);
  const out: number[] = [];
  for (const x of t) if (!out.length || x - out.at(-1)! > 0.001) out.push(x);
  return out;
}

function compare(id: string, actual: number[], expected: number[]): CheckResult {
  const n = Math.min(actual.length, expected.length);
  const errs: number[] = [];
  for (let i = 1; i < n; i++) errs.push(Math.abs(actual[i]! - actual[i - 1]! - (expected[i]! - expected[i - 1]!)) * 1000);
  const r = (x: number | null) => (x === null ? null : +x.toFixed(3));
  return {
    id,
    expected: expected.length,
    detected: actual.length,
    missing: Math.max(0, expected.length - actual.length),
    extra: Math.max(0, actual.length - expected.length),
    intervalP95Ms: r(pct(errs, 95)),
    intervalMaxMs: r(errs.length ? Math.max(...errs) : null),
    worstAt: errs.length ? errs.indexOf(Math.max(...errs)) + 1 : null,
  };
}

interface Case {
  id: string;
  options: ScheduleOptions;
  /** この時刻（秒、頭から）で変える */
  change?: { at: number; to: LiveChange };
}

const CASES: Case[] = [
  ...[40, 120, 320].flatMap((bpm) =>
    [null, 0.67].map((swing): Case => ({ id: `BPM${bpm} ${swing ? 'Swing67' : 'Even'}`, options: { bpm, swing, metronome: true, countIn: 1 } })),
  ),
  { id: 'ループ3回・区間', options: { bpm: 180, swing: 0.6, metronome: true, countIn: 2, loop: { from: 3840, to: 3840 * 3 }, passes: 3 } },
  { id: '途中でBPM 120→200', options: { bpm: 120, metronome: true, countIn: 1 }, change: { at: 2.9, to: { bpm: 200 } } },
  { id: '途中でSwing・メトロノームを変える', options: { bpm: 140, metronome: false }, change: { at: 1.1, to: { swing: 0.67, metronome: true } } },
  { id: '途中でループ区間を変える', options: { bpm: 160, loop: { from: 0, to: 3840 * 2 }, passes: 3 }, change: { at: 1, to: { loop: { from: 3840 * 2, to: 3840 * 4 } } } },
];

/** 予定係から予定を全部取り出す（途中の変更つき。プレーヤーと同じく0.2秒先まで取り出しながら進める） */
function planOf(c: Case, start: number): PlanItem[] {
  const s = new Schedule(phraseForCheck(), c.options, start);
  const out: PlanItem[] = [];
  let changed = false;
  for (let now = start; !s.finished; now += 0.025) {
    if (c.change && !changed && now - start >= c.change.at) {
      s.update(c.change.to);
      changed = true;
    }
    out.push(...s.take(now + 0.2));
  }
  return out;
}

/** 速回しで音にして測る（GitHubの自動テストで回す） */
export async function offline(): Promise<CheckResult[]> {
  const Tone = await import('tone');
  const results: CheckResult[] = [];
  for (const c of CASES) {
    const start = 0.1;
    const items = planOf(c, start);
    const end = Math.max(...items.map((i) => i.time + (i.dur ?? 0))) + 0.5;
    const buf = await Tone.Offline(
      ({ rawContext }) => {
        const gain = new Tone.Gain(1).toDestination();
        const voice = makeVoice(Tone, rawContext, gain, { buffers: {}, clicks: makeClicks(rawContext) }, { release: false, dynamics: false }, Math.random, 'test');
        for (const it of items) if (it.kind === 'note' || it.kind === 'grace') voice.note(it, it.time);
        else voice.click(it, it.time);
      },
      end,
      1,
      48000,
    );
    const data = buf.getChannelData(0);
    results.push(compare(c.id, detectOnsets(data, buf.sampleRate), uniqueTimes(items)));
  }
  return results;
}

/**
 * 実時間で鳴らして、出力を拾って測る（手元のPCで1回だけ）。
 * 出力は ScriptProcessor で音の時計の時刻つきで拾う（MediaRecorderの録音は頭が途切れて、時刻もそろわないため）
 */
export async function realtime(): Promise<CheckResult & { lateMaxMs: number }> {
  const ctx = unlockAudio();
  const proc = ctx.createScriptProcessor(1024, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  proc.connect(mute).connect(ctx.destination);
  const blocks: { at: number; data: Float32Array }[] = [];
  proc.onaudioprocess = (e) => blocks.push({ at: e.playbackTime, data: e.inputBuffer.getChannelData(0).slice() });
  const base = new ToneEngine({ sound: 'test', tap: proc });
  const handed: { time: number }[] = [];
  const engine: AudioEngine = {
    unlock: () => base.unlock(),
    prepare: (f) => base.prepare(f),
    now: () => base.now(),
    latency: () => base.latency(),
    open(tone) {
      const v = base.open(tone);
      return {
        note: (it, at) => (handed.push({ time: at }), v.note(it, at)),
        click: (it, at) => (handed.push({ time: at }), v.click(it, at)),
        stop: (at) => v.stop(at),
      };
    },
  };
  await engine.prepare();
  const player = new TonePlayer({ engine, passes: 2 });
  const ended = new Promise<void>((ok) => player.onSession((e) => e.kind === 'stop' && ok()));
  const options: PlayOptions = { bpm: 150, swing: 0.62, metronome: true, countIn: 1, loop: { from: 0, to: 3840 * 4 } };
  await player.play(phraseForCheck(), options);
  setTimeout(() => player.update({ bpm: 210 }), 3000);
  await ended;
  proc.disconnect();
  // 拾った出力をつなげる（先頭の時刻つき）
  const sr = ctx.sampleRate;
  const t0 = blocks[0]!.at;
  const all = new Float32Array(blocks.reduce((n, b) => n + b.data.length, 0));
  let o = 0;
  for (const b of blocks) {
    all.set(b.data, o);
    o += b.data.length;
  }
  const expected = uniqueTimes(handed);
  const onsets = detectOnsets(all, sr).map((t) => t0 + t);
  const res = compare(`実時間 BPM150→210 Swing62 ループ2回`, onsets, expected);
  // 予定の時刻からの遅れ（音の時計どうしで比べられる）
  const late = onsets.slice(0, expected.length).map((t, i) => Math.abs(t - expected[i]!) * 1000);
  return { ...res, lateMaxMs: +Math.max(...late).toFixed(3) };
}
