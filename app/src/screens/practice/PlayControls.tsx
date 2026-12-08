// 再生の操作（Phase 3設計§3）。中身はP2が書く。H0では空の枠だけ。
import type { PracticeSlotProps } from './slots';

export function PlayControls(_props: PracticeSlotProps) {
  return (
    <section className="practice-slot" aria-labelledby="practice-play" data-testid="practice-play">
      <h2 id="practice-play">再生</h2>
      <p className="status">準備中です（P2で作ります）。</p>
    </section>
  );
}
