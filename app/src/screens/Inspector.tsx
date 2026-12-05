// C3 選んだ音・小節の詳しい表示。PCでは楽譜の右の「右パネル」、iPadでは下からせり出す「下のシート」に入る。
// 綴りの候補・奏法・前打音（A2）、コード（A4）の操作は、この中の決まった場所に後から差し込む。
import type { Selection } from '../core/edit/types';
import type { Score } from '../core/model/score';
import { describeSelection } from './selection-info';

export function Inspector({ score, selection }: { score: Score; selection: Selection }) {
  const info = describeSelection(score, selection);
  return (
    <div className="inspector" data-testid="inspector">
      <h2>{info.title}</h2>
      <ul>
        {info.lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
      {/* ここに A2（綴り・奏法・前打音）、A4（コード）の操作を足す */}
      <div className="inspector-tools" data-slot="note-tools" />
    </div>
  );
}

/** iPad：音を選んだときだけ下に出す。「閉じる」で選択をやめてカーソルに戻る */
export function BottomSheet({ score, selection, onClose }: { score: Score; selection: Selection; onClose(): void }) {
  return (
    <aside className="sheet" aria-label="選んだ音" data-testid="bottom-sheet">
      <div className="sheet-head">
        <span className="grip" aria-hidden="true" />
        <button type="button" onClick={onClose} data-testid="sheet-close">
          閉じる
        </button>
      </div>
      <Inspector score={score} selection={selection} />
    </aside>
  );
}
