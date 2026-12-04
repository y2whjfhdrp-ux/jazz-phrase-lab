// C1 タッチ入力：POC-03の模擬（test/touch.mjs）を本体の部品で回す。
// 指の操作は本物のタッチイベント（CDP の Input.dispatchTouchEvent）で送るので、Pointer Events・touch-action・
// ブラウザーのスクロールまで通る。指の精度は測らない（それはiPadでの確認＝波3のE1）。
// 検証ページ（test/e2e/touch/harness.html）を、このテストの中で起こしたVite（開発用サーバー）で開く。
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let base = '';

test.beforeAll(async () => {
  server = await createServer({ server: { port: 4192, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  base = server.resolvedUrls!.local[0]!;
});
test.afterAll(async () => {
  await server?.close();
});
test.beforeEach(({}, info) => {
  test.skip(!info.project.use.hasTouch, 'タッチの検証はiPadの画面（横・縦）で回す');
});

type Pt = [number, number];
interface Finger {
  page: Page;
  cdp: CDPSession;
  touch(type: 'touchStart' | 'touchMove' | 'touchEnd', pts: Pt[]): Promise<unknown>;
}
async function open(page: Page): Promise<{ f: Finger; errors: string[] }> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${base}test/e2e/touch/harness.html`);
  await page.waitForFunction(() => (window as any).T?.ready);
  const cdp = await page.context().newCDPSession(page);
  const touch: Finger['touch'] = (type, pts) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  return { f: { page, cdp, touch }, errors };
}
const T = <R>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([fn, args]) => (window as any).T[fn as string](...(args as unknown[])), [fn, args] as const) as Promise<R>;

async function tap(f: Finger, x: number, y: number, holdMs = 40) {
  await f.touch('touchStart', [[x, y]]);
  await f.page.waitForTimeout(holdMs);
  await f.touch('touchEnd', []);
}
/** 慣性スクロールが止まるまで待つ（動いている間のタップは止めるだけ、という作りなので） */
async function settle(page: Page) {
  let last = '';
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(120);
    const p = await T<{ scrollLeft: number; scrollTop: number }>(page, 'port');
    const now = `${p.scrollLeft},${p.scrollTop}`;
    if (now === last) {
      await page.waitForTimeout(350);
      return;
    }
    last = now;
  }
}
async function swipe(f: Finger, x: number, y: number, dx: number, dy: number, steps = 12) {
  await f.touch('touchStart', [[x, y]]);
  for (let i = 1; i <= steps; i++) {
    await f.touch('touchMove', [[x + (dx * i) / steps, y + (dy * i) / steps]]);
    await f.page.waitForTimeout(16);
  }
  await f.touch('touchEnd', []);
}

// 再現できる乱数（POC-03と同じ式）
function rng(seed: number) {
  return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}

test('模擬100課題：目標の位置・高さの許容範囲の60%以内をタップすると、全部その音が入る', async ({ page }) => {
  test.setTimeout(300_000);
  const { f, errors } = await open(page);
  const rnd = rng(3);
  const tasks = Array.from({ length: 100 }, (_, i) => {
    const len = [960, 480, 1920][i % 3]!;
    const measure = Math.floor(rnd() * 16);
    const slots = 3840 / Math.min(len, 960);
    const at = measure * 3840 + Math.floor(rnd() * slots) * Math.min(len, 960);
    // 加線2本下（A3）〜加線2本上（C6）
    const pos = Math.floor(rnd() * 19) - 5;
    return { len, measure, at, pos };
  });
  const jit = rng(11);
  const bad: string[] = [];
  for (const [i, t] of tasks.entries()) {
    if (i % 20 === 0) {
      await T(page, 'reset');
      // 先頭へ戻したスクロールの直後0.3秒は、作りとしてタップを受けない
      await page.waitForTimeout(400);
    }
    await T(page, 'set', { duration: t.len });
    let pt = await T<{ x: number; y: number }>(page, 'point', t.at, t.pos);
    // 画面の外なら、指で払って見える所まで動かす（1回に縦か横の1方向）
    for (let guard = 0; guard < 10; guard++) {
      const p = await T<{ left: number; right: number; top: number; bottom: number }>(page, 'port');
      const needX = pt.x < p.left + 40 || pt.x > p.right - 40;
      const needY = pt.y < p.top + 40 || pt.y > p.bottom - 40;
      if (!needX && !needY) break;
      const cx = (p.left + p.right) / 2;
      const cy = (p.top + p.bottom) / 2;
      const dx = needX ? Math.max(-600, Math.min(600, pt.x - cx)) : 0;
      const dy = needX ? 0 : Math.max(-250, Math.min(250, pt.y - cy));
      await swipe(f, cx + dx / 2, cy + dy / 2, -dx, -dy);
      await settle(page);
      pt = await T(page, 'point', t.at, t.pos);
    }
    const tol = await T<{ x: number; y: number }>(page, 'tolerance', t.at, t.measure);
    const x = pt.x + (jit() * 2 - 1) * tol.x * 0.6;
    const y = pt.y + (jit() * 2 - 1) * tol.y * 0.6;
    const before = await page.evaluate(() => (window as any).T.state.commands.length as number);
    await tap(f, x, y);
    await page.waitForFunction((n) => (window as any).T.state.commands.length > n, before, { timeout: 2000 }).catch(() => {});
    const want = await T(page, 'expected', t.at, t.pos);
    const got = await T<{ pitch?: unknown; len: number } | undefined>(page, 'eventAt', t.at);
    if (JSON.stringify(got?.pitch) !== JSON.stringify(want)) bad.push(`課題${i + 1}: ${JSON.stringify(t)} → ${JSON.stringify(got)}（${await page.evaluate(() => document.querySelector('#port')!.getAttribute('data-touch'))}）`);
  }
  expect(bad).toEqual([]);
  // 応答時間：確定から描き直した後の次のフレームまで（POC-03の基準100 ms）
  const ms = await page.evaluate(() => (window as any).T.state.ms as number[]);
  console.log(`応答 中央値 ${ms.sort((a, b) => a - b)[ms.length >> 1]!.toFixed(0)} ms、最大 ${Math.max(...ms).toFixed(0)} ms`);
  expect(errors).toEqual([]);
});

test('スクロール試験：一段表示で横に10回、折り返しで縦に10回払っても、音は1つも入らない', async ({ page }) => {
  const { f } = await open(page);
  for (const layout of ['line', 'wrap'] as const) {
    await T(page, 'reset', { layout });
    const seen = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const p = await T<{ left: number; right: number; top: number; bottom: number }>(page, 'port');
      const x = (p.left + p.right) / 2;
      if (layout === 'line') await swipe(f, x, p.top + 130, i % 2 ? 500 : -500, 0);
      else await swipe(f, x, p.top + 250, 0, i % 2 ? 250 : -250);
      await page.waitForTimeout(450);
      const q = await T<{ scrollLeft: number; scrollTop: number }>(page, 'port');
      seen.add(`${Math.round(q.scrollLeft)},${Math.round(q.scrollTop)}`);
    }
    expect(await page.evaluate(() => (window as any).T.state.actions.length)).toBe(0);
    // 本当にスクロールしたか（払いがブラウザーに届いているか）
    expect(seen.size).toBeGreaterThan(1);
  }
});

test('払った直後（0.3秒以内）のタップは入れない。0.3秒より後なら入る', async ({ page }) => {
  const { f } = await open(page);
  await T(page, 'reset');
  const p = await T<{ left: number; right: number; top: number; bottom: number }>(page, 'port');
  await swipe(f, (p.left + p.right) / 2, p.top + 400, 0, -250);
  // 慣性で動いている間・止まった直後のタップ
  const pt = await T<{ x: number; y: number }>(page, 'point', 0, 4);
  await tap(f, pt.x, Math.max(pt.y, p.top + 20));
  expect(await page.evaluate(() => (window as any).T.state.commands.length)).toBe(0);
  await settle(page);
  const pt2 = await T<{ x: number; y: number }>(page, 'point', 3840 * 4, 4);
  if (pt2.y > p.top + 20 && pt2.y < p.bottom - 20) {
    await tap(f, pt2.x, pt2.y);
    await expect.poll(() => page.evaluate(() => (window as any).T.state.commands.length)).toBe(1);
  }
});

test('長押しで調整：0.35秒置いて下へ30px＝2段下（B4→G4）、右へ30px＝次の拍。画面はスクロールしない', async ({ page }) => {
  const { f, errors } = await open(page);
  await T(page, 'reset', { zoom: 1 });
  const p = await T<{ x: number; y: number }>(page, 'point', 3840 + 960, 4);
  const before = await T<{ scrollLeft: number; scrollTop: number }>(page, 'port');
  await f.touch('touchStart', [[p.x, p.y]]);
  await page.waitForTimeout(350);
  expect(await T(page, 'loupe')).toMatchObject({ hidden: false, name: 'B4', adjusting: true });
  for (let i = 1; i <= 10; i++) {
    await f.touch('touchMove', [[p.x + 3 * i, p.y + 3 * i]]);
    await page.waitForTimeout(16);
  }
  const loupe = await T<{ name: string; where: string; left: number }>(page, 'loupe');
  expect(loupe.name).toBe('G4');
  expect(loupe.where).toContain('2小節 3拍');
  // 拡大鏡は指の横（指に隠れない）
  expect(Math.abs(loupe.left - p.x)).toBeGreaterThan(40);
  await page.screenshot({ path: test.info().outputPath('slide-adjust.png') });
  await f.touch('touchEnd', []);
  await expect.poll(() => T(page, 'eventAt', 3840 + 1920)).toMatchObject({ pitch: { step: 'G', alter: 0, octave: 4 } });
  expect(await T(page, 'loupe')).toMatchObject({ hidden: true });
  const after = await T<{ scrollLeft: number; scrollTop: number }>(page, 'port');
  expect(after).toMatchObject({ scrollLeft: before.scrollLeft, scrollTop: before.scrollTop });
  expect(errors).toEqual([]);
});

test('2本指（拡大の操作）では音が入らない', async ({ page }) => {
  const { f } = await open(page);
  await T(page, 'reset');
  const a = await T<{ x: number; y: number }>(page, 'point', 0, 4);
  const b = await T<{ x: number; y: number }>(page, 'point', 1920, 4);
  await f.touch('touchStart', [[a.x, a.y]]);
  await f.touch('touchStart', [
    [a.x, a.y],
    [b.x, b.y],
  ]);
  await f.touch('touchMove', [
    [a.x - 20, a.y],
    [b.x + 20, b.y],
  ]);
  await f.touch('touchEnd', []);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as any).T.state.commands.length)).toBe(0);
});

test('休符を選んでいるときは、タップした位置に休符が入る。挿入モードでは音の頭だけを選べる', async ({ page }) => {
  const { f } = await open(page);
  await T(page, 'reset', { rest: false });
  for (const at of [0, 960, 1920, 2880]) {
    const p = await T<{ x: number; y: number }>(page, 'point', at, 6);
    await tap(f, p.x, p.y);
  }
  await T(page, 'set', { rest: true });
  const p = await T<{ x: number; y: number }>(page, 'point', 960, 0);
  await tap(f, p.x, p.y);
  await expect.poll(() => T(page, 'eventAt', 960)).toMatchObject({ rest: true });
  // 挿入：2拍目と3拍目の間をタップしても、どちらかの音の頭に入る
  await T(page, 'set', { rest: false, mode: 'insert' });
  const q = await T<{ x: number; y: number }>(page, 'point', 1920, 4);
  await tap(f, q.x - 5, q.y);
  await expect
    .poll(() => page.evaluate(() => (window as any).T.state.commands.at(-1)))
    .toMatchObject({ type: 'note.enter', at: 1920, mode: 'insert' });
});
