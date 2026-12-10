// Phase 5 Q0：印刷用ページのURL（中身はD1）と、空の差し込み口が画面に何も出さないこと（Q0の判断B）。
import { expect, test } from '@playwright/test';
import { newPhrase } from './helpers';

test('#/print?ids=… で印刷用ページの枠が開き、一覧へ戻れる', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./#/print?ids=a,b');
  await expect(page.getByTestId('print-page')).toHaveAttribute('data-count', '2');
  // D1で中身が入った：ないidは理由を出し、PDFにできるものがないと知らせる
  await expect(page.getByTestId('print-problem')).toHaveCount(2);
  await expect(page.getByTestId('print-empty')).toBeVisible();
  await page.getByTestId('back').click();
  await expect(page.getByTestId('library')).toBeVisible();
  expect(errors).toEqual([]);
});

test('練習タブ・一覧は今までと同じ（中身の入っていない差し込み口は何も出さない。12キーはR2で中身が入った）', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await newPhrase(page);
  await page.getByTestId('tab-practice').click();
  const panel = page.getByTestId('practice-panel');
  await expect(panel).toBeVisible();
  // 練習の操作は、再生・12キー（R2）・習熟度（M1）・移調の4つのまとまり（slots の順）
  const kids = panel.locator(':scope > *');
  await expect(kids).toHaveCount(4);
  await expect(kids.nth(0)).toHaveAttribute('data-testid', 'practice-play');
  await expect(kids.nth(1)).toHaveAttribute('data-testid', 'practice-twelve');
  await expect(kids.nth(2)).toHaveAttribute('data-testid', 'practice-mastery');
  await expect(kids.nth(3)).toHaveAttribute('data-testid', 'practice-transpose');
  await page.getByTestId('back').click();
  await expect(page.getByTestId('library')).toBeVisible();
  await expect(page.getByTestId('phrase-row')).toHaveCount(1);
  expect(errors).toEqual([]);
});
