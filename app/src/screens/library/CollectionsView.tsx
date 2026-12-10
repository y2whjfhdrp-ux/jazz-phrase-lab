// コレクションの画面（Phase 5 C1、設計§5.1）。一覧の「コレクション」で、一覧の代わりに出る。
// - コレクションの一覧（名前・件数）→ 1つ開くと、中のフレーズを並び順で見せる。
// - 開いたコレクション：↑↓で並べ替え（動かす1件だけを書き換える）・名前を変える（既にある名前なら確認してまとめる）・外す・
//   「PDFにする」（印刷用ページ #/print、並び順のまま）・「順に開く」（フレーズの上に前へ・次へ。CollectionWalk）。
// - 一覧で選んだフレーズを入れる帯の部品 AddToCollection もここに置く（Library.tsx の「選ぶ」の帯から使う）。
// データは各フレーズの meta.collections だけ（library/collections.ts）。保存すると一覧が読み直され（store.subscribe）、ここも描き直される。
import { useEffect, useId, useState } from 'react';
import {
  addMany,
  collectionsOf,
  loadPlace,
  membersOf,
  moveMember,
  removeEntry,
  renamePlan,
  saveCollections,
  savePlace,
  saveWalk,
  sameName,
  wouldMerge,
} from '../../library/collections';
import type { LibraryItem } from '../../library/phrases';
import { go } from '../../library/route';
import type { PhraseStore } from '../../storage/types';
import { Icon } from '../../ui/Icon';
import type { LibraryViewProps } from './slots';
import './collections.css';

const usable = (it: LibraryItem) => !it.readOnly && !it.problem;

export function CollectionsView({ items, store, onOpen }: LibraryViewProps) {
  const [open, setOpenState] = useState<string | null>(() => loadPlace().open);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const setOpen = (name: string | null) => {
    setOpenState(name);
    setMessage('');
    savePlace({ ...loadPlace(), view: 'collections', open: name });
  };

  const list = collectionsOf(items);
  const current = open ? list.find((c) => sameName(c.name, open)) : undefined;

  const run = async (f: () => Promise<string>) => {
    setBusy(true);
    try {
      setMessage(await f());
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!current) {
    return (
      <section className="collections" aria-label="コレクション" data-testid="collections">
        {message && (
          <p className="message" role="status" data-testid="collections-message">
            {message}
          </p>
        )}
        {list.length === 0 ? (
          <p className="empty" data-testid="collections-empty">
            コレクションはまだありません。フレーズの「情報」の「コレクション」の欄か、一覧の「選ぶ」→「コレクションに入れる」で作れます。
          </p>
        ) : (
          <ul className="collection-list">
            {list.map((c) => (
              <li key={c.name}>
                <button type="button" className="collection-row" data-testid="collection-row" onClick={() => setOpen(c.name)}>
                  <span className="collection-title">{c.name}</span>
                  <span className="collection-count" data-testid="collection-count">
                    {c.count}件
                  </span>
                  <Icon name="next" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  const name = current.name;
  const members = membersOf(items, name);
  const openIds = members.filter((m) => !m.item.problem).map((m) => m.item.id);
  const openMember = (id: string) => {
    saveWalk({ name, ids: openIds });
    onOpen(id);
  };

  const move = (index: number, dir: -1 | 1) =>
    run(async () => {
      for (const ch of moveMember(members, index, dir)) {
        await saveCollections(store, ch.id, (es) => es.map((e) => (sameName(e.name, name) ? { ...e, order: ch.order } : e)));
      }
      return '';
    });

  const remove = (it: LibraryItem) =>
    run(async () => {
      await saveCollections(store, it.id, (es) => removeEntry(es, name));
      if (members.length === 1) setOpen(null);
      return members.length === 1 ? `「${it.title}」を外しました。「${name}」は空になったのでなくなりました` : `「${it.title}」を「${name}」から外しました`;
    });

  return (
    <section className="collections" aria-label={`コレクション ${name}`} data-testid="collection">
      <div className="collection-head">
        <button type="button" data-testid="collection-back" onClick={() => setOpen(null)}>
          <Icon name="back" />
          コレクション一覧
        </button>
        <h2 className="collection-name" data-testid="collection-name">
          {name}
        </h2>
        <span className="collection-count">{members.length}件</span>
      </div>
      <div className="collection-actions">
        <button type="button" className="primary" data-testid="collection-walk" disabled={!openIds.length} onClick={() => openMember(openIds[0]!)}>
          <Icon name="play" />
          順に開く
        </button>
        <button type="button" data-testid="collection-pdf" disabled={!openIds.length} onClick={() => go({ name: 'print', ids: openIds, opts: {} })}>
          <Icon name="pdf" />
          PDFにする
        </button>
        <Rename
          name={name}
          items={items}
          busy={busy}
          onRename={(to) =>
            run(async () => {
              const plan = renamePlan(items, name, to);
              const merging = wouldMerge(items, name, to);
              let skipped = 0;
              for (const [id, entries] of plan) {
                const it = items.find((x) => x.id === id)!;
                if (!usable(it)) {
                  skipped++;
                  continue;
                }
                await saveCollections(store, id, () => entries);
              }
              const target = merging ? (collectionsOf(items).find((c) => sameName(c.name, to))?.name ?? to.trim()) : to.trim();
              setOpen(target);
              const done = merging ? `「${name}」を「${target}」にまとめました` : `名前を「${target}」に変えました`;
              return skipped ? `${done}（読むだけ・壊れたフレーズ${skipped}件は変えられませんでした）` : done;
            })
          }
        />
      </div>
      {message && (
        <p className="message" role="status" data-testid="collection-message">
          {message}
        </p>
      )}
      <ol className="collection-members">
        {members.map((m, i) => {
          const ok = usable(m.item);
          return (
            <li key={m.item.id} data-testid="collection-member">
              <span className="member-no">{i + 1}</span>
              <button type="button" className="member-open" data-testid="member-open" disabled={!!m.item.problem} onClick={() => openMember(m.item.id)}>
                <span className="member-title">{m.item.title}</span>
                {m.item.meta.performer && <span className="member-sub">{m.item.meta.performer}</span>}
                {!ok && <span className="member-sub">{m.item.problem ? '開けません' : '読むだけ'}</span>}
              </button>
              <button type="button" aria-label={`「${m.item.title}」を1つ上へ`} title="1つ上へ" data-testid="member-up" disabled={busy || !ok || i === 0} onClick={() => move(i, -1)}>
                <Icon name="up" />
              </button>
              <button
                type="button"
                aria-label={`「${m.item.title}」を1つ下へ`}
                title="1つ下へ"
                data-testid="member-down"
                disabled={busy || !ok || i === members.length - 1}
                onClick={() => move(i, 1)}
              >
                <Icon name="down" />
              </button>
              <button type="button" aria-label={`「${m.item.title}」をこのコレクションから外す`} data-testid="member-remove" disabled={busy || !ok} onClick={() => remove(m.item)}>
                <Icon name="close" />
                外す
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** 名前を変える。既にあるほかのコレクションの名前なら「まとめますか？」と確かめる */
function Rename({ name, items, busy, onRename }: { name: string; items: LibraryItem[]; busy: boolean; onRename(to: string): void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    setEditing(false);
    setConfirm(false);
    setDraft(name);
  }, [name]);
  if (!editing) {
    return (
      <button type="button" data-testid="collection-rename" disabled={busy} onClick={() => setEditing(true)}>
        <Icon name="edit" />
        名前を変える
      </button>
    );
  }
  const to = draft.trim();
  const submit = () => {
    if (!to || to === name) return setEditing(false);
    if (wouldMerge(items, name, to) && !confirm) return setConfirm(true);
    onRename(to);
  };
  return (
    <form
      className="collection-rename"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <input
        aria-label="新しい名前"
        data-testid="collection-rename-input"
        value={draft}
        maxLength={60}
        autoFocus
        onChange={(e) => {
          setDraft(e.target.value);
          setConfirm(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setEditing(false);
          e.stopPropagation();
        }}
      />
      {confirm ? (
        <>
          <span role="alert" data-testid="collection-merge-note">
            「{collectionsOf(items).find((c) => sameName(c.name, to))?.name ?? to}」はもうあります。まとめますか？
          </span>
          <button type="submit" className="primary" data-testid="collection-merge-yes" disabled={busy}>
            まとめる
          </button>
        </>
      ) : (
        <button type="submit" className="primary" data-testid="collection-rename-ok" disabled={busy || !to}>
          決める
        </button>
      )}
      <button type="button" data-testid="collection-rename-cancel" onClick={() => setEditing(false)}>
        やめる
      </button>
    </form>
  );
}

/**
 * 一覧で選んだフレーズをコレクションに入れる（Library.tsx の「選ぶ」の帯から）。
 * 既にあるコレクションから選ぶか、新しい名前を書く。選んだ順に、そのコレクションの最後へ
 */
export function AddToCollection({
  items,
  ids,
  store,
  onDone,
  onCancel,
}: {
  items: LibraryItem[];
  ids: string[];
  store: PhraseStore;
  onDone(message: string): void;
  onCancel(): void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const listId = useId();
  const names = collectionsOf(items).map((c) => c.name);
  const usableIds = ids.filter((id) => {
    const it = items.find((x) => x.id === id);
    return it && usable(it);
  });
  return (
    <form
      className="add-to-collection"
      aria-label="コレクションに入れる"
      data-testid="add-to-collection"
      onSubmit={async (e) => {
        e.preventDefault();
        const n = name.trim();
        if (!n || busy) return;
        setBusy(true);
        try {
          const shown = names.find((x) => sameName(x, n)) ?? n;
          const count = await addMany(store, items, usableIds, n);
          const skipped = ids.length - usableIds.length;
          const already = usableIds.length - count;
          onDone(
            `${count}件を「${shown}」に入れました` +
              (already ? `（${already}件はもう入っていました）` : '') +
              (skipped ? `（読むだけ・壊れたフレーズ${skipped}件は入れられませんでした）` : ''),
          );
        } catch (err) {
          onDone((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        コレクション
        <input
          data-testid="add-collection-name"
          value={name}
          list={listId}
          maxLength={60}
          placeholder="選ぶか、新しい名前"
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onCancel();
            e.stopPropagation();
          }}
        />
      </label>
      <datalist id={listId}>
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {names.length > 0 && (
        <div className="add-choices" data-testid="add-collection-choices">
          {names.slice(0, 12).map((n) => (
            <button key={n} type="button" aria-pressed={sameName(n, name)} onClick={() => setName(n)}>
              {n}
            </button>
          ))}
        </div>
      )}
      <button type="submit" className="primary" data-testid="add-collection-ok" disabled={busy || !name.trim() || !usableIds.length}>
        <Icon name="plus" />
        {ids.length}件を入れる
      </button>
      <button type="button" data-testid="add-collection-cancel" onClick={onCancel}>
        やめる
      </button>
    </form>
  );
}
