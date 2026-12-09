// A5 の画面部品：上のバーの元に戻す・やり直す（Undo/Redo。V4でアイコンに）と、右パネル・下のシートの区間の操作。
// どちらも state/editor.ts の操作を呼ぶだけ（PCキーの Ctrl＋Z・Ctrl＋C・Ctrl＋V と同じ中身）。
import { useStore } from 'zustand';
import type { EditorStore } from '../state/editor';
import { Icon } from '../ui/Icon';
import './edit-tools.css';

const MOD = typeof navigator !== 'undefined' && /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘' : 'Ctrl＋';

/** 上のバー：元に戻す・やり直す */
export function HistoryButtons({ editor }: { editor: EditorStore }) {
  const canUndo = useStore(editor, (s) => s.past.length > 0);
  const canRedo = useStore(editor, (s) => s.future.length > 0);
  return (
    <span className="history" role="group" aria-label="元に戻す・やり直す">
      <button type="button" data-testid="undo" aria-label="元に戻す" title={`元に戻す（${MOD}Z）`} disabled={!canUndo} onClick={() => editor.getState().undo()}>
        <Icon name="undo" />
      </button>
      <button type="button" data-testid="redo" aria-label="やり直す" title={`やり直す（${MOD}Y）`} disabled={!canRedo} onClick={() => editor.getState().redo()}>
        <Icon name="redo" />
      </button>
    </span>
  );
}

/** 右パネル・下のシート：コピー・貼り付け・区間を消す・ここから区間（iPadで区間を選ぶ） */
export function RangeTools({ editor }: { editor: EditorStore }) {
  const sel = useStore(editor, (s) => s.selection);
  const hasClip = useStore(editor, (s) => !!s.clip);
  const picking = useStore(editor, (s) => s.rangeFrom !== null);
  const st = () => editor.getState();
  if (sel.kind === 'cursor') return null;
  return (
    <div className="range-tools" role="group" aria-label="区間の操作" data-testid="range-tools">
      {sel.kind === 'items' && (
        <button type="button" data-testid="range-start" aria-pressed={picking} onClick={() => st().startRange()}>
          {picking ? '終わりの音を選んでください' : 'ここから区間'}
        </button>
      )}
      <button type="button" data-testid="copy" title={`コピー（${MOD}C）`} onClick={() => st().copy()}>
        コピー
      </button>
      <button type="button" data-testid="paste" title={`貼り付け（${MOD}V）`} disabled={!hasClip} onClick={() => st().paste()}>
        貼り付け
      </button>
      {sel.kind === 'range' && (
        <button
          type="button"
          data-testid="range-delete"
          title="区間を消す（Delete）"
          onClick={() => st().run({ type: 'range.delete', from: sel.from, to: sel.to, mode: st().mode })}
        >
          区間を消す
        </button>
      )}
    </div>
  );
}
