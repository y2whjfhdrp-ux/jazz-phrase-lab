// 移調の操作（Phase 3設計§4）。中身はT2が書く。H0では空の枠だけ。
import type { PracticeSlotProps } from './slots';

export function TransposeControls(_props: PracticeSlotProps) {
  return (
    <section className="practice-slot" aria-labelledby="practice-transpose" data-testid="practice-transpose">
      <h2 id="practice-transpose">移調</h2>
      <p className="status">準備中です（T2で作ります）。</p>
    </section>
  );
}
