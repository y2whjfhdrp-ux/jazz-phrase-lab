// 競合の帯（Phase 2設計§4.3、G2）：開いているフレーズに片付いていない競合の版があれば「⚠ 競合あり」と「見比べる」を出す。
// 競合のあいだも編集はできる（帯で知らせるだけ：2026-12-07 判断点④）。編集は今の版に足され、ふつうに送られる。
import { useStore } from 'zustand';
import { go } from '../../library/route';
import type { SlotProps } from './slots';

export function ConflictBanner({ editor }: SlotProps) {
  const id = useStore(editor, (s) => s.phrase?.id ?? null);
  const conflict = useStore(editor, (s) => s.phrase?.sync.conflict ?? false);
  if (!id || !conflict) return null;
  return (
    <p className="message conflict-banner" role="status" data-testid="conflict-banner">
      ⚠ 競合あり：別の端末でも同じフレーズが直されました。どちらの版を残すか選んでください。
      <button type="button" data-testid="conflict-open" onClick={() => go({ name: 'conflict', id })}>
        見比べる
      </button>
    </p>
  );
}
