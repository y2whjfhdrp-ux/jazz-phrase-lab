// タッチ入力の検証ページ（Playwrightから開く）。POC-03の検証ページと同じ役目。
// 16小節の楽譜を150%で描き、本物の touchInput を楽譜の枠で動かす。確定したコマンドは apply で楽譜に反映して描き直す。
import { apply } from '../../../src/core/edit/apply';
import type { Command } from '../../../src/core/edit/commands';
import type { Selection } from '../../../src/core/edit/types';
import { newScore } from '../../../src/core/model/new-score';
import type { Score } from '../../../src/core/model/score';
import { candidateTicks, posY, spotPitch, tickX } from '../../../src/input/touch';
import { measureFrames, touchInput } from '../../../src/input/touch-input';
import type { InputAction, InputContext } from '../../../src/input/types';
import { renderScore } from '../../../src/render/score-render';
import type { HitMap } from '../../../src/render/types';

const port = document.querySelector<HTMLElement>('#port')!;
const sheet = document.querySelector<HTMLDivElement>('#sheet')!;
const status = document.querySelector<HTMLDivElement>('#status')!;

const state = {
  score: newScore('4/4', 16) as Score,
  selection: { kind: 'cursor', at: 0 } as Selection,
  duration: 960,
  mode: 'overwrite' as 'overwrite' | 'insert',
  rest: false,
  layout: 'wrap' as 'wrap' | 'line',
  zoom: 1.5,
  hits: undefined as HitMap | undefined,
  commands: [] as Command[],
  actions: [] as InputAction[],
  /** 確定してから描き直した後のフレームまで（ms） */
  ms: [] as number[],
};

function draw() {
  const r = renderScore(state.score, { layout: state.layout, zoom: state.zoom, width: port.clientWidth - 24, theme: 'light' });
  sheet.replaceChildren(r.svg);
  state.hits = r.hits;
}

const ctx: InputContext = {
  score: () => state.score,
  selection: () => state.selection,
  duration: () => state.duration,
  mode: () => state.mode,
  hits: () => state.hits,
  rest: () => state.rest,
};

touchInput.start(port, ctx, (action) => {
  state.actions.push(action);
  if (action.kind !== 'command') return;
  const t0 = performance.now();
  state.commands.push(action.command);
  const r = apply(state.score, action.command);
  if (!r.ok) {
    status.textContent = r.message;
    return;
  }
  state.score = r.score;
  state.selection = r.selection;
  draw();
  requestAnimationFrame(() => requestAnimationFrame(() => state.ms.push(performance.now() - t0)));
});

const svgRect = () => sheet.querySelector('svg')!.getBoundingClientRect();
const fr = () => measureFrames(sheet.querySelector('svg'));

const T = {
  ready: true,
  state,
  reset(o: { measures?: number; layout?: 'wrap' | 'line'; zoom?: number; duration?: number; mode?: 'overwrite' | 'insert'; rest?: boolean } = {}) {
    state.score = newScore('4/4', o.measures ?? 16);
    state.layout = o.layout ?? 'wrap';
    state.zoom = o.zoom ?? 1.5;
    state.duration = o.duration ?? 960;
    state.mode = o.mode ?? 'overwrite';
    state.rest = o.rest ?? false;
    state.commands = [];
    state.actions = [];
    state.ms = [];
    draw();
    port.scrollTo(0, 0);
  },
  set(o: { duration?: number; mode?: 'overwrite' | 'insert'; rest?: boolean }) {
    Object.assign(state, o);
  },
  /** その時間・高さの、画面上の点（タップする所） */
  point(at: number, pos: number) {
    const h = state.hits!;
    const { x, row } = tickX(h, at, state.score, fr());
    const r = svgRect();
    return { x: r.left + x, y: r.top + posY(h, row, pos) };
  },
  /** 当たりにしてよい幅：横は隣の「選べる位置」までの半分、縦は半間の半分 */
  tolerance(at: number, measure: number) {
    const h = state.hits!;
    const frames = fr();
    const x = tickX(h, at, state.score, frames).x;
    const cursor = state.selection.kind === 'cursor' ? state.selection.at : undefined;
    const near = candidateTicks(state.score, measure, state.duration, state.mode, cursor)
      .filter((t) => t !== at)
      .map((t) => Math.abs(tickX(h, t, state.score, frames).x - x));
    const gap = h.rows[0]!.lineGap;
    return { x: Math.min(...near, 200) / 2, y: gap / 4 };
  },
  expected(at: number, pos: number) {
    const h = state.hits!;
    const row = tickX(h, at, state.score, fr()).row;
    return spotPitch(h, state.score, { at, pos, row, measure: 0, outside: false, ticks: [] });
  },
  eventAt(at: number) {
    return state.score.events.find((e) => e.at === at);
  },
  port() {
    const r = port.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, scrollLeft: port.scrollLeft, scrollTop: port.scrollTop };
  },
  loupe() {
    const el = document.querySelector<HTMLElement>('[data-testid="touch-loupe"]')!;
    return { hidden: el.hidden, name: el.querySelector('[data-testid="touch-loupe-name"]')!.textContent, where: el.querySelector('[data-testid="touch-loupe-where"]')!.textContent, adjusting: el.classList.contains('adjusting'), left: el.offsetLeft, top: el.offsetTop };
  },
};
(window as unknown as { T: typeof T }).T = T;
T.reset();
status.textContent = '準備完了';
