// 楽譜の表示。描画部品（render）でSVGを作って差し込む。
// 選択・カーソル（B2）と再生位置は楽譜を描き直さずに、上に重ねた層だけを描き替える（16小節を描き直すより軽い）。
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Player } from '../audio/types';
import type { Selection } from '../core/edit/types';
import type { Score } from '../core/model/score';
import { locate, renderScore } from '../render/score-render';
import { MARK_COLORS, drawMarks, paintSelected, selectedIds } from '../render/marks';
import type { HitMap, RenderResult } from '../render/types';
import type { Layout } from './view-settings';
import { recordRender } from '../perf';

interface Props {
  score: Score;
  selection: Selection;
  player: Player;
  layout: Layout;
  zoom: number;
  theme: 'light' | 'dark';
  onHits(hits: HitMap): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function ScoreView({ score, selection, player, layout, zoom, theme, onHits }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const marksSvg = useRef<SVGSVGElement>(null);
  const marksLayer = useRef<SVGGElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const drawn = useRef<RenderResult | undefined>(undefined);
  const [width, setWidth] = useState(0);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // 楽譜を描く：中身・幅・表示の仕方・倍率・ライト／ダークが変わったときだけ
  useLayoutEffect(() => {
    if (!width) return;
    try {
      const t0 = performance.now();
      const r = renderScore(score, { layout, zoom, width: width - 16, theme });
      holder.current!.replaceChildren(r.svg);
      recordRender(performance.now() - t0);
      drawn.current = r;
      onHits(r.hits);
      setVersion((v) => v + 1);
      setError('');
    } catch (e) {
      setError(`楽譜を描けません：${(e as Error).message}`);
    }
  }, [score, width, layout, zoom, theme, onHits]);

  // 選択・カーソル：上の層だけを描き替える
  useLayoutEffect(() => {
    const r = drawn.current;
    const svg = marksSvg.current;
    if (!r || !svg) return;
    svg.setAttribute('width', String(r.width));
    svg.setAttribute('height', String(r.height));
    const cursor = selection.kind === 'cursor' ? selection.at : undefined;
    drawMarks(marksLayer.current!, r.hits, { selection, cursor, theme });
    paintSelected(r.svg, selectedIds(selection), MARK_COLORS[theme].select);
  }, [selection, theme, version]);

  // 再生位置：画面の描き替えごとに線を動かす
  useEffect(
    () =>
      player.onPosition((at) => {
        const line = playhead.current!;
        const hits = drawn.current?.hits;
        const row = hits && at !== null ? hits.rows[locate(hits, at).row] : undefined;
        if (!hits || at === null || !row) {
          line.hidden = true;
          return;
        }
        const { x } = locate(hits, at);
        line.hidden = false;
        // いまの再生位置（Tick）。画面テスト（AT-17）が●の位置と鳴っている音を照らすのに使う
        line.dataset.at = String(at);
        line.style.transform = `translate(${x - 1.5}px, ${row.topLineY - 14}px)`;
        line.style.height = `${row.lineGap * 4 + 28}px`;
      }),
    [player],
  );

  return (
    <div className="score-box" ref={box} data-layout={layout} data-zoom={zoom}>
      {error && <p className="score-error">{error}</p>}
      <div className="score-holder">
        <div ref={holder} data-testid="score" />
        <svg ref={marksSvg} className="marks" xmlns={SVG_NS} data-testid="marks" aria-hidden="true">
          <g ref={marksLayer} />
        </svg>
        <div ref={playhead} className={`playhead-line playhead-${theme}`} data-testid="playhead" hidden />
      </div>
    </div>
  );
}
