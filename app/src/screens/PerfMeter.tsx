// E2：?perf を付けて開いたときだけ、画面の右下に速さの数字を出す（基準：入力→表示100ms、描画1秒、一覧2秒）。
import { useEffect, useState } from 'react';
import { perfStats, resetPerf, subscribePerf } from '../perf';

const last = (a: number[]) => (a.length ? a[a.length - 1]! : null);
const max = (a: number[]) => (a.length ? Math.max(...a) : null);
const fmt = (v: number | null) => (v === null ? '—' : `${Math.round(v)}ms`);

export function PerfMeter() {
  const [, setTick] = useState(0);
  useEffect(() => subscribePerf(() => setTick((t) => t + 1)), []);
  const { input, render, list } = perfStats();
  const slow = (max(input) ?? 0) > 100 || (max(render) ?? 0) > 1000 || (max(list) ?? 0) > 2000;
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
      <button type="button" onClick={resetPerf} data-testid="perf-reset">
        リセット
      </button>
    </div>
  );
}
