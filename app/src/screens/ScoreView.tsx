// 楽譜の表示。描画部品（render）でSVGを作って差し込む。再生位置の線は楽譜を描き直さずに、上に重ねて動かす。
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Player } from '../audio/types';
import type { Score } from '../core/model/score';
import { locate, renderScore } from '../render/score-render';
import type { HitMap } from '../render/types';

interface Props {
  score: Score;
  cursor?: number;
  player: Player;
  onHits(hits: HitMap): void;
}

/** 指で触る画面は150%が基本（POC-03） */
const zoomFor = () => (window.matchMedia('(pointer: coarse)').matches ? 1.5 : 1.1);
const theme = () => (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

export function ScoreView({ score, cursor, player, onHits }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const hitsRef = useRef<HitMap | undefined>(undefined);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!width) return;
    try {
      const r = renderScore(score, { layout: 'wrap', zoom: zoomFor(), width: width - 16, theme: theme(), cursor });
      holder.current!.replaceChildren(r.svg);
      hitsRef.current = r.hits;
      onHits(r.hits);
      setError('');
    } catch (e) {
      setError(`楽譜を描けません：${(e as Error).message}`);
    }
  }, [score, cursor, width, onHits]);

  // 再生位置：画面の描き替えごとに線を動かす
  useEffect(
    () =>
      player.onPosition((at) => {
        const line = playhead.current!;
        const hits = hitsRef.current;
        const row = hits && at !== null ? hits.rows[locate(hits, at).row] : undefined;
        if (!hits || at === null || !row) {
          line.hidden = true;
          return;
        }
        const { x } = locate(hits, at);
        line.hidden = false;
        line.style.transform = `translate(${x}px, ${row.topLineY - 14}px)`;
        line.style.height = `${row.lineGap * 4 + 28}px`;
      }),
    [player],
  );

  return (
    <div className="score-box" ref={box}>
      {error && <p className="score-error">{error}</p>}
      <div className="score-holder">
        <div ref={holder} data-testid="score" />
        <div ref={playhead} className="playhead-line" data-testid="playhead" hidden />
      </div>
    </div>
  );
}
