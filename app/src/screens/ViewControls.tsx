// C3 表示の切り替え：折返し／一段、倍率（75〜150%）
import { ZOOMS, type ViewSettings } from './view-settings';

export function ViewControls({ view, onChange }: { view: ViewSettings; onChange(patch: Partial<ViewSettings>): void }) {
  return (
    <div className="view-controls">
      <div className="group segmented" role="radiogroup" aria-label="楽譜の並べ方" data-testid="layout-switch">
        {(
          [
            ['wrap', '折返し'],
            ['line', '一段'],
          ] as const
        ).map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={view.layout === v} onClick={() => onChange({ layout: v })}>
            {label}
          </button>
        ))}
      </div>
      <div className="group segmented" role="radiogroup" aria-label="倍率" data-testid="zoom-switch">
        {ZOOMS.map((z) => (
          <button key={z} type="button" role="radio" aria-checked={view.zoom === z} onClick={() => onChange({ zoom: z })}>
            {Math.round(z * 100)}%
          </button>
        ))}
      </div>
    </div>
  );
}
