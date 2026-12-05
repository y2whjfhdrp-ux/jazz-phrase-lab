// フレーズ名（D1）。押すと入力欄になり、Enterか欄の外を押すと決まる。Escでやめる。
// 入力欄の中の文字キーは楽譜の入力に使われない（input/keyboard.ts が入力欄を無視する）。
import { useState } from 'react';

export function TitleEditor({ title, onRename }: { title: string; onRename(t: string): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null)
    return (
      <h1 className="title">
        <button type="button" className="title-button" data-testid="title" title="名前を変える" onClick={() => setDraft(title)}>
          {title}
        </button>
      </h1>
    );
  const done = () => {
    onRename(draft);
    setDraft(null);
  };
  return (
    <h1 className="title">
      <input
        className="title-input"
        data-testid="title-input"
        aria-label="フレーズ名"
        autoFocus
        maxLength={80}
        value={draft}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') done();
          if (e.key === 'Escape') setDraft(null);
          e.stopPropagation();
        }}
      />
    </h1>
  );
}
