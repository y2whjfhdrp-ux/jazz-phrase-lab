import { expect, test } from '@playwright/test';

test('空の画面が開けて、エラーが出ない', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Jazz Phrase Lab' })).toBeVisible();
  await expect(page.getByTestId('build-info')).toContainText('版 0.0.1');

  // ダブルタップ拡大を止める設定が効いていること
  const touchAction = await page.evaluate(() => getComputedStyle(document.body).touchAction);
  expect(touchAction).toBe('manipulation');

  await page.screenshot({ path: `test-results/screens/${info.project.name}.png` });
  expect(errors).toEqual([]);
});
