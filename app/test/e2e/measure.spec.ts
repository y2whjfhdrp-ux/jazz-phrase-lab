// A3 小節の欄：拍子・調号・まとめ方・弱起・音部記号・小節の追加と削除を、画面から操作して確かめる。
// PC幅は右パネル、iPadは音を選んだときの下のシートから。画面を test-results/screens に保存する。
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
const isPc = (info: TestInfo) => info.project.name === 'pc';
const shot = (page: Page, info: TestInfo, name: string) =>
  page.screenshot({ path: `test-results/screens/${name}-${info.project.name}.png`, fullPage: false });
const press = (page: Page, info: TestInfo, testId: string) =>
  info.project.use.hasTouch ? page.getByTestId(testId).tap() : page.getByTestId(testId).click();
/** 描いた小節の数（五線1本ずつに data-measure が付いている） */
const staves = (page: Page) => page.locator('[data-testid="score"] [data-measure]').count();

test('A3：小節の欄で拍子・調号・まとめ方・弱起・音部記号・小節の数を変えられる', async ({ page }, info) => {
  const errors = watchErrors(page);
  await newPhrase(page);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await expect.poll(() => staves(page)).toBe(4);
  // PCはカーソルを1小節目へ戻す。iPadは直前の音を選ぶと下のシートが出る（↑なので半音上がる）
  await page.keyboard.press(isPc(info) ? 'ArrowLeft' : 'ArrowUp');
  // E1：iPadの下のシートは「音｜コード｜小節」の切り替え。小節の欄を開く
  if (!isPc(info)) await press(page, info, 'sheet-tab-measure');
  const tools = page.getByTestId('measure-tools');
  await expect(tools).toBeVisible();
  await expect(tools).toContainText('1小節目');

  // 調号：音を選んだまま（iPadはシートが閉じない）
  await page.getByTestId('measure-key').selectOption('2');
  await expect(page.getByTestId('measure-key')).toHaveValue('2');
  await expect(tools).toBeVisible();
  await expect(page.locator('[data-testid="score"] .vf-keysignature').first()).toBeVisible();

  // 音部記号
  await press(page, info, 'clef-bass');
  await expect(page.getByTestId('clef-bass')).toHaveAttribute('aria-checked', 'true');
  await expect(tools).toBeVisible();
  await press(page, info, 'clef-treble');

  // 拍子：4/4×4 → 3/4。4分4つは2小節にまたがり、小節の数（4）は減らない
  await page.getByTestId('measure-time').selectOption('3/4');
  await expect(page.getByTestId('measure-time')).toHaveValue('3/4');
  await expect.poll(() => staves(page)).toBe(4);
  await shot(page, info, 'a3-time-key');

  // 7/8にすると、まとめ方を選べる
  await page.getByTestId('measure-time').selectOption('7/8');
  const beams = page.getByTestId('measure-beams');
  await expect(beams).toHaveValue('960+960+1440');
  await beams.selectOption('1440+960+960');
  await expect(page.getByTestId('measure-beams')).toHaveValue('1440+960+960');

  // 弱起（8分）を付けると小節が1つ増え、やめると戻る
  const before = await staves(page);
  await page.getByTestId('measure-pickup').selectOption('480');
  await expect.poll(() => staves(page)).toBe(before + 1);
  await expect(page.getByTestId('measure-pickup')).toHaveValue('480');
  await shot(page, info, 'a3-pickup');
  await page.getByTestId('measure-pickup').selectOption('0');
  await expect.poll(() => staves(page)).toBe(before);

  // 小節を足す・消す
  await press(page, info, 'measure-add');
  await expect.poll(() => staves(page)).toBe(before + 1);
  await press(page, info, 'measure-delete');
  await expect.poll(() => staves(page)).toBe(before);

  // 再読み込みしても残っている（保存される）
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 10_000 });
  await page.reload();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await expect.poll(() => staves(page)).toBe(before);
  expect(errors).toEqual([]);
});

test('A3：断られた操作は理由を出し、楽譜は変えない', async ({ page }, info) => {
  await newPhrase(page);
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await page.keyboard.press('c');
  if (!isPc(info)) {
    await page.keyboard.press('ArrowUp');
    // E1：下のシートの「小節」の欄を開く
    await press(page, info, 'sheet-tab-measure');
  }
  await page.getByTestId('measure-pickup').selectOption('960');
  // 弱起の小節（曲頭）に音を入れる
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('g');
  if (!isPc(info)) await page.keyboard.press('ArrowUp');
  const n = await staves(page);
  // 弱起をやめると音が消えるので断る
  await page.getByTestId('measure-pickup').selectOption('0');
  await expect(page.getByTestId('message')).toContainText('やめられません');
  expect(await staves(page)).toBe(n);
  await expect(page.getByTestId('measure-pickup')).toHaveValue('960');
});
