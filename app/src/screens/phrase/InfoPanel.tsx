// フレーズ画面の「情報」（Phase 2 L2、設計§5.2）：メタデータの編集。
// PC（幅が広くマウス）は右のパネル、iPadは下から出るシート。中身の部品は同じ。
// 決まったこと（2026-12-07 了解）：文字は欄を離れたとき（またはEnter）に決まり、自動保存される。Undoの対象にはしない。
// スケール・技法・タグ・演奏者は、今までに入れた値を候補に出す。コード進行は楽譜から自動で作るので表示だけ。
// Phase 5 C1：「コレクション」の欄（タグと同じ入れ方。新しく入れたらそのコレクションの最後）。
// 参考音源は「URL・開始時刻・メモ」。「▶ 1:23から聴く」で新しいタブに開く（YouTubeは t=秒 を付ける）。
import { Icon } from '../../ui/Icon';
import { useEffect, useLayoutEffect, useState } from 'react';
import { useStore } from 'zustand';
import { facetValues, fold, type FacetKey } from '../../library/search';
import { collectionsOf, entriesOf, withNames } from '../../library/collections';
import type { LibraryItem } from '../../library/phrases';
import { formatStart, listenLabel, openTarget, parseStart, parseUrl } from '../../library/references';
import type { Meta, Reference } from '../../storage/types';
import { useSidePanel } from '../view-settings';
import type { SlotProps } from './slots';
import './info-panel.css';

export function InfoButton({ editor, phrases }: SlotProps) {
  const [open, setOpen] = useState(false);
  const id = useStore(editor, (s) => s.phrase?.id ?? null);
  // 別のフレーズを開いたら閉じる
  useEffect(() => setOpen(false), [id]);
  if (!id) return null;
  return (
    <>
      <button type="button" data-testid="info-open" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="info" />
        情報
      </button>
      {open && <InfoPanel key={id} {...{ editor, phrases }} onClose={() => setOpen(false)} />}
    </>
  );
}

type Candidates = Record<FacetKey, string[]>;
const NO_CANDIDATES: Candidates = { tags: [], performer: [], scales: [], techniques: [] };

function InfoPanel({ editor, phrases, onClose }: SlotProps & { onClose(): void }) {
  const side = useSidePanel();
  const meta = useStore(editor, (s) => s.phrase!.meta);
  const readOnly = useStore(editor, (s) => s.readOnly);
  const [cands, setCands] = useState<Candidates>(NO_CANDIDATES);
  /** 一覧の要約（コレクションの候補と、新しく入れるときの並び順に使う：C1） */
  const [heads, setHeads] = useState<LibraryItem[]>([]);
  // PCの右パネルは上のバーの下から出す（保存・再生のボタンを隠さない）
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    if (!side) return;
    const bar = document.querySelector('[data-testid="edit-tab"] .topbar');
    setTop(bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0);
  }, [side]);

  // 候補：今までに入れた値（ゴミ箱の中は除く）
  useEffect(() => {
    let alive = true;
    void phrases.heads().then((hs) => {
      if (!alive) return;
      const items = hs.filter((h) => !h.deleted);
      setHeads(items);
      setCands({
        tags: facetValues(items, 'tags').map((v) => v.value),
        performer: facetValues(items, 'performer').map((v) => v.value),
        scales: facetValues(items, 'scales').map((v) => v.value),
        techniques: facetValues(items, 'techniques').map((v) => v.value),
      });
    });
    return () => {
      alive = false;
    };
  }, [phrases]);

  const change = (p: Partial<Meta>) => editor.getState().setMeta({ ...editor.getState().phrase!.meta, ...p });

  return (
    <aside
      className={`info-panel ${side ? 'info-side' : 'info-sheet'}`}
      style={side ? { top } : undefined}
      aria-label="情報"
      data-testid="info-panel"
    >
      <div className="info-head">
        <h2>情報</h2>
        <button type="button" onClick={onClose} data-testid="info-close">
          閉じる
        </button>
      </div>
      {readOnly && <p className="info-note">読むだけのフレーズなので、情報は変えられません。</p>}
      <TextField label="演奏者" testId="info-performer" value={meta.performer} list={cands.performer} disabled={readOnly} onCommit={(v) => change({ performer: v })} />
      <TextField label="出典曲" testId="info-song" value={meta.song} disabled={readOnly} onCommit={(v) => change({ song: v })} />
      <TextField label="アルバム" testId="info-album" value={meta.album} disabled={readOnly} onCommit={(v) => change({ album: v })} />
      <ChipsField label="スケール" testId="info-scales" values={meta.scales} list={cands.scales} disabled={readOnly} onCommit={(v) => change({ scales: v })} />
      <ChipsField label="技法" testId="info-techniques" values={meta.techniques} list={cands.techniques} disabled={readOnly} onCommit={(v) => change({ techniques: v })} />
      <ChipsField label="タグ" testId="info-tags" values={meta.tags} list={cands.tags} disabled={readOnly} onCommit={(v) => change({ tags: v })} />
      <ChipsField
        label="コレクション"
        testId="info-collections"
        values={entriesOf(meta).map((e) => e.name)}
        list={collectionsOf(heads).map((c) => c.name)}
        disabled={readOnly}
        onCommit={async (v) => {
          // 書き方そろえと並び順は、その時の一覧の要約で決める（パネルを開いた直後で候補がまだ読めていなくても正しく）
          const items = (await phrases.heads()).filter((h) => !h.deleted);
          const p = editor.getState().phrase;
          if (!p) return;
          const next = withNames(entriesOf(p.meta), v, items, p.id);
          const { collections: _, ...rest } = p.meta;
          editor.getState().setMeta(next.length ? { ...rest, collections: next } : rest);
        }}
      />
      <div className="info-field">
        <span className="info-label">コード進行（楽譜から自動）</span>
        <span className="info-progression" data-testid="info-progression">
          {meta.progression || '（コードはまだありません）'}
        </span>
      </div>
      <References values={meta.references} disabled={readOnly} onCommit={(v) => change({ references: v })} />
    </aside>
  );
}

/** 1行の文字。欄を離れたとき・Enterで決まる。Escで元に戻す */
function TextField({
  label,
  testId,
  value,
  list,
  disabled,
  onCommit,
}: {
  label: string;
  testId: string;
  value: string;
  list?: string[];
  disabled: boolean;
  onCommit(v: string): void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const listId = list ? `${testId}-list` : undefined;
  const commit = () => {
    const v = draft.trim();
    if (v !== value) onCommit(v);
    else setDraft(value);
  };
  return (
    <label className="info-field">
      <span className="info-label">{label}</span>
      <input
        data-testid={testId}
        value={draft}
        disabled={disabled}
        list={listId}
        maxLength={200}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(value);
          e.stopPropagation();
        }}
      />
      {list && <Datalist id={listId!} values={list} />}
    </label>
  );
}

function Datalist({ id, values, exclude = [] }: { id: string; values: string[]; exclude?: string[] }) {
  const ex = new Set(exclude.map(fold));
  return (
    <datalist id={id}>
      {values
        .filter((v) => !ex.has(fold(v)))
        .slice(0, 200)
        .map((v) => (
          <option key={v} value={v} />
        ))}
    </datalist>
  );
}

/** 複数の値（スケール・技法・タグ）。入れてEnter（または「、」「,」）で1つ足す。×のボタンで外す。同じもの（大文字・小文字・全角半角の違い）は重ねない */
function ChipsField({
  label,
  testId,
  values,
  list,
  disabled,
  onCommit,
}: {
  label: string;
  testId: string;
  values: string[];
  list: string[];
  disabled: boolean;
  onCommit(v: string[]): void;
}) {
  const [draft, setDraft] = useState('');
  const listId = `${testId}-list`;
  const add = (text: string) => {
    const have = new Set(values.map(fold));
    const next = [...values];
    for (const raw of text.split(/[,、，]/)) {
      const v = raw.trim();
      if (!v || have.has(fold(v))) continue;
      have.add(fold(v));
      next.push(v);
    }
    setDraft('');
    if (next.length !== values.length) onCommit(next);
  };
  return (
    <div className="info-field" data-testid={testId}>
      <span className="info-label">{label}</span>
      <div className="chips">
        {values.map((v) => (
          <span className="chip" key={v} data-testid="chip">
            {v}
            {!disabled && (
              <button type="button" aria-label={`${v}を外す`} title={`${v}を外す`} data-testid="chip-remove" onClick={() => onCommit(values.filter((x) => x !== v))}>
                <Icon name="close" size={16} />
              </button>
            )}
          </span>
        ))}
        {!disabled && (
          <input
            data-testid={`${testId}-input`}
            aria-label={`${label}を足す`}
            placeholder="足す…"
            value={draft}
            list={listId}
            maxLength={60}
            onChange={(e) => {
              const v = e.target.value;
              // 候補から選んだとき（iPadでは候補を押すと欄に入る）や「、」を打ったときはすぐ足す
              if (/[,、，]$/.test(v)) add(v);
              else setDraft(v);
            }}
            onBlur={() => draft.trim() && add(draft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add(draft);
              if (e.key === 'Escape') setDraft('');
              e.stopPropagation();
            }}
          />
        )}
      </div>
      <Datalist id={listId} values={list} exclude={values} />
    </div>
  );
}

/** 画面の上での参考音源の1行（開始時刻は打った文字のまま持つ） */
interface Row {
  key: number;
  url: string;
  start: string;
  note: string;
  /** 知らない項目（新しい版のアプリが足したもの）を落とさないために元を持っておく */
  base: Reference | null;
}
let rowKey = 0;
const toRow = (r: Reference): Row => ({ key: ++rowKey, url: r.url, start: r.start === undefined ? '' : formatStart(r.start), note: r.note ?? '', base: r });
const sameRefs = (a: Reference[], b: Reference[]) => JSON.stringify(a) === JSON.stringify(b);

function References({ values, disabled, onCommit }: { values: Reference[]; disabled: boolean; onCommit(v: Reference[]): void }) {
  const [rows, setRows] = useState<Row[]>(() => values.map(toRow));
  const [last, setLast] = useState(values);
  // 外から変わったとき（自分の保存の結果も含む）は、中身が違うときだけ作り直す
  if (values !== last) {
    setLast(values);
    if (!sameRefs(values, fromRows(rows).refs)) setRows(values.map(toRow));
  }

  const commit = (next: Row[]) => {
    setRows(next);
    const { refs } = fromRows(next);
    if (!sameRefs(refs, values)) onCommit(refs);
  };
  const edit = (key: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  return (
    <div className="info-field" data-testid="info-references">
      <span className="info-label">参考音源</span>
      {rows.map((r) => {
        const start = parseStart(r.start);
        const badStart = start === undefined;
        const badUrl = r.url.trim() !== '' && !parseUrl(r.url);
        const target = openTarget(r.url, start ?? undefined);
        return (
          <div className="ref-row" key={r.key} data-testid="ref-row">
            <input
              className="ref-url"
              data-testid="ref-url"
              aria-label="URL"
              placeholder="https://www.youtube.com/watch?v=…"
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              value={r.url}
              disabled={disabled}
              onChange={(e) => edit(r.key, { url: e.target.value })}
              onBlur={() => commit(rows)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit(rows);
                e.stopPropagation();
              }}
            />
            <input
              className="ref-start"
              data-testid="ref-start"
              aria-label="開始時刻"
              placeholder="1:23"
              inputMode="numeric"
              value={r.start}
              disabled={disabled}
              onChange={(e) => edit(r.key, { start: e.target.value })}
              onBlur={() => commit(rows)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit(rows);
                e.stopPropagation();
              }}
            />
            <input
              className="ref-note"
              data-testid="ref-note"
              aria-label="メモ"
              placeholder="メモ（例：2コーラス目）"
              value={r.note}
              maxLength={200}
              disabled={disabled}
              onChange={(e) => edit(r.key, { note: e.target.value })}
              onBlur={() => commit(rows)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit(rows);
                e.stopPropagation();
              }}
            />
            <span className="ref-actions">
              {target.href ? (
                <a className="ref-listen" data-testid="ref-listen" href={target.href} target="_blank" rel="noopener noreferrer">
                  {listenLabel(target.seeks ? (start ?? undefined) : undefined)}
                </a>
              ) : null}
              {target.href && !target.seeks && start !== null && start !== undefined && (
                <span className="ref-hint" data-testid="ref-hint">
                  {formatStart(start)}から
                </span>
              )}
              {!disabled && (
                <button type="button" data-testid="ref-remove" onClick={() => commit(rows.filter((x) => x.key !== r.key))}>
                  外す
                </button>
              )}
            </span>
            {badUrl && <span className="ref-error">URLを読めません（https:// から始まるURLを入れてください）</span>}
            {badStart && <span className="ref-error" data-testid="ref-start-error">「{r.start}」は読めません（例：1:23、83）</span>}
          </div>
        );
      })}
      {!disabled && (
        <button type="button" className="ref-add" data-testid="ref-add" onClick={() => setRows((rs) => [...rs, { key: ++rowKey, url: '', start: '', note: '', base: null }])}>
          <Icon name="plus" />
          参考音源を足す
        </button>
      )}
    </div>
  );
}

/** 画面の行を保存の形にする。URLが空の行は保存しない。読めない開始時刻は、前に保存していた値のまま */
function fromRows(rows: Row[]): { refs: Reference[] } {
  const refs: Reference[] = [];
  for (const r of rows) {
    const url = r.url.trim();
    if (!url) continue;
    const parsed = parseStart(r.start);
    const start = parsed === undefined ? r.base?.start : parsed === null ? undefined : parsed;
    const note = r.note.trim();
    const { start: _s, note: _n, url: _u, ...rest } = r.base ?? { url: '' };
    const ref: Reference = { ...rest, url };
    if (start !== undefined) ref.start = start;
    if (note) ref.note = note;
    refs.push(ref);
  }
  return { refs };
}
