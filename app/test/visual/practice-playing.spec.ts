// Phase 4 V5：再生中の練習タブの写真（W0の screens.spec.ts では撮っていなかった場面：再生位置の線と三角）。npm run shots で一緒に撮る。
// V3・V4とぶつからないよう別のファイルにした。番号はV4の19の次。
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { newPhrase } from '../e2e/helpers';

async function shot(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: `shots/${info.project.name}/${name}.png`, animations: 'disabled', caret: 'hide' });
}

test('20 練習タブ（再生中）', async ({ page }, info) => {
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f', 'g', 'a', 'b', 'c']) await page.keyboard.press(k);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-play')).toBeVisible();
  await page.getByTestId('practice-bpm').fill('40');
  await page.getByTestId('practice-bpm').press('Enter');
  await page.getByTestId('practice-countin-0').click();
  await page.getByTestId('practice-loop-all').click();
  await page.getByTestId('play').click();
  await expect(page.getByTestId('playhead')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1200);
  await shot(page, info, '20-practice-playing');
  await page.getByTestId('play').click();
});
