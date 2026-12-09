// ゴミ箱（#/trash）：ゴミ箱に入れたフレーズの一覧と「戻す」（L3、設計§5.3）。
// PhraseStore の heads()（deleted: true のもの）と restore を使う。完全に消す操作はPhase 2では作らない。
// ゴミ箱に入れた日時は記録していないので、最後に編集した日時を出し、その新しい順に並べる。
// 楽譜のプレビューは出さない（軽く表示するため。名前と日時で十分見分けられる）。
import { useCallback, useEffect, useState } from 'react';
import type { PhraseHead, PhraseStore } from '../../storage/types';
import { Icon } from '../../ui/Icon';
import './settings.css';

const when = (iso: string) =>
  new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function Trash({ store }: { store: PhraseStore }) {
  const [items, setItems] = useState<PhraseHead[] | null>(null);
  const [message, setMessage] = useState<{ text: string; openId?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const all = await store.heads();
    setItems(all.filter((h) => h.deleted).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0)));
  }, [store]);
  useEffect(() => void reload(), [reload]);
  // 別のタブ・同期の取り込みで変わったら読み直す
  useEffect(() => store.subscribe(null, () => void reload()), [store, reload]);

  const restore = async (h: PhraseHead) => {
    setBusy(h.id);
    try {
      await store.restore(h.id);
      setMessage({ text: `「${h.title}」を一覧に戻しました。`, openId: h.id });
    } catch (e) {
      setMessage({ text: `戻せませんでした：${(e as Error).message}` });
    }
    setBusy(null);
    await reload();
  };

  return (
    <main className="library trash" data-testid="screen-trash">
      <header className="topbar">
        <a className="back link-button" href="#/" data-testid="back">
          <Icon name="back" />
          一覧
        </a>
        <h1 className="title">ゴミ箱</h1>
      </header>
      <p className="status">ゴミ箱のフレーズは消えずに残っています。「戻す」で一覧に戻せます（ほかの端末にも同期されます）。</p>
      {message && (
        <p className="message" role="status" data-testid="trash-message">
          {message.text}
          {message.openId && (
            <>
              {' '}
              <a href={`#/phrase/${encodeURIComponent(message.openId)}`} data-testid="trash-open">
                開く
              </a>
            </>
          )}
        </p>
      )}
      {items === null ? (
        <p className="status">読み込み中…</p>
      ) : items.length === 0 ? (
        <p className="empty" data-testid="trash-empty">
          ゴミ箱は空です。
        </p>
      ) : (
        <ul className="trash-list" data-testid="trash-list">
          {items.map((h) => (
            <li key={h.id} data-testid="trash-row" data-id={h.id}>
              <span className="trash-name">
                <span className="trash-title">{h.title || '（名前なし）'}</span>
                <span className="trash-when">最後の編集 {when(h.updatedAt)}</span>
                {h.readOnly && <span className="trash-when">新しい版のアプリで保存されたので、ここでは戻せません（アプリを更新してください）</span>}
              </span>
              <button type="button" data-testid="trash-restore" disabled={busy !== null || h.readOnly} onClick={() => void restore(h)}>
                <Icon name="restore" />
                {busy === h.id ? '戻しています…' : '戻す'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
