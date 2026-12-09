// Phase 4 V3：一覧まわりの画面をデザインの決まり（app/docs/Design.md、案B 五線紙）にそろえた。
// 色や余白の良し悪しは写真（npm run shots）で見る。ここでは、動きにかかわる決まりだけを確かめる：
// - 戻る・ゴミ箱・設定などの入口はボタンの形で、指で押せる大きさ（44px以上：POC-03）。アイコンが付き、文字も残る
// - 状態や選んでいる印は、文字の記号（↑ ⚠ ● ○）ではなくアイコン＋文字で出す
// - 競合の見比べ画面のボタンも、決まりのボタンの形（地・線の色）になる
// PC幅・iPad横・iPad縦の3つで回す。
import { expect, test, type Locator, type Page } from '@playwright/test';
import { newPhrase } from './helpers';
import { COLORS } from '../../src/ui/tokens';

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

/** 押せる大きさ（高さ・幅とも44px以上） */
async function touchable(el: Locator) {
  const box = await el.boundingBox();
  expect(box, '画面に出ていない').not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
}
const hasIcon = (el: Locator) => expect(el.locator('svg.icon')).toHaveCount(1);

test('一覧：新規作成・取り込み・ゴミ箱・設定にアイコンが付き、文字も残る。送信待ちはアイコン＋文字', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  for (const id of ['library-new', 'library-import', 'library-trash', 'library-settings']) {
    const el = page.getByTestId(id);
    await touchable(el);
    await hasIcon(el);
  }
  await expect(page.getByTestId('library-new')).toHaveText('新規作成');
  await expect(page.getByTestId('library-trash')).toHaveText('ゴミ箱');
  await expect(page.getByTestId('library-settings')).toHaveText('設定');

  await newPhrase(page);
  await page.keyboard.press('c');
  await page.getByTestId('back').click();
  const row = page.getByTestId('phrase-row').first();
  const sync = row.getByTestId('phrase-sync');
  await expect(sync).toHaveText('送信待ち');
  await hasIcon(sync);
  await hasIcon(row.getByTestId('phrase-duplicate'));
  await hasIcon(row.getByTestId('phrase-delete'));
  expect(errors).toEqual([]);
});

for (const [hash, screen] of [
  ['#/settings', 'screen-settings'],
  ['#/trash', 'screen-trash'],
  ['#/selftest', 'screen-selftest'],
] as const) {
  test(`${hash}：「一覧」に戻る入口はボタンの形で、押せる大きさ・アイコン付き`, async ({ page }) => {
    await page.goto(`./${hash}`);
    await expect(page.getByTestId(screen)).toBeVisible();
    const back = page.getByTestId('back');
    await expect(back).toHaveText('一覧');
    await touchable(back);
    await hasIcon(back);
    await expect(back).toHaveCSS('text-decoration-line', 'none');
    await back.click();
    await expect(page.getByTestId('library')).toBeVisible();
  });
}

test('設定のテーマ：選んでいるものだけに印（アイコン）が付き、●○の文字は使わない', async ({ page }) => {
  await page.goto('./#/settings');
  const choices = page.getByTestId('theme-choices');
  await expect(choices).not.toContainText('●');
  await expect(choices).not.toContainText('○');
  await expect(page.getByTestId('theme-system')).toHaveAttribute('aria-checked', 'true');
  await hasIcon(page.getByTestId('theme-system'));
  await expect(page.getByTestId('theme-dark').locator('svg.icon')).toHaveCount(0);
  await page.getByTestId('theme-dark').click();
  await expect(page.getByTestId('theme-dark')).toHaveAttribute('aria-checked', 'true');
  await hasIcon(page.getByTestId('theme-dark'));
  await expect(page.getByTestId('theme-system').locator('svg.icon')).toHaveCount(0);
  // 選んだ切り替えは紺で塗る（Design.md §5）
  await expect(page.getByTestId('theme-dark')).toHaveCSS('background-color', rgb(COLORS.dark.accent));
  await page.getByTestId('theme-system').click();
});

test('競合の見比べ（フレーズが無いとき）：ボタンは決まりの形（地・線の色、44px以上）', async ({ page }) => {
  await page.goto('./#/phrase/x/conflict');
  await expect(page.getByTestId('screen-conflict')).toBeVisible();
  const back = page.getByTestId('back');
  await expect(back).toHaveText('一覧');
  await touchable(back);
  await hasIcon(back);
  const dark = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
  const c = dark ? COLORS.dark : COLORS.light;
  await expect(back).toHaveCSS('background-color', rgb(c.button));
  await expect(back).toHaveCSS('border-top-color', rgb(c.line));
});
