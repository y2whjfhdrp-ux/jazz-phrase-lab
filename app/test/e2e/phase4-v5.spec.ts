// Phase 4 V5：練習タブと楽譜の色。楽譜の印（選択・区間・カーソル・再生位置）の色と形がデザインの決まり（ui/tokens.ts）に従い、
// 練習タブの文字の代用（▶・■・▲・▼・←）がアイコンに置きかわったことを確かめる。PC幅・iPad横・iPad縦で回す。
import { expect, test, type Page } from '@playwright/test';
import { COLORS } from '../../src/ui/tokens';
import { newPhrase } from './helpers';

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
const notes = (page: Page) => page.locator('[data-testid="score"] [data-note-id]:not([data-rest])');

test('区間は帯＋下線、色は決まりの「選択」', async ({ page }) => {
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await expect(notes(page)).toHaveCount(4);
  await page.keyboard.press('Shift+ArrowLeft');
  const range = page.getByTestId('mark-range').first();
  await expect(range).toBeVisible();
  await expect(range.locator('[data-part="underline"]')).toHaveAttribute('fill', COLORS.light.select);
  await expect(range.locator('[data-part="band"]')).toHaveCount(1);
});

test('練習タブ：戻る・再生・半音・オクターブ・Swingのボタンはアイコン（文字の代用なし）', async ({ page }) => {
  await newPhrase(page);
  await page.keyboard.press('c');
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-play')).toBeVisible();
  for (const id of ['back', 'play', 'semi-down', 'semi-up', 'octave-down', 'octave-up', 'practice-swing-down', 'practice-swing-up'])
    await expect(page.getByTestId(id).locator('svg.icon')).toHaveCount(1);
  await expect(page.getByTestId('back')).toHaveText('一覧');
  await expect(page.getByTestId('play')).toHaveText('再生');
  const text = await page.getByTestId('practice-panel').innerText();
  expect(text).not.toMatch(/[▶■▲▼←]/);
});

test('再生位置：線＋下向きの三角、色は決まりの「再生位置」', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebKit（Linuxの自動テスト）では音源の再生が動かない。iPadで確かめる');
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f', 'g', 'a', 'b', 'c']) await page.keyboard.press(k);
  await page.getByTestId('tab-practice').click();
  await page.getByTestId('practice-loop-all').click();
  await page.getByTestId('play').click();
  const line = page.getByTestId('playhead');
  await expect(line).toBeVisible({ timeout: 15_000 });
  const look = await line.evaluate((e) => {
    const s = getComputedStyle(e);
    const head = getComputedStyle(e, '::before');
    return { bg: s.backgroundColor, width: s.width, head: head.borderTopColor, headW: head.borderTopWidth, round: head.borderRadius };
  });
  expect(look).toEqual({ bg: rgb(COLORS.light.playhead), width: '4px', head: rgb(COLORS.light.playhead), headW: '12px', round: '0px' });
  await page.getByTestId('play').click();
  await expect(line).toBeHidden();
});
