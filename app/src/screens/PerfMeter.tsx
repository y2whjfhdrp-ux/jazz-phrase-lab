// E2：?perf を付けて開いたときだけ、画面の右下に速さの数字を出す（基準：入力→表示100ms、描画1秒、一覧2秒、起動3秒、検索0.5秒）。
// E5で再生開始（0.3秒、NFR-P07）・移調（0.5秒、NFR-P06）を足した。再生開始は音源の準備が済んだ後の数字で比べる（1回目は読み込みを含む）。
import { useEffect, useState } from 'react';
import { perfStats, resetPerf, subscribePerf } from '../perf';

const last = (a: number[]) => (a.length ? a[a.length - 1]! : null);
const max = (a: number[]) => (a.length ? Math.max(...a) : null);
const fmt = (v: number | null) => (v === null ? '—' : `${Math.round(v)}ms`);

export function PerfMeter() {
  const [, setTick] = useState(0);
  useEffect(() => subscribePerf(() => setTick((t) => t + 1)), []);
  const { input, render, list, startup, search, play, transpose } = perfStats();
  const slow = (max(input) ?? 0) > 100 || (max(render) ?? 0) > 1000 || (max(list) ?? 0) > 2000 || (max(startup) ?? 0) > 3000 || (max(search) ?? 0) > 500 || (last(play) ?? 0) > 300 || (max(transpose) ?? 0) > 500;
  return (
    <div className={`perf-meter${slow ? ' perf-slow' : ''}`} data-testid="perf-meter">
      <div>
        入力→表示 最新 {fmt(last(input))}・最大 {fmt(max(input))}（{input.length}回）
      </div>
      <div>
        描画 最新 {fmt(last(render))}・最大 {fmt(max(render))}（{render.length}回）
      </div>
      {list.length > 0 && (
        <div data-testid="perf-list">
          一覧 最新 {fmt(last(list))}・最大 {fmt(max(list))}（{list.length}回）
        </div>
      )}
      {startup.length > 0 && <div data-testid="perf-startup">起動 {fmt(last(startup))}</div>}
      {search.length > 0 && (
        <div data-testid="perf-search">
          検索 最新 {fmt(last(search))}・最大 {fmt(max(search))}（{search.length}回）
        </div>
      )}
      {play.length > 0 && (
        <div data-testid="perf-play">
          再生開始 最新 {fmt(last(play))}・最小 {fmt(Math.min(...play))}（{play.length}回）
        </div>
      )}
      {transpose.length > 0 && (
        <div data-testid="perf-transpose">
          移調 最新 {fmt(last(transpose))}・最大 {fmt(max(transpose))}（{transpose.length}回）
        </div>
      )}
      <button type="button" onClick={resetPerf} data-testid="perf-reset">
        リセット
      </button>
    </div>
  );
}
