// Phase 4 V4：拡大鏡の写真（W0の screens.spec.ts では撮っていなかった場面）。npm run shots で一緒に撮る。
// 楽譜を押したまま調整モード（0.25秒の長押し）にして撮り、離す。V3・V5とぶつからないよう別のファイルにした。
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { newPhrase } from '../e2e/helpers';

async function shot(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: `shots/${info.project.name}/${name}.png`, animations: 'disabled', caret: 'hide' });
}

test('19 拡大鏡', async ({ page }, info) => {
  await newPhrase(page);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  const box = (await page.locator('[data-testid="score"] [data-measure="0"]').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await expect(page.getByTestId('touch-loupe')).toHaveClass(/adjusting/);
  await shot(page, info, '19-edit-loupe');
  // 楽譜の外で離す（V4⑤：前はここで拡大鏡が残っていた）
  await page.mouse.move(5, 5);
  await page.mouse.up();
});
