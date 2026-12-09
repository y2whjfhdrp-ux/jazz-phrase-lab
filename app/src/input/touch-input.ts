// タッチ入力（C1）のDOM側：指（Pointer Events）を受けて touch.ts の判定に渡し、拡大鏡を出し、確定したらコマンドを出す。
// POC-03 v0.4から引き継ぐこと：
//   - touch-action: pan-x pan-y（1本指のスクロールはブラウザーに任せ、2本指の拡大は止める）
//   - 調整モード中は、非passiveの touchmove で preventDefault（iPad Safariのスクロールを止める）
//   - 拡大鏡は指の横（右に入らなければ左）、少し上。音名・小節・拍と、2.2倍（100%比）の五線
import { noteAt, timeAt, rowAt } from '../render/hit';
import type { HitMap } from '../render/types';
import {
  describeSpot,
  posY,
  spotAt,
  spotCommand,
  tickX,
  TouchGesture,
  type GestureResult,
  type MeasureFrame,
  type Spot,
} from './touch';
import { TOUCH, type InputAction, type InputContext, type InputSource } from './types';
import './touch.css';

/** 拡大鏡の大きさ（CSSピクセル）と倍率（100%の楽譜に対して。POC-03と同じ） */
export const LOUPE = { w: 230, h: 250, scale: 2.2, lensH: 250 - 64 } as const;

/** 描いた五線（data-measure の付いたまとまり）から、小節の右端を読む（SVGの左上が0,0） */
export function measureFrames(svg: SVGSVGElement | null): MeasureFrame[] {
  if (!svg) return [];
  const base = svg.getBoundingClientRect();
  return [...svg.querySelectorAll<SVGGElement>('[data-measure]')].map((el) => ({
    measure: Number(el.getAttribute('data-measure')),
    right: el.getBoundingClientRect().right - base.left,
  }));
}

export const touchInput: InputSource = {
  start(target, ctx, emit) {
    const gesture = new TouchGesture(TOUCH);
    const loupe = createLoupe();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finger = { x: 0, y: 0 };
    let frames: MeasureFrame[] = [];
    const prevTouchAction = target.style.touchAction;
    target.style.touchAction = 'pan-x pan-y';

    const svg = () => target.querySelector<SVGSVGElement>('[data-testid="score"] svg, svg');
    /** 画面の点 → SVGの左上が0,0の点 */
    const toLocal = (cx: number, cy: number) => {
      const r = svg()?.getBoundingClientRect();
      return r ? { x: cx - r.left, y: cy - r.top } : undefined;
    };

    const handle = (res: GestureResult, hits: HitMap | undefined) => {
      if (res.kind === 'show' && hits) loupe.show(hits, ctx, res.spot, finger, svg(), frames, res.adjusting, !!res.pitchChanged);
      else if (res.kind === 'cancel' || res.kind === 'commit') {
        clearTimeout(timer);
        loupe.hide();
      }
      if (res.kind === 'commit' && hits) {
        const command = spotCommand(hits, ctx, res.spot);
        if (command) emit({ kind: 'command', command });
      }
      target.dataset.touch = res.kind === 'cancel' ? `cancel:${res.reason}` : res.kind === 'none' ? target.dataset.touch : res.kind;
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const hits = ctx.hits();
      const p = toLocal(e.clientX, e.clientY);
      // Shift＋クリック（PC）：今の選択とつないで区間にする（A5）
      if (e.shiftKey && e.pointerType === 'mouse') {
        if (hits && p) emit({ ...selectAt(hits, p.x, p.y), extend: true } as InputAction);
        return;
      }
      // 選択の道具：タップした音を選ぶ（音がなければその時間にカーソル）
      if (ctx.tool?.() === 'select') {
        if (!e.isPrimary || !hits || !p) return;
        emit(selectAt(hits, p.x, p.y));
        return;
      }
      if (!e.isPrimary && !gesture.busy) return;
      finger = { x: e.clientX, y: e.clientY };
      frames = measureFrames(svg());
      const sel = ctx.selection();
      const cursor = sel.kind === 'cursor' ? sel.at : undefined;
      const spot = hits && p ? spotAt(hits, ctx.score(), p.x, p.y, ctx.duration(), ctx.mode(), frames, cursor) : undefined;
      const res = gesture.down(e.pointerId, e.clientX, e.clientY, performance.now(), spot);
      handle(res, hits);
      // V4⑤：マウスは押した要素が離すまで受け取る（pointer capture）。楽譜の外で離しても up が届き、拡大鏡が残らない。
      // 指は、ブラウザーが最初からこの形で送るので要らない
      if (res.kind === 'show' && e.pointerType === 'mouse') {
        try {
          target.setPointerCapture(e.pointerId);
        } catch {
          // 押している間に要素が消えたときなど。取れなくても入力は続けられる
        }
      }
      if (res.kind === 'show') {
        timer = setTimeout(() => handle(gesture.hold(), ctx.hits()), TOUCH.tapMs);
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!gesture.busy) return;
      finger = { x: e.clientX, y: e.clientY };
      handle(gesture.move(e.pointerId, e.clientX, e.clientY), ctx.hits());
    };
    const onUp = (e: PointerEvent) => handle(gesture.up(e.pointerId, performance.now()), ctx.hits());
    const onCancel = (e: PointerEvent) => handle(gesture.cancel(e.pointerId), ctx.hits());
    // 調整モード中は Safari のスクロールを止める（passive: false が必要）
    const onTouchMove = (e: TouchEvent) => {
      if (gesture.adjusting) e.preventDefault();
    };
    // 楽譜の枠・画面のどちらのスクロールも拾う（capture）
    const onScroll = () => handle(gesture.scroll(performance.now()), ctx.hits());

    target.addEventListener('pointerdown', onDown);
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onCancel);
    target.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      target.removeEventListener('pointerdown', onDown);
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onCancel);
      target.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('scroll', onScroll, { capture: true });
      target.style.touchAction = prevTouchAction;
      loupe.remove();
    };
  },
};

/** 選択の道具でのタップ：音符・休符に当たればそれを選ぶ。なければその時間にカーソル */
export function selectAt(hits: HitMap, x: number, y: number): InputAction {
  const gap = hits.rows[0]?.lineGap ?? 10;
  const n = noteAt(hits, x, y, gap);
  if (n) return { kind: 'select', selection: { kind: 'items', ids: [n.id] } };
  const row = rowAt(hits, y) ?? 0;
  return { kind: 'select', selection: { kind: 'cursor', at: timeAt(hits, x, row) ?? 0 } };
}

/** 拡大鏡（画面に1つ。指を置いている間だけ出す）と、楽譜の上の仮の符頭 */
function createLoupe() {
  const box = document.createElement('div');
  box.className = 'touch-loupe';
  box.dataset.testid = 'touch-loupe';
  box.hidden = true;
  box.innerHTML =
    '<div class="touch-loupe-name" data-testid="touch-loupe-name"></div>' +
    '<div class="touch-loupe-where" data-testid="touch-loupe-where"></div>' +
    '<div class="touch-loupe-lens"><div class="touch-loupe-sheet"></div><div class="touch-ghost lens"></div></div>';
  const ghost = document.createElement('div');
  ghost.className = 'touch-ghost';
  ghost.hidden = true;
  document.body.append(box, ghost);
  const name = box.querySelector<HTMLDivElement>('.touch-loupe-name')!;
  const where = box.querySelector<HTMLDivElement>('.touch-loupe-where')!;
  const sheet = box.querySelector<HTMLDivElement>('.touch-loupe-sheet')!;
  const lensGhost = box.querySelector<HTMLDivElement>('.touch-ghost.lens')!;
  let cloneOf: SVGSVGElement | null = null;
  let flash: ReturnType<typeof setTimeout> | undefined;

  return {
    show(
      hits: HitMap,
      ctx: InputContext,
      spot: Spot,
      finger: { x: number; y: number },
      svg: SVGSVGElement | null,
      frames: MeasureFrame[],
      adjusting: boolean,
      pitchChanged: boolean,
    ) {
      const rest = !!ctx.rest?.();
      const text = describeSpot(hits, ctx.score(), spot, rest);
      name.textContent = text.name;
      where.textContent = text.where + (adjusting ? '　↕↔' : '');
      box.classList.toggle('adjusting', adjusting);
      box.classList.toggle('outside', spot.outside);
      // 調整モードで高さが変わったら、一瞬色を変えて知らせる（POC-03：1段ずれたまま離す失敗の対策）
      if (pitchChanged) {
        box.classList.remove('changed');
        void box.offsetWidth;
        box.classList.add('changed');
        clearTimeout(flash);
        flash = setTimeout(() => box.classList.remove('changed'), 400);
      }
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const gap = hits.rows[spot.row]?.lineGap ?? 10;
      const x = tickX(hits, spot.at, ctx.score(), frames).x;
      const pos = rest ? 4 : Math.max(-7, Math.min(15, spot.pos));
      const y = posY(hits, spot.row, pos);
      // 楽譜の上の仮の符頭
      ghost.hidden = spot.outside;
      ghost.style.width = `${gap * 1.3}px`;
      ghost.style.height = `${gap}px`;
      ghost.style.transform = `translate(${rect.left + x - gap * 0.65}px, ${rect.top + y - gap / 2}px)`;
      ghost.classList.toggle('adjusting', adjusting);
      // 拡大した五線：楽譜のSVGを写して、仮の符頭のまわりを見せる
      if (cloneOf !== svg) {
        const clone = svg.cloneNode(true) as SVGSVGElement;
        clone.removeAttribute('data-testid');
        sheet.replaceChildren(clone);
        cloneOf = svg;
      }
      const s = (LOUPE.scale * 10) / gap;
      const w = LOUPE.w - 4;
      const row = hits.rows[spot.row]!;
      const mid = row.topLineY + row.lineGap * 2;
      const vh = LOUPE.lensH / s;
      const cy = Math.max(Math.min((mid + y) / 2, y + vh / 2 - 14 / s), y - vh / 2 + 14 / s);
      sheet.style.transform = `translate(${w / 2 - x * s}px, ${LOUPE.lensH / 2 - cy * s}px) scale(${s})`;
      lensGhost.hidden = spot.outside;
      lensGhost.style.width = `${gap * 1.3 * s}px`;
      lensGhost.style.height = `${gap * s}px`;
      lensGhost.style.transform = `translate(${w / 2 - gap * 0.65 * s}px, ${LOUPE.lensH / 2 + (y - cy) * s - (gap * s) / 2}px)`;
      lensGhost.classList.toggle('adjusting', adjusting);
      // 指の横（右に入らなければ左）、少し上。画面の中に収める
      const left = finger.x + 60 + LOUPE.w < innerWidth - 8 ? finger.x + 60 : finger.x - 60 - LOUPE.w;
      const top = Math.max(8, Math.min(innerHeight - LOUPE.h - 8, finger.y - LOUPE.h + 40));
      box.style.left = `${Math.max(8, left)}px`;
      box.style.top = `${top}px`;
      box.hidden = false;
    },
    hide() {
      box.hidden = true;
      ghost.hidden = true;
      // 次に指を置いたときに、描き直した楽譜を写し直す
      cloneOf = null;
    },
    remove() {
      clearTimeout(flash);
      box.remove();
      ghost.remove();
    },
  };
}
