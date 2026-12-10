// 小節ごとに「鳴らす予定」を作る係（Phase 3 P1、設計§3.1・判断点5）。音は出さない「芯」の部品。
//
// 時間の計算そのものは buildTimeline（POC-06の移植、1,989点で照合済み）に任せ、ここでは
//  - カウントイン → 1小節ずつ → ループなら頭に戻る、の順に予定を並べる
//  - 再生中の変更（BPM・Swing・メトロノーム）は、まだ作っていない次の小節から使う
//  - ループ区間の変更は、次の繰り返しから使う
// だけをする。プレーヤー（audio/player.ts）は take() で「この時刻までに鳴らすもの」を受け取って鳴らすだけ。
//
// 小節は「頭の時刻が、取り出す時刻（いま＋0.2秒）より前になった」ときに作る。
// そのため、次の小節の頭の0.2秒以内に変えたときは、その次の小節からになる。
// 小節をまたいで伸びる音は、鳴り始めた小節の速さのまま鳴らす（判断点1）。
//
// Phase 5 R1：「セグメントの列」（12キー練習の各キー・各反復）も同じ係で鳴らす。セグメントごとに楽譜（移調したもの）と
// カウントインの有無が違うだけで、1回分の鳴らし方はループの1回と同じ。前のセグメントの最後の小節の次の小節の頭で、
// 次のセグメントが途切れずに始まる（カウントインがあれば、その分だけ後ろ）。弱起の小節はループと同じく、そのまま足す。
// 次のセグメントの楽譜は、そのセグメントの最初の小節を作るとき（鳴る約0.2秒前）に初めて受け取る。
// 移調の先回りは渡す側（practice/twelve.ts）が受け持つ。
import type { Score } from '../model/score';
import { measureLength } from '../model/tick';
import { beatTicks, buildTimeline, type TimedClick, type TimedNote, type Timeline } from './timeline';

export interface ScheduleRange {
  from: number;
  to: number;
}

/** テストで「わざと壊す」ための切り替え（感度検査） */
export type ScheduleMutant = 'applyNow' | 'loopNow' | 'barDrift';

export interface ScheduleOptions {
  bpm: number;
  /** null・省略ならEven */
  swing?: number | null;
  metronome?: boolean;
  countIn?: 0 | 1 | 2;
  /** 最初の1回だけ、ここから始める（Tick） */
  from?: number;
  /** ループ区間（Tick）。null・省略なら1回で終わる */
  loop?: ScheduleRange | null;
  /** 鳴らす回数の上限（ループのとき）。省略なら止めるまで。ループでなければ1回で終わる（途中でループにすれば続く） */
  passes?: number;
  /**
   * セグメントの列（Phase 5 R1）。あるときは score の代わりに各セグメントの楽譜を鳴らし、countIn・from・passes は使わない。
   * loop は「各セグメントで鳴らす範囲」になる（省略なら全体）
   */
  segments?: SegmentSource;
  mutate?: readonly ScheduleMutant[];
}

/** セグメント1つ（12キー練習の1キー×1反復） */
export interface ScheduleSegment {
  /** このセグメントで鳴らす楽譜（移調したもの）。小節の区切りは最初のセグメントと同じであること */
  score: Score;
  /** このセグメントの前に入れるカウントインの小節数 */
  countIn: 0 | 1 | 2;
  /** 次のセグメントが同じ楽譜か（ループのつなぎ目と同じく、同じ高さの連続を切るのに使う） */
  joinNext: boolean;
}

/** セグメントを順に渡す口。index は0から。もうなければ null（そこで終わる） */
export interface SegmentSource {
  at(index: number): ScheduleSegment | null;
  /** 再生が終わった・止めたときにプレーヤーが呼ぶ（裏の用意をやめる） */
  dispose?(): void;
}

export type LiveChange = Partial<Pick<ScheduleOptions, 'bpm' | 'swing' | 'metronome' | 'loop'>>;

/** 鳴らす予定1つ。time は音の時計（AudioContextの秒）での絶対時刻 */
export interface PlanItem {
  kind: 'note' | 'grace' | 'click' | 'count';
  time: number;
  /** 何回目か（0から）。カウントインは −1 */
  pass: number;
  midi?: number;
  dur?: number;
  vel?: number;
  strong?: boolean;
  id?: string;
  ids?: string[];
  main?: string;
  tick?: number;
  /** 拍の頭の音か（音色の強弱の揺れに使う） */
  onBeat?: boolean;
}

interface Seg {
  /** 何回目か */
  pass: number;
  /** その回の中で何番目の小節か */
  index: number;
  a: number;
  b: number;
  t0: number;
  t1: number;
  tl: Timeline;
  base: number;
  score: Score;
}

interface Next {
  pass: number;
  index: number;
  range: ScheduleRange;
  t0: number;
  score: Score;
  /** セグメントのときの「次も同じ楽譜か」 */
  join: boolean;
}

const EPS = 1e-9;
const KEEP_SEGS = 64;

export class Schedule {
  private readonly mut: Set<ScheduleMutant>;
  private readonly total: number;
  private bpm: number;
  private swing: number;
  private metronome: boolean;
  private loop: ScheduleRange | null;
  private readonly maxPasses: number;
  private queue: (PlanItem & { seg: number })[] = [];
  private segs: Seg[] = [];
  private segSerial = 0;
  /** 次に作る小節 */
  private next: Next | null;
  private tlCache = new Map<string, Timeline>();
  private scoreIds = new WeakMap<Score, number>();
  private scoreSerial = 0;
  /** いまの take() の締め切り（カウントインの後の小節を早く作りすぎないため） */
  private until = -Infinity;
  private readonly segments: SegmentSource | null;
  /** 各セグメント（または回）が鳴り始める時刻（カウントインがあればその頭）。古いものから捨てる */
  private starts: { index: number; time: number }[] = [];
  private lastEnd: number;
  private readonly firstTick: number;
  private passCount = 0;

  constructor(
    private readonly score: Score,
    opts: ScheduleOptions,
    private readonly start: number,
  ) {
    this.mut = new Set(opts.mutate ?? []);
    this.bpm = opts.bpm;
    this.swing = opts.swing ?? 0.5;
    this.metronome = !!opts.metronome;
    this.loop = opts.loop ?? null;
    this.maxPasses = opts.passes ?? Infinity;
    this.segments = opts.segments ?? null;
    const last = score.measures.at(-1)!;
    this.total = last.at + last.len;
    const whole = this.loop ?? { from: score.measures[0]!.at, to: this.total };
    if (this.segments) {
      // セグメントの列：各セグメントで loop（なければ全体）を1回ずつ鳴らす
      this.firstTick = whole.from;
      this.lastEnd = start;
      this.next = null;
      const s0 = this.segments.at(0);
      if (s0) this.next = this.enterSegment(0, s0, { ...whole }, start);
      return;
    }
    const from = opts.from !== undefined && opts.from >= whole.from && opts.from < whole.to ? opts.from : whole.from;
    const range = { from, to: whole.to };
    this.firstTick = from;
    // カウントインは最初の1回だけ。弱起の扱い（musicStart）も buildTimeline に任せる
    const first = buildTimeline(score, { bpm: this.bpm, swing: this.swing, countIn: opts.countIn ?? 0, loop: range, repeat: !!this.loop });
    for (const c of first.countIn) this.queue.push({ ...c, time: start + c.time, pass: -1, seg: -1 });
    this.next = { pass: 0, index: 0, range, t0: start + first.musicStart, score, join: !!this.loop };
    this.lastEnd = start + first.musicStart;
    this.starts.push({ index: 0, time: start });
  }

  /** セグメント i に入る：カウントインを置いて、最初の小節の頭の時刻を決める（t は前のセグメントの終わり） */
  private enterSegment(pass: number, seg: ScheduleSegment, range: ScheduleRange, t: number): Next {
    this.starts.push({ index: pass, time: t });
    if (this.starts.length > KEEP_SEGS) this.starts.shift();
    let t0 = t;
    if (seg.countIn) {
      const ci = buildTimeline(seg.score, { bpm: this.bpm, swing: this.swing, countIn: seg.countIn, loop: range, repeat: seg.joinNext });
      for (const c of ci.countIn) this.queue.push({ ...c, time: t + c.time, pass: -1, seg: -1 });
      t0 = t + ci.musicStart;
      this.lastEnd = Math.max(this.lastEnd, t + (ci.countIn.length ? ci.musicStart : 0));
    }
    return { pass, index: 0, range, t0, score: seg.score, join: seg.joinNext };
  }

  /** 何回目まで鳴らし始めたか */
  get passes(): number {
    return this.passCount;
  }

  /** もう作る小節も、渡していない予定もない */
  get finished(): boolean {
    return !this.next && !this.queue.length;
  }

  /** 作った予定の最後の音が鳴り終わる時刻 */
  get end(): number {
    return this.lastEnd;
  }

  /** time より前に鳴らすものを、時刻の順に返す（必要な小節を作りながら） */
  take(until: number): PlanItem[] {
    this.until = until;
    while (this.next && this.next.t0 < until) this.makeBar();
    this.queue.sort((x, y) => x.time - y.time);
    let n = 0;
    while (n < this.queue.length && this.queue[n]!.time < until) n++;
    return this.queue.splice(0, n).map(({ seg: _seg, ...it }) => it);
  }

  /** 再生中の変更。BPM・Swing・メトロノームは次に作る小節から、ループ区間は次の繰り返しから */
  update(change: LiveChange): void {
    if (change.bpm !== undefined) this.bpm = change.bpm;
    if (change.swing !== undefined) this.swing = change.swing ?? 0.5;
    if (change.metronome !== undefined) this.metronome = change.metronome;
    if (change.loop !== undefined) {
      this.loop = change.loop;
      if (this.mut.has('loopNow') && this.next && this.loop) {
        // 壊した版：今の小節のすぐ後で区間を切り替える
        this.next = { ...this.next, pass: this.next.pass + 1, index: 0, range: { ...this.loop }, t0: this.next.t0 };
      }
    }
    if (this.mut.has('applyNow') && this.segs.length && (change.bpm !== undefined || change.swing !== undefined || change.metronome !== undefined)) {
      // 壊した版：鳴らし終わっていない今の小節を、新しい設定で作り直す
      const seg = this.segs.pop()!;
      this.queue = this.queue.filter((q) => q.seg !== this.segSerial - 1);
      this.segSerial--;
      this.next = { pass: seg.pass, index: seg.index, range: { from: this.segRange(seg).from, to: this.segRange(seg).to }, t0: seg.t0, score: seg.score, join: this.next?.join ?? !!this.loop };
      if (seg.index === 0) this.passCount--;
    }
  }

  /** 音の時計の時刻 → 楽譜の位置（Tick）。カウントインの間は頭の位置、終わった後・作っていない所は null */
  positionAt(time: number): number | null {
    const first = this.segs[0];
    if (!first) return time < (this.next?.t0 ?? -Infinity) ? this.firstTick : null;
    if (time < first.t0) return first.pass === 0 && first.index === 0 ? this.firstTick : first.a;
    for (let i = this.segs.length - 1; i >= 0; i--) {
      const s = this.segs[i]!;
      if (time >= s.t0 - EPS && time < s.t1) {
        // 秒 → Tick を二分探索で戻す（スウィングがあっても単調に増える）
        const want = time - s.t0 + s.base;
        let lo = s.a,
          hi = s.b;
        for (let k = 0; k < 30; k++) {
          const mid = (lo + hi) / 2;
          if (s.tl.secAt(mid) <= want) lo = mid;
          else hi = mid;
        }
        return lo;
      }
    }
    return null;
  }

  /**
   * 音の時計の時刻 → 何番目のセグメント（ループなら何回目）が鳴っているか。カウントインはその後のセグメントに入れる。
   * 鳴り始める前・覚えている範囲より前は null
   */
  segmentAt(time: number): number | null {
    for (let i = this.starts.length - 1; i >= 0; i--) if (time >= this.starts[i]!.time - EPS) return this.starts[i]!.index;
    return null;
  }

  private segRange(seg: Seg): ScheduleRange {
    // その回の範囲（Timelineは回の範囲で作ってある）
    return { from: seg.tl.from, to: seg.tl.to };
  }

  private timeline(range: ScheduleRange, score: Score, repeat: boolean): Timeline {
    let sid = this.scoreIds.get(score);
    if (sid === undefined) this.scoreIds.set(score, (sid = this.scoreSerial++));
    const key = `${sid}|${range.from}|${range.to}|${this.bpm}|${this.swing}|${repeat}`;
    let tl = this.tlCache.get(key);
    if (!tl) {
      tl = buildTimeline(score, { bpm: this.bpm, swing: this.swing, loop: range, repeat });
      if (this.tlCache.size > 16) this.tlCache.clear();
      this.tlCache.set(key, tl);
    }
    return tl;
  }

  private barsOf(range: ScheduleRange, score: Score) {
    const out: { a: number; b: number }[] = [];
    for (const m of score.measures) {
      const a = Math.max(m.at, range.from),
        b = Math.min(m.at + m.len, range.to);
      if (b > a + EPS) out.push({ a, b });
    }
    return out;
  }

  private makeBar() {
    let nx = this.next!;
    let bars = this.barsOf(nx.range, nx.score);
    if (nx.index >= bars.length) {
      if (this.segments) {
        // セグメントの終わり：次のセグメントを受け取る（ここで初めて楽譜を受け取る）
        const s = this.segments.at(nx.pass + 1);
        if (!s) {
          this.next = null;
          return;
        }
        nx = this.next = this.enterSegment(nx.pass + 1, s, { ...nx.range }, nx.t0);
        if (nx.t0 >= this.until) return; // カウントインの後の小節は、時刻が来てから作る
      } else {
        // 回の終わり：この時点でループが続いていれば、次の回（区間の変更はここで効く）
        if (!this.loop || nx.pass + 1 >= this.maxPasses) {
          this.next = null;
          return;
        }
        nx = this.next = { ...nx, pass: nx.pass + 1, index: 0, range: { ...this.loop }, t0: nx.t0 };
        this.starts.push({ index: nx.pass, time: nx.t0 });
        if (this.starts.length > KEEP_SEGS) this.starts.shift();
      }
      bars = this.barsOf(nx.range, nx.score);
    }
    const bar = bars[nx.index]!;
    if (nx.index === 0) this.passCount++;
    const tl = this.timeline(nx.range, nx.score, nx.join);
    const prev = this.segs.at(-1);
    if (this.mut.has('barDrift') && prev && prev.pass === nx.pass) {
      // 壊した版：前の小節の長さを、いまの設定で測り直して次の頭を決める
      nx.t0 = prev.t0 + tl.secAt(prev.b) - tl.secAt(prev.a);
    }
    const base = tl.secAt(bar.a);
    const len = tl.secAt(bar.b) - base;
    const seg: Seg = { pass: nx.pass, index: nx.index, a: bar.a, b: bar.b, t0: nx.t0, t1: nx.t0 + len, tl, base, score: nx.score };
    const id = this.segSerial++;
    this.segs.push(seg);
    if (this.segs.length > KEEP_SEGS) this.segs.shift();

    const inBar = (tick: number | undefined) => tick !== undefined && tick >= bar.a - EPS && tick < bar.b - EPS;
    const mainTick = new Map<string, number>();
    for (const n of tl.notes) if (n.kind === 'note' && n.tick !== undefined) mainTick.set(n.id, n.tick);
    const place = (it: TimedNote | TimedClick, tick: number | undefined) => {
      const time = nx.t0 + (it.time - base);
      const item: PlanItem & { seg: number } = { ...stripTimeline(it), time, pass: nx.pass, seg: id };
      if (it.kind === 'note' || it.kind === 'grace') item.onBeat = tick !== undefined && it.kind === 'note' && this.onBeat(tick, nx.score);
      this.queue.push(item);
      this.lastEnd = Math.max(this.lastEnd, time + (item.dur ?? 0));
    };
    for (const n of tl.notes) {
      const tick = n.kind === 'grace' ? mainTick.get(n.main!) : n.tick;
      if (inBar(tick)) place(n, n.tick);
    }
    if (this.metronome) for (const c of tl.clicks) if (inBar(c.tick)) place(c, c.tick);
    this.lastEnd = Math.max(this.lastEnd, seg.t1);

    const t0 = seg.t1;
    this.next = { ...nx, index: nx.index + 1, t0 };
    // 1回だけで、もう続かないと決まっているなら終わり（ループは回の終わりに改めて見る。セグメントは次を受け取って決める）
    if (!this.segments && nx.index + 1 >= bars.length && this.maxPasses <= nx.pass + 1) this.next = null;
  }

  private onBeat(tick: number, score: Score): boolean {
    const ms = score.measures;
    let m = ms[0]!;
    for (const x of ms) if (x.at <= tick + EPS) m = x;
    const i = ms.indexOf(m);
    const full = measureLength(m.time);
    const pickup = !!m.pickup || (i === 0 && m.len < full);
    const offset = pickup ? full - m.len : 0;
    const p = tick - m.at + offset;
    const unit = beatTicks(m.time);
    const r = p / unit;
    return Math.abs(r - Math.round(r)) < 1e-6;
  }
}

function stripTimeline(it: TimedNote | TimedClick): Omit<PlanItem, 'time' | 'pass'> {
  if (!('midi' in it)) return { kind: it.kind, strong: it.strong, ...(it.tick !== undefined ? { tick: it.tick } : {}) };
  const out: Omit<PlanItem, 'time' | 'pass'> = { kind: it.kind, midi: it.midi, dur: it.dur, vel: it.vel, id: it.id, ids: it.ids };
  if (it.main) out.main = it.main;
  if (it.tick !== undefined) out.tick = it.tick;
  return out;
}
