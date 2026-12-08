// E2：速さの計測（NFR-P04 入力の反映100ms以内、NFR-P05 16小節の描画1秒以内）。L1で一覧の表示（NFR-P02 2秒以内）を足した。
// E3で起動（NFR-P01 3秒以内）と検索（NFR-P03 0.5秒以内）を足した。
// URLに「?perf」を付けて開いたときだけ動き、画面の右下に数字を出す（普段は何もしない）。
//   例：https://jpl-app.y2whjfhdrp.workers.dev/?perf
// 測り方：
//   入力→表示 … キーを押した・指を離した瞬間（イベントの時刻）から、楽譜を描き直して次の画面の更新が済むまで
//   描画     … 楽譜のSVGを作る処理（renderScore）にかかった時間
// 自動テスト（e2e）も window.__jplPerf の数字を読んで基準と比べる。

export interface PerfStats {
  /** 入力→表示（ms）。新しい順ではなく起きた順 */
  input: number[];
  /** 描画（ms） */
  render: number[];
  /** 一覧の表示（ms）：ページを開いて（または一覧の画面に来て）から、一覧の行が画面に出るまで（L1、NFR-P02 2秒以内） */
  list: number[];
  /** 起動（ms）：ページを開き始めてから、最初の一覧の行か楽譜が画面に出るまで（1回だけ、NFR-P01 3秒以内） */
  startup: number[];
  /** 検索（ms）：検索欄に文字を打った・絞り込みを押した瞬間から、結果の一覧が画面に出るまで（NFR-P03 0.5秒以内） */
  search: number[];
  /** 再生開始（ms）：再生ボタンを押してから最初の音が耳に届くまで（Phase 3 P1、NFR-P07 0.3秒以内） */
  play: number[];
  /** 移調（ms）：練習タブで移調の操作をした瞬間から、移調した楽譜が画面に出るまで（Phase 3 T2、NFR-P06 0.5秒以内） */
  transpose: number[];
}

/** URLに ?perf があるか（#の後ろに書かれていても受け付ける） */
export const perfOn = typeof window !== 'undefined' && /[?&]perf\b/.test(window.location.search + window.location.hash);

const stats: PerfStats = { input: [], render: [], list: [], startup: [], search: [], play: [], transpose: [] };
let started = false;

/** 最初の画面が出たとき（一覧の行・楽譜）に1回だけ、開き始めからの時間を記録する */
function markStartup() {
  if (started) return;
  started = true;
  requestAnimationFrame(() =>
    setTimeout(() => {
      stats.startup.push(performance.now());
      notify();
    }, 0),
  );
}
/** まだ画面に出ていない最後の入力の時刻 */
let pendingInput: number | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

/** 2秒より前の入力は、描き直しのきっかけではないとみなす */
const STALE_MS = 2000;

/** 入力の瞬間を拾い始める（main.tsx から1回だけ呼ぶ） */
export function startPerf() {
  if (!perfOn) return;
  (window as unknown as { __jplPerf: PerfStats }).__jplPerf = stats;
  const mark = (e: Event) => {
    pendingInput = e.timeStamp;
  };
  for (const type of ['keydown', 'pointerdown', 'pointerup']) window.addEventListener(type, mark, { capture: true, passive: true });
}

/** 楽譜を描いたあとに呼ぶ。ms は描画にかかった時間 */
export function recordRender(ms: number) {
  if (!perfOn) return;
  markStartup();
  stats.render.push(ms);
  const from = pendingInput;
  pendingInput = null;
  if (from === null || performance.now() - from > STALE_MS) {
    notify();
    return;
  }
  // 次の画面の更新（requestAnimationFrame）のあとで、画面に出たとみなして測る
  requestAnimationFrame(() =>
    setTimeout(() => {
      stats.input.push(performance.now() - from);
      notify();
    }, 0),
  );
}

/** 一覧の行が画面に出たときに呼ぶ。since は数え始めの時刻（performance.now()） */
export function recordList(since: number) {
  if (!perfOn) return;
  markStartup();
  // 次の画面の更新のあとで、画面に出たとみなして測る
  requestAnimationFrame(() =>
    setTimeout(() => {
      stats.list.push(performance.now() - since);
      notify();
    }, 0),
  );
}

/** 検索の結果が決まったときに呼ぶ。since は文字を打った・押した瞬間（イベントの時刻＝performance.now()と同じ物差し） */
export function recordSearch(since: number) {
  if (!perfOn) return;
  requestAnimationFrame(() =>
    setTimeout(() => {
      stats.search.push(performance.now() - since);
      notify();
    }, 0),
  );
}

export function subscribePerf(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

export const perfStats = () => stats;

export function resetPerf() {
  stats.input.length = 0;
  stats.render.length = 0;
  stats.list.length = 0;
  stats.search.length = 0;
  stats.play.length = 0;
  stats.transpose.length = 0;
  // 起動は1回きりの数字なので、リセットしても残す
  notify();
}

/** 再生を始めたときに呼ぶ。ms はボタンを押してから最初の音が耳に届くまで（P1） */
export function recordPlayStart(ms: number) {
  if (!perfOn) return;
  stats.play.push(ms);
  notify();
}

/** 練習タブで移調の操作をしたときに呼ぶ。移調した楽譜が画面に出るまでを記録する（T2） */
export function recordTranspose(since: number) {
  if (!perfOn) return;
  requestAnimationFrame(() =>
    setTimeout(() => {
      stats.transpose.push(performance.now() - since);
      notify();
    }, 0),
  );
}
