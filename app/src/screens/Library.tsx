// 簡易ライブラリ（D1）。フレーズの一覧（新しい順）・新規作成・開く・複製・削除。
// Phase 2：検索欄（L2）・読込ボタン（X1）・一覧（L1）は screens/library/ の別ファイルに分けた（各作業は自分のファイルだけを書く）。
// 見た目はデザインの決まり（app/docs/Design.md、Phase 4 V3）に沿う。
// Phase 5 Q0：一覧の見せ方の切り替え（すべて｜コレクション｜まとめて見る）の差し込み口を足した。中身は screens/library/slots.tsx（C1・C2）。
// Phase 5 D1：「選んでPDF」。行を押した順に選び、印刷用ページ（#/print）を開く。
// Phase 5 C1：「選んでPDF」を「選ぶ」にし、選んだ後の帯に「PDFにする」と「コレクションに入れる」を並べた。
//   一覧の見せ方（すべて｜コレクション）はこのタブの中で覚え、戻ったときに前の見せ方に戻す。「すべて」から開いたら「順に開く」を終える。
import { useCallback, useEffect, useState } from 'react';
import { METERS, MAX_NORMAL_MEASURES, type Meter } from '../core/model/tick';
import { go } from '../library/route';
import { DEFAULT_NEW, createPhrase, duplicatePhrase, listPhrases, type LibraryItem, type NewPhraseOptions } from '../library/phrases';
import type { PhraseStore } from '../storage/types';
import { ImportButton } from './library/ImportButton';
import { PhraseList } from './library/PhraseList';
import { SearchBox } from './library/SearchBox';
import { CollectionsView, GroupsView, LibraryViewSwitch, type LibraryView } from './library/slots';
import { AddToCollection } from './library/CollectionsView';
import { loadPlace, savePlace, saveWalk } from '../library/collections';
import { LibraryLinks } from './settings/LibraryLinks';
import { Icon } from '../ui/Icon';
import { KEY_LABELS, lenLabel, pickupChoices } from './MeasureTools';

export function Library({ store, onOpen }: { store: PhraseStore; onOpen(id: string): void }) {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [message, setMessage] = useState('');
  const [creating, setCreating] = useState(false);
  /** 検索・絞り込みの結果（L2）。null なら全部 */
  const [filtered, setFiltered] = useState<LibraryItem[] | null>(null);
  /** 一覧の見せ方（Phase 5 C1・C2） */
  const [view, setViewState] = useState<LibraryView>(() => loadPlace().view);
  const setView = (v: LibraryView) => {
    setViewState(v);
    savePlace({ ...loadPlace(), view: v });
  };
  /** 選んだフレーズをコレクションに入れる欄を出しているか（C1） */
  const [adding, setAdding] = useState(false);
  /** 「すべて」の一覧・新規作成から開くときは「順に開く」を終える（C1） */
  const openPlain = (id: string) => {
    saveWalk(null);
    onOpen(id);
  };
  /** PDFにするフレーズを選んでいるあいだ、選んだid（押した順）。null なら選んでいない（D1） */
  const [picked, setPicked] = useState<string[] | null>(null);
  const togglePick = (id: string) => setPicked((p) => (p ? (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]) : p));

  const reload = useCallback(async () => {
    try {
      setItems(await listPhrases(store));
    } catch (e) {
      setMessage(`一覧を読めません：${(e as Error).message}`);
      setItems([]);
    }
  }, [store]);
  useEffect(() => void reload(), [reload]);
  // 別のタブ・同期の取り込みで変わったら読み直す
  useEffect(() => store.subscribe(null, () => void reload()), [store, reload]);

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
          <Icon name="plus" />
          新規作成
        </button>
        <ImportButton store={store} onOpen={onOpen} onMessage={setMessage} />
        {view === 'all' && !!items?.length && (
          <button
            type="button"
            data-testid="library-pick"
            aria-pressed={picked !== null}
            onClick={() => {
              setPicked(picked ? null : []);
              setAdding(false);
            }}
          >
            <Icon name="select" />
            選ぶ
          </button>
        )}
        <LibraryLinks store={store} />
      </header>
      <LibraryViewSwitch view={view} onChange={setView} />
      {items && view === 'all' && <SearchBox items={items} onFilter={setFiltered} />}

      {picked && view === 'all' && (
        <div className="pick-bar" role="region" aria-label="PDFにするフレーズを選ぶ" data-testid="pick-bar">
          <span data-testid="pick-count">{picked.length ? `${picked.length}件を選びました（押した順に並べます）` : 'フレーズを押して選んでください（PDFにする・コレクションに入れる）'}</span>
          <button type="button" data-testid="pick-pdf" disabled={!picked.length} onClick={() => go({ name: 'print', ids: picked, opts: {} })}>
            <Icon name="pdf" />
            PDFにする
          </button>
          <button type="button" data-testid="pick-collection" aria-pressed={adding} disabled={!picked.length} onClick={() => setAdding(!adding)}>
            <Icon name="plus" />
            コレクションに入れる
          </button>
          <button
            type="button"
            data-testid="pick-cancel"
            onClick={() => {
              setPicked(null);
              setAdding(false);
            }}
          >
            やめる
          </button>
          {adding && items && picked.length > 0 && (
            <AddToCollection
              items={items}
              ids={picked}
              store={store}
              onCancel={() => setAdding(false)}
              onDone={(m) => {
                setMessage(m);
                setAdding(false);
                setPicked(null);
              }}
            />
          )}
        </div>
      )}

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
              openPlain(p.id);
            } catch (e) {
              setMessage(`作れません：${(e as Error).message}`);
            }
          }}
        />
      )}

      {items === null ? (
        <p className="status">読み込み中…</p>
      ) : view === 'collections' ? (
        <CollectionsView items={items} store={store} onOpen={onOpen} />
      ) : view === 'groups' ? (
        <GroupsView items={items} store={store} onOpen={onOpen} />
      ) : items.length === 0 ? (
        <p className="empty" data-testid="library-empty">
          まだフレーズがありません。「新規作成」から始めましょう。
        </p>
      ) : (
        <PhraseList
          items={filtered ?? items}
          store={store}
          onOpen={openPlain}
          picked={view === 'all' ? picked : null}
          onPick={togglePick}
          onDuplicate={(it) => act(() => duplicatePhrase(store, it.id), '複製しました')}
          onTrash={(it) => act(() => store.trash(it.id), `「${it.title}」をゴミ箱に入れました`)}
        />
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
