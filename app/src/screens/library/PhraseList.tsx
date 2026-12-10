// ライブラリの一覧（L1の本格版。Phase 2設計§5.1）。
// - 一覧は要約（heads）だけで作る。楽譜は、画面に見えている行のプレビューを描くときだけ読む（レビュー指摘4）。
// - 5,000件でも、画面に見えている行（と上下に少し）だけを作る（遅延描画。行の高さはそろえる）。
// - 各行に楽譜の小さなプレビュー（先頭の2〜4小節・一段）。描いた絵は「id＋更新日時」で覚え、変わらなければ描き直さない。
// - 同期の状態は「送信待ち」「競合あり」「読むだけ」だけを、アイコン＋文字で出す（同期済みは出さない：2026-12-07 了解済みの判断点3）。
// 見た目はデザインの決まり（app/docs/Design.md、Phase 4 V3）に沿う。
// Phase 5 Q0：各行の小さな表示（習熟度など、M1）の差し込み口 RowBadges を足した。
// Phase 5 D1：PDFにするフレーズを選ぶあいだ（picked が null でない）は、行を押すと開かずに選ぶ。複製・ゴミ箱は隠す。
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { headOfScore, previewKey, previewMeasures, PreviewCache } from '../../library/preview';
import type { LibraryItem } from '../../library/phrases';
import { visibleRange, type Range } from '../../library/virtual';
import { recordList } from '../../perf';
import { renderScore } from '../../render/score-render';
import type { PhraseStore } from '../../storage/types';
import { Icon, type IconName } from '../../ui/Icon';
import { useTheme } from '../view-settings';
import { RowBadges } from './slots';
import './phrase-list.css';

const when = (iso: string) =>
  new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** 1行の高さ（CSSの .phrase-list li と合わせる） */
export const ROW_HEIGHT = 96;
/** プレビューに使う幅の割合（行の幅に対して。CSSの .phrase-list .preview と合わせる） */
const PREVIEW_SHARE = 0.5;

const SYNC_LABEL = { pending: '送信待ち', conflict: '競合あり' } as const;
const SYNC_ICON: Record<keyof typeof SYNC_LABEL, IconName> = { pending: 'sync-pending', conflict: 'warning' };

export interface PhraseListProps {
  items: LibraryItem[];
  /** プレビューの楽譜を読む先 */
  store: PhraseStore;
  onOpen(id: string): void;
  onDuplicate(item: LibraryItem): void;
  /** ゴミ箱に入れる（中身は残る。戻すのはゴミ箱の画面：L3） */
  onTrash(item: LibraryItem): void;
  /** PDFにするフレーズを選んでいるあいだ、選んだid（D1）。null・なしなら選んでいない */
  picked?: string[] | null;
  onPick?(id: string): void;
}

/** ページを開いてから最初に一覧を出したか（速さの表示は最初の1回だけ測る：起動から一覧まで） */
let listShown = false;

export function PhraseList({ items, store, onOpen, onDuplicate, onTrash, picked, onPick }: PhraseListProps) {
  /** 「本当にゴミ箱へ」を出している行 */
  const [confirming, setConfirming] = useState<string | null>(null);
  const ref = useRef<HTMLUListElement>(null);
  const [range, setRange] = useState<Range>({ start: 0, end: Math.min(items.length, 20) });
  const [count, setCount] = useState(4);
  const theme = useTheme();

  // 見えている範囲を、スクロール・画面の大きさの変化・件数の変化のたびに求め直す
  useLayoutEffect(() => {
    const update = () => {
      const ul = ref.current;
      if (!ul) return;
      const r = visibleRange(ul.getBoundingClientRect().top, window.innerHeight, ROW_HEIGHT, items.length);
      setRange((old) => (old.start === r.start && old.end === r.end ? old : r));
      setCount(previewMeasures(ul.clientWidth * PREVIEW_SHARE));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [items.length]);

  useEffect(() => {
    if (listShown || items.length === 0) return;
    listShown = true;
    recordList(0);
  }, [items.length]);

  const shown = items.slice(range.start, range.end);
  return (
    <ul
      ref={ref}
      className="phrase-list"
      data-testid="phrase-list"
      data-count={items.length}
      style={{ height: items.length * ROW_HEIGHT }}
    >
      {shown.map((it, k) => {
        const i = range.start + k;
        const sync = !it.problem && !it.readOnly && it.sync !== 'synced' ? it.sync : null;
        return (
          <li
            key={it.id}
            data-testid="phrase-row"
            data-id={it.id}
            data-index={i}
            data-sync={it.sync}
            data-broken={it.problem ? 'true' : undefined}
            data-readonly={it.readOnly ? 'true' : undefined}
            style={{ top: i * ROW_HEIGHT, height: ROW_HEIGHT }}
          >
            <button
              type="button"
              className="open"
              disabled={!!it.problem}
              onClick={() => (picked ? onPick?.(it.id) : onOpen(it.id))}
              aria-pressed={picked ? picked.includes(it.id) : undefined}
              data-testid="phrase-open"
            >
              {picked && (
                <span className="pick" data-testid="phrase-pick">
                  <Icon name={picked.includes(it.id) ? 'checked' : 'unchecked'} />
                  {picked.includes(it.id) && <span className="pick-no">{picked.indexOf(it.id) + 1}</span>}
                </span>
              )}
              <span className="info">
                <span className="name">{it.title}</span>
                <span className="sub">
                  <span className="when">{when(it.updatedAt)}</span>
                  {/* L2：演奏者・タグ（タグは3つまで） */}
                  {it.meta.performer && (
                    <span className="performer" data-testid="phrase-performer">
                      {it.meta.performer}
                    </span>
                  )}
                  {it.meta.tags.length > 0 && (
                    <span className="tags" data-testid="phrase-tags">
                      {it.meta.tags.slice(0, 3).map((t) => `#${t}`).join(' ')}
                      {it.meta.tags.length > 3 ? ' …' : ''}
                    </span>
                  )}
                  <RowBadges item={it} />
                  {sync && (
                    <span className={`sync sync-${sync}`} data-testid="phrase-sync">
                      <Icon name={SYNC_ICON[sync]} size={14} />
                      {SYNC_LABEL[sync]}
                    </span>
                  )}
                </span>
                {it.problem && <span className="problem">{it.problem}</span>}
                {it.readOnly && (
                  <span className="problem" data-testid="phrase-readonly">
                    <Icon name="info" size={14} />
                    読むだけ（アプリを更新してください）
                  </span>
                )}
              </span>
              {!it.problem && <Preview store={store} item={it} theme={theme} count={count} />}
            </button>
            {picked ? null : !it.problem && !it.readOnly && (
              <button type="button" data-testid="phrase-duplicate" onClick={() => onDuplicate(it)}>
                <Icon name="copy" />
                複製
              </button>
            )}
            {it.readOnly || picked ? null : confirming === it.id ? (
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
                  <Icon name="trash" />
                  ゴミ箱に入れる
                </button>
                <button type="button" data-testid="phrase-delete-cancel" onClick={() => setConfirming(null)}>
                  やめる
                </button>
              </>
            ) : (
              <button type="button" data-testid="phrase-delete" onClick={() => setConfirming(it.id)}>
                <Icon name="trash" />
                ゴミ箱へ
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---- 楽譜のプレビュー ----

/** 描いた絵（SVGの文字列）。ページを開いているあいだ覚えておく */
const cache = new PreviewCache();

/** 描く順番待ち。1つずつ、画面の更新の合間に描く（スクロールを止めない）。見えなくなった行の分は飛ばす */
const queue: { alive: () => boolean; run: () => Promise<void> }[] = [];
let running = false;
function enqueue(job: (typeof queue)[number]) {
  queue.push(job);
  if (running) return;
  running = true;
  const next = () => {
    let job = queue.shift();
    while (job && !job.alive()) job = queue.shift();
    if (!job) {
      running = false;
      return;
    }
    void job.run().finally(() => setTimeout(next, 0));
  };
  setTimeout(next, 0);
}

function Preview({ store, item, theme, count }: { store: PhraseStore; item: LibraryItem; theme: 'light' | 'dark'; count: number }) {
  const key = previewKey(item.id, item.updatedAt, theme, count);
  const [svg, setSvg] = useState(() => cache.get(key) ?? null);

  useEffect(() => {
    const hit = cache.get(key);
    if (hit !== undefined) {
      setSvg(hit);
      return;
    }
    let alive = true;
    enqueue({
      alive: () => alive,
      run: async () => {
        try {
          const loaded = await store.get(item.id);
          if (!loaded || !alive) return;
          const r = renderScore(headOfScore(loaded.phrase.score, count), { layout: 'line', zoom: 1, width: 200, theme });
          const el = r.svg;
          // 行の高さに合わせて縮める（縦横の比は保つ）。編集画面の楽譜と取り違えないよう、印も変える
          // 上下の余白を切って五線の周り（上のコードネーム・下に少しはみ出す音）だけにする
          const row = r.hits.rows[0];
          const gap = row?.lineGap ?? 10;
          const y0 = row ? Math.max(0, row.topLineY - 3.5 * gap) : 0;
          const h = row ? Math.min(r.height - y0, 11 * gap) : r.height;
          el.setAttribute('viewBox', `0 ${y0} ${r.width} ${h}`);
          el.setAttribute('preserveAspectRatio', 'xMinYMid meet');
          el.removeAttribute('width');
          el.removeAttribute('height');
          el.removeAttribute('style');
          el.setAttribute('data-testid', 'phrase-preview-svg');
          el.setAttribute('aria-hidden', 'true');
          const text = el.outerHTML;
          cache.set(key, text);
          if (alive) setSvg(text);
        } catch (e) {
          // 描けなくても一覧は使える（行は名前だけになる）
          console.warn('プレビューを描けません', item.id, e);
        }
      },
    });
    return () => {
      alive = false;
    };
  }, [key, store, item.id, theme, count]);

  return (
    <span className="preview" data-testid="phrase-preview" data-ready={svg ? 'true' : undefined} dangerouslySetInnerHTML={svg ? { __html: svg } : undefined} />
  );
}
