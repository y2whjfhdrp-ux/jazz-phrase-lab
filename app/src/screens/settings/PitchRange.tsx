// 設定：音域（Phase 5設計§3、O1）。練習タブのオクターブを「自動」にしたときに、この音域に収まる高さを選ぶ。
// 実音で、最低音と最高音を鍵盤の音名（A0〜C8、黒鍵は♭）で選ぶ。端末に1つ覚え、同期しない（既定の練習設定と同じ扱い）。
// 初期値はトロンボーンのよく使う音域 E2〜B♭4。
import { useState } from 'react';
import { midiName } from '../../core/transpose/range';
import { DEFAULT_RANGE, loadRange, RANGE_LIMIT, saveRange, type RangeSetting } from '../../practice/settings';

const KEYS = Array.from({ length: RANGE_LIMIT.max - RANGE_LIMIT.min + 1 }, (_, i) => RANGE_LIMIT.min + i);

export function PitchRange() {
  const [r, setR] = useState(() => loadRange());
  const change = (next: RangeSetting) => {
    saveRange(next);
    setR(loadRange());
  };
  const isDefault = r.low === DEFAULT_RANGE.low && r.high === DEFAULT_RANGE.high;
  return (
    <section aria-labelledby="settings-range" data-testid="settings-range" className="pitch-range">
      <h2 id="settings-range">音域</h2>
      <div className="range-row">
        <label>
          最低音
          <select data-testid="range-low" value={r.low} onChange={(e) => change({ low: Number(e.target.value), high: r.high })}>
            {KEYS.filter((m) => m < r.high).map((m) => (
              <option key={m} value={m}>
                {midiName(m)}
              </option>
            ))}
          </select>
        </label>
        <span aria-hidden="true">〜</span>
        <label>
          最高音
          <select data-testid="range-high" value={r.high} onChange={(e) => change({ low: r.low, high: Number(e.target.value) })}>
            {KEYS.filter((m) => m > r.low).map((m) => (
              <option key={m} value={m}>
                {midiName(m)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" data-testid="range-reset" disabled={isDefault} onClick={() => change({ ...DEFAULT_RANGE })}>
          トロンボーンの音域（{midiName(DEFAULT_RANGE.low)}〜{midiName(DEFAULT_RANGE.high)}）に戻す
        </button>
      </div>
      <p className="status">
        練習タブのオクターブを「自動」にすると、この音域に収まる高さで見せて鳴らします（実音。中央のドが C4）。この端末だけに覚えます。
      </p>
    </section>
  );
}
