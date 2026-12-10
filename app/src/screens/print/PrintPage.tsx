// 印刷用ページ（#/print?ids=…、Phase 5設計§6）。URLと枠はQ0、中身（VexFlowで白黒・A4縦に描く・印刷用CSS・「PDFにする」）はD1。
// 中身が入るまでは「準備中」とだけ出す（URLを直接開いたときに白い画面にしないため）。
import type { PhraseStore } from '../../storage/types';
import { Icon } from '../../ui/Icon';

export interface PrintPageProps {
  /** 並べるフレーズのid（この順に印刷する） */
  ids: string[];
  /** ids 以外のURLの項目（移調した楽譜で出す、など。D1が決める） */
  opts: Record<string, string>;
  store: PhraseStore;
  onBack(): void;
}

export function PrintPage({ ids, onBack }: PrintPageProps) {
  return (
    <main className="print-page" data-testid="print-page" data-count={ids.length}>
      <header className="topbar">
        <button type="button" className="back" data-testid="back" onClick={onBack}>
          <Icon name="back" />
          一覧
        </button>
        <h1 className="title">印刷・PDF</h1>
      </header>
      <p className="status" data-testid="print-pending">
        準備中です（{ids.length}件）
      </p>
    </main>
  );
}
