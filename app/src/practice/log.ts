// 練習の記録を取る（Phase 5 M2、設計§4.2）。形は practice/events.ts（Q0）、置き場所は端末のDBの表 practice_events。
// 2026-12-11 了解の判断点：
// ①記録するのは練習タブの再生だけ（PlayButton が鳴らす直前に arm する。編集タブは arm(null)）
// ②12キー練習はキーが変わるたびに1行。同じキーの反復はまとめて plays に、「最初から繰り返す」の2巡目は別の行
// ③MIN_SECONDS（5秒）より短い行は捨てる（押し間違い。12キーで次のキーに入ってすぐ止めたときも、その行だけ）
// ④見せ方は習熟度の下に1行（keySummary・lastPracticedText、画面は screens/practice/MasteryControls.tsx）
// ⑤書くのは止まったとき（Player の onSession の stop。最後まで・停止・画面の切り替え・アプリが隠れたとき）
// 細かいところ【判断】：BPMは鳴らし始めの値、秒は壁時計（鳴らし始め→止まった）、日付は日本時間
import type { Player } from '../audio/types';
import type { PracticeEvent } from './events';

export const MIN_SECONDS = 5;

/** 鳴らす直前に渡す「これから鳴らす練習」 */
export interface LogStart {
  phraseId: string;
  kind: PracticeEvent['kind'];
  /** ふだんの再生のキー（主音のピッチクラス）。12キーでは使わない（セグメントのキー） */
  key: number;
  bpm: number;
  /** 1行を書く先（開いている人の端末のDB） */
  write(e: PracticeEvent): Promise<void>;
}

/** 12キー練習の1セグメントのうち、記録に使うところ（practice/twelve.ts の TwelveSegment） */
export interface LogSegment {
  pc: number;
  rep: number;
  repeats: number;
  cycle: number;
}

export interface LogDeps {
  now(): number;
  id(): string;
  device(): string;
}

interface Row {
  start: number;
  key: number;
  plays: number;
  repeats: number;
  cycle: number;
}

export interface PracticeLog {
  /** 次の再生の準備（null で取り消す） */
  arm(start: LogStart | null): void;
  /** 再生が始まった（準備がなければ何もしない） */
  started(): void;
  /** 12キー練習で耳に届いているセグメントが変わった（止まったときの null は無視） */
  segment(seg: LogSegment | null): void;
  /** 再生が止まった。why：end＝最後まで・stop＝止めた。passes＝ふだんの再生で何回鳴らしたか */
  stopped(why: 'end' | 'stop', passes: number): void;
  /** 書き終わったら呼ぶ（画面の1行を読み直す）。やめるときは返り値を呼ぶ */
  onWritten(listener: () => void): () => void;
}

export function createPracticeLog(deps: LogDeps): PracticeLog {
  let armed: LogStart | null = null;
  let active: { s: LogStart; startedAt: number; row: Row | null } | null = null;
  const listeners = new Set<() => void>();

  const write = (s: LogStart, row: Row, end: number, plays: number, completed: boolean) => {
    const seconds = Math.round(end - row.start) / 1000;
    if (seconds < MIN_SECONDS) return;
    const e: PracticeEvent = {
      id: deps.id(),
      phraseId: s.phraseId,
      startedAt: new Date(row.start).toISOString(),
      seconds,
      kind: s.kind,
      key: row.key,
      bpm: s.bpm,
      plays,
      completed,
      device: deps.device(),
    };
    // 書けなくても再生の邪魔はしない（理由はコンソールに出す）
    s.write(e).then(
      () => listeners.forEach((l) => l()),
      (err: unknown) => console.warn('練習の記録を書けませんでした', err),
    );
  };

  return {
    arm(start) {
      armed = start;
    },
    started() {
      const s = armed;
      armed = null;
      if (!s) {
        active = null;
        return;
      }
      const now = deps.now();
      // ふだんの再生はすぐ1行を開く。12キーは最初のセグメントが来たときに開く（始めた時刻は今）
      active = { s, startedAt: now, row: s.kind === 'play' ? { start: now, key: s.key, plays: 0, repeats: 1, cycle: 0 } : null };
    },
    segment(seg) {
      if (!seg || !active || active.s.kind !== 'twelve') return;
      const row = active.row;
      if (row && row.key === seg.pc && row.cycle === seg.cycle) {
        row.plays = Math.max(row.plays, seg.rep + 1);
        return;
      }
      const now = deps.now();
      if (row) write(active.s, row, now, row.plays, row.plays >= row.repeats);
      active.row = { start: row ? now : active.startedAt, key: seg.pc, plays: seg.rep + 1, repeats: seg.repeats, cycle: seg.cycle };
    },
    stopped(why, passes) {
      const a = active;
      active = null;
      if (!a?.row) return;
      const plays = a.s.kind === 'play' ? passes : a.row.plays;
      write(a.s, a.row, deps.now(), plays, why === 'end');
    },
    onWritten(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const bound = new WeakSet<Player>();

/**
 * Player の始まり・終わり・セグメントを記録につなぐ。アプリに1つの Player に1回だけ（2回目は何もしない）。
 * 画面（練習タブ）が閉じても受け続ける（タブを切り替えると止まるので、その「止まった」も受けて書くため）。
 * segmentOf：12キー練習のセグメントの中身（practice/twelve-play.ts の twelveSegmentOf）
 */
export function bindPracticeLog(player: Player, log: PracticeLog, segmentOf: (i: number) => LogSegment | undefined): void {
  if (bound.has(player)) return;
  bound.add(player);
  player.onSession((e) => (e.kind === 'start' ? log.started() : log.stopped(e.why, e.passes)));
  player.onSegment((i) => log.segment(i === null ? null : (segmentOf(i) ?? null)));
}

let deviceNameFn: () => string = () => 'PC';
/** 端末の名前の求め方（App.tsx が auth/auth.ts の deviceName を渡す。ここからログインの部品を読まないため） */
export function setLogDevice(fn: () => string): void {
  deviceNameFn = fn;
}

/** アプリに1つの練習の記録（App.tsx が Player につなぐ） */
export const practiceLog: PracticeLog = createPracticeLog({
  now: () => Date.now(),
  id: () => crypto.randomUUID(),
  device: () => deviceNameFn(),
});

/** あるキーの記録の数と、最後に練習した日時（ISO） */
export function keySummary(events: readonly PracticeEvent[], key: number): { count: number; last: string | null } {
  let count = 0;
  let last: string | null = null;
  for (const e of events) {
    if (e.key !== key) continue;
    count++;
    if (last === null || e.startedAt > last) last = e.startedAt;
  }
  return { count, last };
}

const TZ = 'Asia/Tokyo';
const yearOf = (d: Date) => new Intl.DateTimeFormat('en', { timeZone: TZ, year: 'numeric' }).format(d);

/** 「E♭：最後に練習 12月10日・計4回」。今年でなければ年も。記録がなければ「E♭：まだ練習の記録がありません」 */
export function lastPracticedText(label: string, sum: { count: number; last: string | null }, today = new Date()): string {
  if (!sum.last || sum.count === 0) return `${label}：まだ練習の記録がありません`;
  const d = new Date(sum.last);
  const sameYear = yearOf(d) === yearOf(today);
  const date = d.toLocaleDateString('ja-JP', { timeZone: TZ, ...(sameYear ? {} : { year: 'numeric' }), month: 'long', day: 'numeric' });
  return `${label}：最後に練習 ${date}・計${sum.count}回`;
}
