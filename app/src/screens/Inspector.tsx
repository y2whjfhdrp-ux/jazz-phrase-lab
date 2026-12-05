// C3 選んだ音・小節の詳しい表示。PCでは楽譜の右の「右パネル」、iPadでは下からせり出す「下のシート」に入る。
// 綴りの候補・奏法・前打音（A2）、コード（A4）の操作は、この中の決まった場所に後から差し込む。
import type { Command } from '../core/edit/commands';
import type { Selection } from '../core/edit/types';
import type { Score } from '../core/model/score';
import type { EditorStore } from '../state/editor';
import { ChordTools } from './ChordTools';
import { NoteTools } from './NoteTools';
import { RangeTools } from './EditTools';
import { MeasureTools } from './MeasureTools';
import { describeSelection } from './selection-info';

/**
 * run：編集コマンドを実行する窓口（storeのrun）。select：選択を変える。どちらもなければ表示だけ。
 * editor：編集の状態（state/editor.ts の store）。Undo・コピーなど、状態をまるごと使う部品（A5）に渡す。
 */
export interface InspectorProps {
  score: Score;
  selection: Selection;
  run?: (command: Command) => boolean;
  select?: (selection: Selection) => void;
  editor?: EditorStore;
}

export function Inspector({ score, selection, run, select, editor }: InspectorProps) {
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
      <div className="inspector-tools" data-slot="note-tools">
        {editor && selection.kind === 'items' && <NoteTools editor={editor} />}
        <ChordTools score={score} selection={selection} run={run} select={select} />
        {editor && <RangeTools editor={editor} />}
      </div>
      {/* A3 小節の設定（拍子・調号・まとめ方・弱起・音部記号・小節の追加と削除） */}
      <div className="inspector-tools" data-slot="measure-tools">
        {run && <MeasureTools score={score} selection={selection} run={run} select={select} />}
      </div>
    </div>
  );
}

/** iPad：音か区間を選んだときだけ下に出す。「閉じる」で選択をやめてカーソルに戻る */
export function BottomSheet({ onClose, ...props }: InspectorProps & { onClose(): void }) {
  return (
    <aside className="sheet" aria-label="選んだ音" data-testid="bottom-sheet">
      <div className="sheet-head">
        <span className="grip" aria-hidden="true" />
        <button type="button" onClick={onClose} data-testid="sheet-close">
          閉じる
        </button>
      </div>
      <Inspector {...props} />
    </aside>
  );
}
