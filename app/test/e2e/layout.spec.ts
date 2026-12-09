// B2 選択表示・C3 画面の配置。PC幅・iPad横・iPad縦の3つで回し、画面を test-results/screens に保存する。
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { newPhrase } from './helpers';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}
async function open(page: Page) {
  await newPhrase(page);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
}
const isPc = (info: TestInfo) => info.project.name === 'pc';
const tap = (page: Page, info: TestInfo, testId: string) =>
  info.project.use.hasTouch ? page.getByTestId(testId).tap() : page.getByTestId(testId).click();
// fullPage にすると、撮る間だけ画面の条件（指かマウスか）が変わって配置が切り替わるので、見えている範囲だけ撮る
const shot = (page: Page, info: TestInfo, name: string) =>
  page.screenshot({ path: `test-results/screens/${name}-${info.project.name}.png`, fullPage: false });
/** 選んだ音の、色を変えた形の色 */
const selectedFill = (page: Page) =>
  page.locator('[data-testid="score"] [data-selected] path').evaluateAll((ps) =>
    ps.map((p) => getComputedStyle(p).fill).filter((f) => f !== 'none'),
  );
const noteFill = (page: Page) =>
  page.locator('[data-testid="score"] [data-note-id]:not([data-selected]) .vf-notehead path').first().evaluate((p) => getComputedStyle(p).fill);

test('B2：選んだ音は色＋枠、カーソルはI字（V5）。C3：PCは右パネル、iPadは下のシート', async ({ page }, info) => {
  const errors = watchErrors(page);
  await open(page);
  for (const k of ['c', 'd', 'e']) await page.keyboard.press(k);

  // カーソル：縦線＋上下の短い横棒（I字。V5で再生位置の▼と形を分けた）、音は選んでいない
  const cursor = page.getByTestId('cursor');
  await expect(cursor).toHaveAttribute('data-at', '2880');
  await expect(cursor).toHaveAttribute('data-shape', 'ibeam');
  await expect(cursor.locator('rect')).toHaveCount(3);
  await expect(page.getByTestId('mark-item')).toHaveCount(0);
  if (isPc(info)) await expect(page.getByTestId('inspector')).toContainText('1小節 4拍');
  else await expect(page.getByTestId('bottom-sheet')).toHaveCount(0);

  // ↑で直前の音（E4→F4）を選んだ状態になる
  await page.keyboard.press('ArrowUp');
  await expect(page.getByTestId('mark-item')).toHaveCount(1);
  await expect(page.getByTestId('cursor')).toHaveCount(0);
  expect(new Set(await selectedFill(page))).toEqual(new Set(['rgb(43, 76, 126)']));
  expect(await noteFill(page)).toBe('rgb(35, 32, 27)');
  // 枠が符頭を囲んでいる
  const head = await page.locator('[data-selected] .vf-notehead').first().boundingBox();
  const frame = await page.getByTestId('mark-item').boundingBox();
  expect(frame!.x).toBeLessThan(head!.x);
  expect(frame!.x + frame!.width).toBeGreaterThan(head!.x + head!.width);

  if (isPc(info)) {
    await expect(page.getByTestId('side-panel')).toBeVisible();
    await expect(page.getByTestId('bottom-sheet')).toHaveCount(0);
    await expect(page.getByTestId('inspector')).toContainText('F4・4分（1小節 3拍）');
  } else {
    await expect(page.getByTestId('side-panel')).toHaveCount(0);
    await expect(page.getByTestId('bottom-sheet')).toBeVisible();
    await expect(page.getByTestId('inspector')).toContainText('F4・4分（1小節 3拍）');
  }
  await shot(page, info, 'b2-selected');

  if (!isPc(info)) {
    // 閉じると選択をやめて、選んでいた音の頭にカーソル
    await tap(page, info, 'sheet-close');
    await expect(page.getByTestId('bottom-sheet')).toHaveCount(0);
    await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '1920');
    await expect(page.locator('[data-selected]')).toHaveCount(0);
  } else {
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-selected]')).toHaveCount(0);
    await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '1920');
  }
  expect(errors).toEqual([]);
});

test('B2：選択が変わっても楽譜は描き直さない（上の層だけ）', async ({ page }) => {
  await open(page);
  for (const k of ['c', 'd', 'e']) await page.keyboard.press(k);
  await page.evaluate(() => {
    (document.querySelector('[data-testid="score-svg"]') as unknown as { __same: boolean }).__same = true;
  });
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '960');
  expect(await page.evaluate(() => (document.querySelector('[data-testid="score-svg"]') as unknown as { __same?: boolean }).__same)).toBe(true);
});

test('C3：折返し／一段・倍率を切り替えられ、再読み込みしても覚えている', async ({ page }, info) => {
  const errors = watchErrors(page);
  await open(page);
  const svg = page.locator('[data-testid="score-svg"]');
  const zoomBtn = (label: string) => page.getByTestId('zoom-switch').getByRole('radio', { name: label });
  // 最初の倍率：iPadは150%、PCは100%
  await expect(zoomBtn(isPc(info) ? '100%' : '150%')).toHaveAttribute('aria-checked', 'true');
  await expect(svg).toHaveAttribute('data-layout', 'wrap');

  const before = await svg.evaluate((s) => s.getBoundingClientRect().height);
  if (info.project.use.hasTouch) await zoomBtn('75%').tap();
  else await zoomBtn('75%').click();
  await expect(zoomBtn('75%')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => svg.evaluate((s) => s.getBoundingClientRect().height)).toBeLessThan(before);

  const lineBtn = page.getByTestId('layout-switch').getByRole('radio', { name: '一段' });
  if (info.project.use.hasTouch) await lineBtn.tap();
  else await lineBtn.click();
  await expect(svg).toHaveAttribute('data-layout', 'line');
  await shot(page, info, 'c3-line-75');

  await page.reload();
  await expect(page.locator('[data-testid="score-svg"]')).toHaveAttribute('data-layout', 'line');
  await expect(zoomBtn('75%')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

test('C3：一段表示で16小節は楽譜の枠の中で横にスクロールし、画面全体は横にはみ出さない', async ({ page }, info) => {
  await open(page);
  // 16小節のフレーズを、保存場所に直接入れて開き直す
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jpl-user-00000000-0000-4000-8000-00000000000a');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const [p] = await new Promise<any[]>((ok) => {
      const r = db.transaction('phrases').objectStore('phrases').getAll();
      r.onsuccess = () => ok(r.result);
    });
    const measures = Array.from({ length: 16 }, (_, i) => ({ at: i * 3840, len: 3840, time: '4/4' }));
    const steps = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
    const events = Array.from({ length: 64 }, (_, i) => ({
      id: `n${i}`,
      at: i * 960,
      len: 960,
      pitch: { step: steps[i % 7], alter: 0, octave: 4 + Math.floor((i % 14) / 7) },
    }));
    p.score = { ...p.score, measures, events };
    await new Promise((ok) => {
      const t = db.transaction('phrases', 'readwrite');
      t.objectStore('phrases').put(p);
      t.oncomplete = ok;
    });
    db.close();
  });
  await page.reload();
  await expect(page.locator('[data-testid="score"] [data-note-id]')).toHaveCount(64);
  const wrapRows = await page.evaluate(() => new Set([...document.querySelectorAll('[data-testid="score"] [data-measure]')].map((e) => Math.round(e.getBoundingClientRect().y))).size);
  expect(wrapRows).toBeGreaterThan(1);
  await shot(page, info, 'c3-wrap-16');

  const lineBtn = page.getByTestId('layout-switch').getByRole('radio', { name: '一段' });
  if (info.project.use.hasTouch) await lineBtn.tap();
  else await lineBtn.click();
  const area = page.locator('.score-area');
  await expect.poll(() => area.evaluate((a) => a.scrollWidth > a.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, info, 'c3-line-16');
});

test('C3：画面鍵盤はPCでは閉じて、iPadでは開いて始まる。折りたためる', async ({ page }, info) => {
  await open(page);
  const toggle = page.getByTestId('piano-toggle');
  const key = page.getByTestId('piano-C4');
  if (isPc(info)) {
    await expect(key).toHaveCount(0);
    await toggle.click();
    await expect(key).toBeVisible();
  } else {
    await expect(key).toBeVisible();
    await toggle.tap();
    await expect(key).toHaveCount(0);
  }
  // 画面全体が横にはみ出さない（iPad縦でもツールバーが折り返す）
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('C3：ダークにすると、開いたまま楽譜の色が切り替わる', async ({ page }, info) => {
  const errors = watchErrors(page);
  await open(page);
  for (const k of ['c', 'd', 'e', 'ArrowUp']) await page.keyboard.press(k);
  expect(await noteFill(page)).toBe('rgb(35, 32, 27)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => noteFill(page)).toBe('rgb(241, 236, 226)');
  expect(new Set(await selectedFill(page))).toEqual(new Set(['rgb(143, 176, 234)']));
  await shot(page, info, 'c3-dark');
  expect(errors).toEqual([]);
});
