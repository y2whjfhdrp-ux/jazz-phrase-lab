// 練習の設定の入力（P2）。練習タブの「再生」と、設定画面の「既定の練習設定」で同じ部品を使う。
// 指で押しやすいよう、ボタンは44px以上（styles.css の button の決まり）。見た目の作り込みはMVPの前後にまとめて。
import { useEffect, useState } from 'react';
import './practice.css';
import { BPM_RANGE, SWING_PRESETS, SWING_RANGE, type PracticeSettings } from '../../practice/settings';
import { Icon } from '../../ui/Icon';

type Change = (change: Partial<PracticeSettings>) => void;

/** 選択肢のボタン（ラジオボタンの役） */
function Choice<T>({ label, value, current, onPick, testid }: { label: string; value: T; current: T; onPick(v: T): void; testid: string }) {
  const on = value === current;
  return (
    <button type="button" role="radio" aria-checked={on} data-testid={testid} onClick={() => onPick(value)}>
      {label}
    </button>
  );
}

const clampBpm = (v: number) => Math.min(BPM_RANGE.max, Math.max(BPM_RANGE.min, Math.round(v)));

/** BPM：−5・−1・数・＋1・＋5。数は打ち込んで Enter か、欄から出たら決まる */
export function BpmField({ bpm, unit, onChange, prefix }: { bpm: number; unit?: string; onChange: Change; prefix: string }) {
  const [text, setText] = useState(String(bpm));
  useEffect(() => setText(String(bpm)), [bpm]);
  const commit = () => {
    const v = Number(text);
    if (Number.isFinite(v) && text.trim() !== '') onChange({ bpm: clampBpm(v) });
    else setText(String(bpm));
  };
  const step = (d: number) => onChange({ bpm: clampBpm(bpm + d) });
  return (
    <div className="practice-field" role="group" aria-labelledby={`${prefix}-bpm-label`}>
      <span id={`${prefix}-bpm-label`} className="practice-label">
        BPM
      </span>
      <div className="practice-row">
        <button type="button" data-testid={`${prefix}-bpm-down5`} aria-label="BPMを5下げる" onClick={() => step(-5)}>
          −5
        </button>
        <button type="button" data-testid={`${prefix}-bpm-down`} aria-label="BPMを1下げる" onClick={() => step(-1)}>
          −1
        </button>
        <input
          className="bpm-input"
          data-testid={`${prefix}-bpm`}
          aria-label="BPM"
          type="number"
          inputMode="numeric"
          min={BPM_RANGE.min}
          max={BPM_RANGE.max}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        <button type="button" data-testid={`${prefix}-bpm-up`} aria-label="BPMを1上げる" onClick={() => step(1)}>
          ＋1
        </button>
        <button type="button" data-testid={`${prefix}-bpm-up5`} aria-label="BPMを5上げる" onClick={() => step(5)}>
          ＋5
        </button>
      </div>
      {unit && unit !== '四分音符' && (
        <span className="status" data-testid={`${prefix}-bpm-unit`}>
          {unit}を1拍として数えます
        </span>
      )}
    </div>
  );
}

const pct = (r: number) => Math.round(r * 100);

/** Even／Swing（58・62・67）と、1刻みの微調整 */
export function SwingField({ swing, onChange, prefix }: { swing: number | null; onChange: Change; prefix: string }) {
  const step = (d: number) => {
    const base = pct(swing ?? 0.5);
    onChange({ swing: Math.min(pct(SWING_RANGE.max), Math.max(pct(SWING_RANGE.min), base + d)) / 100 });
  };
  const current = swing === null ? 'even' : SWING_PRESETS.find((p) => pct(p) === pct(swing)) ?? 'custom';
  return (
    <div className="practice-field" role="radiogroup" aria-labelledby={`${prefix}-swing-label`}>
      <span id={`${prefix}-swing-label`} className="practice-label">
        リズム
      </span>
      <div className="practice-row">
        <Choice label="Even" value={'even' as const} current={current} onPick={() => onChange({ swing: null })} testid={`${prefix}-swing-even`} />
        {SWING_PRESETS.map((p) => (
          <Choice key={p} label={`${pct(p)}`} value={p} current={current} onPick={() => onChange({ swing: p })} testid={`${prefix}-swing-${pct(p)}`} />
        ))}
      </div>
      <div className="practice-row">
        <button type="button" data-testid={`${prefix}-swing-down`} aria-label="Swingを1弱く" onClick={() => step(-1)}>
          <Icon name="minus" />
        </button>
        <span className="swing-ratio" data-testid={`${prefix}-swing-ratio`}>
          {swing === null ? 'Even（50:50）' : `Swing ${pct(swing)}:${100 - pct(swing)}`}
        </span>
        <button type="button" data-testid={`${prefix}-swing-up`} aria-label="Swingを1強く" onClick={() => step(1)}>
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}

export function MetronomeField({ metronome, onChange, prefix }: { metronome: boolean; onChange: Change; prefix: string }) {
  return (
    <div className="practice-field" role="radiogroup" aria-labelledby={`${prefix}-metronome-label`}>
      <span id={`${prefix}-metronome-label`} className="practice-label">
        メトロノーム
      </span>
      <div className="practice-row">
        <Choice label="あり" value={true} current={metronome} onPick={() => onChange({ metronome: true })} testid={`${prefix}-metronome-on`} />
        <Choice label="なし" value={false} current={metronome} onPick={() => onChange({ metronome: false })} testid={`${prefix}-metronome-off`} />
      </div>
    </div>
  );
}

export function CountInField({ countIn, onChange, prefix }: { countIn: 0 | 1 | 2; onChange: Change; prefix: string }) {
  return (
    <div className="practice-field" role="radiogroup" aria-labelledby={`${prefix}-countin-label`}>
      <span id={`${prefix}-countin-label`} className="practice-label">
        カウントイン
      </span>
      <div className="practice-row">
        {([0, 1, 2] as const).map((n) => (
          <Choice key={n} label={n === 0 ? 'なし' : `${n}小節`} value={n} current={countIn} onPick={() => onChange({ countIn: n })} testid={`${prefix}-countin-${n}`} />
        ))}
      </div>
    </div>
  );
}
