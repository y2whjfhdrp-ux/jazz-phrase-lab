// 簡易ライブラリ（D1）。フレーズの一覧（新しい順）・新規作成・開く・複製・削除。
// 本格版（プレビュー・検索・メタデータ）はPhase 2。見た目の作り込みはMVP前後にまとめて検討する。
import { useCallback, useEffect, useState } from 'react';
import { METERS, MAX_NORMAL_MEASURES, type Meter } from '../core/model/tick';
import { DEFAULT_NEW, createPhrase, duplicatePhrase, listPhrases, type LibraryItem, type NewPhraseOptions } from '../library/phrases';
import type { PhraseStore } from '../storage/types';
import { KEY_LABELS, lenLabel, pickupChoices } from './MeasureTools';

const when = (iso: string) =>
  new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function Library({ store, onOpen }: { store: PhraseStore; onOpen(id: string): void }) {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [message, setMessage] = useState('');
  const [creating, setCreating] = useState(false);
  /** 「本当に削除」を出している行 */
  const [confirming, setConfirming] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setItems(await listPhrases(store));
    } catch (e) {
      setMessage(`一覧を読めません：${(e as Error).message}`);
      setItems([]);
    }
  }, [store]);
  useEffect(() => void reload(), [reload]);

  const act = async (f: () => Promise<unknown>, done = '') => {
    try {
      await f();
      setMessage(done);
    } catch (e) {
      setMessage((e as Error).message);
    }
    await reload();
  };

  return (
    <main className="library" data-testid="library">
      <header className="topbar">
        <h1 className="title">フレーズ</h1>
        <button type="button" className="primary" data-testid="library-new" onClick={() => setCreating(true)} disabled={creating}>
          ＋ 新規作成
        </button>
      </header>

      {message && (
        <p className="message" role="alert" data-testid="library-message">
          {message}
        </p>
      )}

      {creating && (
        <NewPhraseForm
          onCancel={() => setCreating(false)}
          onCreate={async (o) => {
            try {
              const p = await createPhrase(store, o);
              onOpen(p.id);
            } catch (e) {
              setMessage(`作れません：${(e as Error).message}`);
            }
          }}
        />
      )}

      {items === null ? (
        <p className="status">読み込み中…</p>
      ) : items.length === 0 ? (
        <p className="empty" data-testid="library-empty">
          まだフレーズがありません。「＋ 新規作成」から始めましょう。
        </p>
      ) : (
        <ul className="phrase-list" data-testid="phrase-list">
          {items.map((it) => (
            <li key={it.id} data-testid="phrase-row" data-id={it.id} data-broken={it.problem ? 'true' : undefined}>
              <button type="button" className="open" disabled={!!it.problem} onClick={() => onOpen(it.id)} data-testid="phrase-open">
                <span className="name">{it.title}</span>
                <span className="when">{when(it.updatedAt)}</span>
              </button>
              {it.problem && <span className="problem">{it.problem}</span>}
              {!it.problem && (
                <button type="button" data-testid="phrase-duplicate" onClick={() => act(() => duplicatePhrase(store, it.id), '複製しました')}>
                  複製
                </button>
              )}
              {confirming === it.id ? (
                <>
                  <button
                    type="button"
                    className="danger"
                    data-testid="phrase-delete-confirm"
                    onClick={() => {
                      setConfirming(null);
                      void act(() => store.remove(it.id), `「${it.title}」を削除しました`);
                    }}
                  >
                    本当に削除
                  </button>
                  <button type="button" data-testid="phrase-delete-cancel" onClick={() => setConfirming(null)}>
                    やめる
                  </button>
                </>
              ) : (
                <button type="button" data-testid="phrase-delete" onClick={() => setConfirming(it.id)}>
                  削除
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function NewPhraseForm({ onCreate, onCancel }: { onCreate(o: NewPhraseOptions): void; onCancel(): void }) {
  const [o, setO] = useState<NewPhraseOptions>(DEFAULT_NEW);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<NewPhraseOptions>) => setO((x) => ({ ...x, ...p }));
  const pickups = pickupChoices(o.time);

  return (
    <form
      className="new-phrase"
      data-testid="new-phrase"
      aria-label="新規作成"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        onCreate(o);
      }}
    >
      <label>
        名前
        <input
          data-testid="new-title"
          value={o.title}
          onChange={(e) => set({ title: e.target.value })}
          onFocus={(e) => e.target.select()}
          maxLength={80}
        />
      </label>
      <label>
        拍子
        <select
          data-testid="new-time"
          value={o.time}
          // 拍子を変えて弱起が1小節以上になったら、弱起をなしに戻す
          onChange={(e) => {
            const time = e.target.value as Meter;
            set({ time, pickup: o.pickup && pickupChoices(time).includes(o.pickup) ? o.pickup : null });
          }}
        >
          {METERS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        調号
        <select data-testid="new-key" value={o.fifths} onChange={(e) => set({ fifths: Number(e.target.value) })}>
          {Object.keys(KEY_LABELS)
            .map(Number)
            .sort((a, b) => a - b)
            .map((f) => (
              <option key={f} value={f}>
                {KEY_LABELS[f]}
              </option>
            ))}
        </select>
      </label>
      <label>
        音部記号
        <select data-testid="new-clef" value={o.clef} onChange={(e) => set({ clef: e.target.value as 'treble' | 'bass' })}>
          <option value="treble">ト音記号</option>
          <option value="bass">ヘ音記号</option>
        </select>
      </label>
      <label>
        弱起
        <select data-testid="new-pickup" value={o.pickup ?? 0} onChange={(e) => set({ pickup: Number(e.target.value) || null })}>
          <option value={0}>なし</option>
          {pickups.map((l) => (
            <option key={l} value={l}>
              {lenLabel(l)}
            </option>
          ))}
        </select>
      </label>
      <label>
        小節数
        <select data-testid="new-measures" value={o.measures} onChange={(e) => set({ measures: Number(e.target.value) })}>
          {Array.from({ length: MAX_NORMAL_MEASURES }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <div className="actions">
        <button type="submit" className="primary" data-testid="new-create" disabled={busy}>
          作って開く
        </button>
        <button type="button" onClick={onCancel} data-testid="new-cancel">
          やめる
        </button>
      </div>
    </form>
  );
}
