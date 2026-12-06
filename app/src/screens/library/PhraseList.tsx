// ライブラリの一覧（D1の最小版）。L1がこのファイルを本格版（楽譜のプレビュー・同期の状態・遅延描画）に書き換える。
// 一覧は要約（heads）だけで作る。読めないデータは理由、新しい版のデータは「🔒 読むだけ」を出す。
import { useState } from 'react';
import type { LibraryItem } from '../../library/phrases';

const when = (iso: string) =>
  new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export interface PhraseListProps {
  items: LibraryItem[];
  onOpen(id: string): void;
  onDuplicate(item: LibraryItem): void;
  /** ゴミ箱に入れる（中身は残る。戻すのはゴミ箱の画面：L3） */
  onTrash(item: LibraryItem): void;
}

export function PhraseList({ items, onOpen, onDuplicate, onTrash }: PhraseListProps) {
  /** 「本当にゴミ箱へ」を出している行 */
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <ul className="phrase-list" data-testid="phrase-list">
      {items.map((it) => (
        <li
          key={it.id}
          data-testid="phrase-row"
          data-id={it.id}
          data-broken={it.problem ? 'true' : undefined}
          data-readonly={it.readOnly ? 'true' : undefined}
        >
          <button type="button" className="open" disabled={!!it.problem} onClick={() => onOpen(it.id)} data-testid="phrase-open">
            <span className="name">{it.title}</span>
            <span className="when">{when(it.updatedAt)}</span>
          </button>
          {it.problem && <span className="problem">{it.problem}</span>}
          {it.readOnly && (
            <span className="problem" data-testid="phrase-readonly">
              🔒 読むだけ（アプリを更新してください）
            </span>
          )}
          {!it.problem && !it.readOnly && (
            <button type="button" data-testid="phrase-duplicate" onClick={() => onDuplicate(it)}>
              複製
            </button>
          )}
          {it.readOnly ? null : confirming === it.id ? (
            <>
              <button
                type="button"
                className="danger"
                data-testid="phrase-delete-confirm"
                onClick={() => {
                  setConfirming(null);
                  onTrash(it);
                }}
              >
                ゴミ箱に入れる
              </button>
              <button type="button" data-testid="phrase-delete-cancel" onClick={() => setConfirming(null)}>
                やめる
              </button>
            </>
          ) : (
            <button type="button" data-testid="phrase-delete" onClick={() => setConfirming(it.id)}>
              ゴミ箱へ
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
