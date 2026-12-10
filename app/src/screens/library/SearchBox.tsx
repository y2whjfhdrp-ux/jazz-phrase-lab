// ライブラリの検索欄・絞り込み・並べ替え（Phase 2 L2、設計§5.2）。計算は library/search.ts。
// 決まったこと（2026-12-07 了解）：検索条件は、フレーズを開いて一覧に戻っても、同じタブを開いている間は残す（sessionStorage）。
import { useEffect, useMemo, useRef, useState } from 'react';
import { recordSearch } from '../../perf';
import type { LibraryItem } from '../../library/phrases';
import {
  FACETS,
  FACET_LABEL,
  SORT_LABEL,
  emptyQuery,
  facetValues,
  fold,
  isEmptyQuery,
  search,
  type FacetKey,
  type Query,
  type SortKey,
} from '../../library/search';
import { MASTERY_FILTERS, MASTERY_FILTER_LABEL } from '../../practice/mastery';
import { Icon } from '../../ui/Icon';
import './search-box.css';

export interface SearchBoxProps {
  /** 一覧の全部（ゴミ箱の中を除く）。候補を作るのに使う */
  items: LibraryItem[];
  /** 絞り込んで並べ替えた結果を返す */
  onFilter(filtered: LibraryItem[] | null): void;
}

const KEY = 'jpl-library-query';
/** 絞り込みの値は、1つの項目につき多くてもこの数だけ出す（多い順） */
const FACET_SHOW = 40;

function loadQuery(): Query {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return emptyQuery();
    const q = JSON.parse(raw) as Partial<Query>;
    const e = emptyQuery();
    return {
      text: typeof q.text === 'string' ? q.text : '',
      sort: q.sort && q.sort in SORT_LABEL ? q.sort : e.sort,
      mastery: q.mastery && MASTERY_FILTERS.includes(q.mastery) ? q.mastery : null,
      filters: Object.fromEntries(FACETS.map((k) => [k, Array.isArray(q.filters?.[k]) ? q.filters![k].filter((v) => typeof v === 'string') : []])) as Query['filters'],
    };
  } catch {
    return emptyQuery();
  }
}

export function SearchBox({ items, onFilter }: SearchBoxProps) {
  const [q, setQ] = useState<Query>(loadQuery);
  const [showFilters, setShowFilters] = useState(() => FACETS.some((k) => q.filters[k].length > 0) || !!q.mastery);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(q));
    } catch {
      // 保存できなくても検索はできる
    }
  }, [q]);

  const { result, ms } = useMemo(() => {
    const t0 = performance.now();
    const result = search(items, q);
    return { result, ms: performance.now() - t0 };
  }, [items, q]);
  useEffect(() => onFilter(result), [result, onFilter]);
  // ?perf の「検索」：打った・押した瞬間から、結果が画面に出るまで（2秒より前の操作は数えない）
  const since = useRef<number | null>(null);
  const markSince = (e: { timeStamp: number }) => {
    since.current = e.timeStamp;
  };
  useEffect(() => {
    const t = since.current;
    since.current = null;
    if (t !== null && performance.now() - t < 2000) recordSearch(t);
  }, [result]);

  const facets = useMemo(() => Object.fromEntries(FACETS.map((k) => [k, facetValues(items, k)])) as Record<FacetKey, ReturnType<typeof facetValues>>, [items]);
  const chosen = FACETS.reduce((n, k) => n + q.filters[k].length, 0) + (q.mastery ? 1 : 0);
  const active = !isEmptyQuery(q);

  const toggle = (k: FacetKey, v: string) =>
    setQ((x) => {
      const has = x.filters[k].some((y) => fold(y) === fold(v));
      const next = has ? x.filters[k].filter((y) => fold(y) !== fold(v)) : [...x.filters[k], v];
      return { ...x, filters: { ...x.filters, [k]: next } };
    });

  if (items.length === 0) return null;

  return (
    <section className="search-box" aria-label="検索" data-testid="search-box" onChangeCapture={markSince} onClickCapture={markSince}>
      <div className="search-row">
        <input
          type="search"
          className="search-input"
          data-testid="search-input"
          aria-label="検索"
          placeholder="名前・演奏者・タグ・コード（Dm7 など）で探す"
          enterKeyHint="search"
          autoCapitalize="off"
          autoCorrect="off"
          value={q.text}
          onChange={(e) => setQ((x) => ({ ...x, text: e.target.value }))}
        />
        <button type="button" data-testid="filter-toggle" aria-expanded={showFilters} onClick={() => setShowFilters((s) => !s)}>
          <Icon name="filter" />
          絞り込み{chosen > 0 ? `（${chosen}）` : ''}
        </button>
        <label className="sort">
          <span>並べ替え</span>
          <select data-testid="sort" value={q.sort} onChange={(e) => setQ((x) => ({ ...x, sort: e.target.value as SortKey }))}>
            {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
              <option key={k} value={k}>
                {SORT_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {showFilters && (
        <div className="filters" data-testid="filters">
          {FACETS.every((k) => facets[k].length === 0) && <p className="filters-empty">フレーズの「情報」に演奏者やタグを入れると、ここで絞り込めます。</p>}
          {FACETS.filter((k) => facets[k].length > 0).map((k) => (
            <div className="facet" key={k} data-testid={`facet-${k}`}>
              <span className="facet-label">{FACET_LABEL[k]}</span>
              <div className="facet-values">
                {facets[k].slice(0, FACET_SHOW).map(({ value, count }) => {
                  const on = q.filters[k].some((y) => fold(y) === fold(value));
                  return (
                    <button type="button" key={value} className="facet-value" aria-pressed={on} data-testid="facet-value" onClick={() => toggle(k, value)}>
                      {value}
                      <span className="facet-count">{count}</span>
                    </button>
                  );
                })}
                {/* 選んだけれど一覧にもう無い値も、外せるように出す */}
                {q.filters[k]
                  .filter((v) => !facets[k].some((f) => fold(f.value) === fold(v)))
                  .map((v) => (
                    <button type="button" key={`gone-${v}`} className="facet-value" aria-pressed data-testid="facet-value" onClick={() => toggle(k, v)}>
                      {v}
                      <span className="facet-count">0</span>
                    </button>
                  ))}
              </div>
            </div>
          ))}
          {/* Phase 5 M1：習熟度（1つだけ選ぶ。もう一度押すと外す） */}
          <div className="facet" data-testid="facet-mastery">
            <span className="facet-label">習熟度</span>
            <div className="facet-values">
              {MASTERY_FILTERS.map((f) => (
                <button
                  type="button"
                  key={f}
                  className="facet-value"
                  aria-pressed={q.mastery === f}
                  data-testid="mastery-filter"
                  data-value={f}
                  onClick={() => setQ((x) => ({ ...x, mastery: x.mastery === f ? null : f }))}
                >
                  {MASTERY_FILTER_LABEL[f]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {active && (
        <p className="search-count" data-testid="search-count" data-ms={Math.round(ms)}>
          {result.length}件（全{items.length}件）
          <button type="button" data-testid="search-clear" onClick={() => setQ((x) => ({ ...emptyQuery(), sort: x.sort }))}>
            条件を消す
          </button>
        </p>
      )}
      {active && result.length === 0 && (
        <p className="search-empty" data-testid="search-empty">
          当てはまるフレーズがありません。
        </p>
      )}
    </section>
  );
}
