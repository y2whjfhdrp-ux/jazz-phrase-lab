// Phase 1のコードレビューで見つかった不具合の直し（画面から確かめる分）
import { expect, test } from '@playwright/test';
import { newPhrase } from './helpers';

test('タイを断られたら、入力中でも理由が出る', async ({ page }) => {
  await newPhrase(page);
  // 高さの違う2音：タイではつなげない
  await page.keyboard.press('c');
  await page.keyboard.press('d');
  await page.getByTestId('tie').click();
  await expect(page.getByTestId('message')).toContainText('タイは同じ高さ');
  // 入力カーソルはそのまま（続けて入れられる）
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '1920');
});

test('音源の準備中に停止を押したら、あとから鳴り出さない', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音源の再生が動かない。再生はChromiumと実機のiPadで確かめる');
  // 音源の読み込みをわざと遅くする
  await page.route('**/samples/*.mp3', async (route) => {
    await new Promise((ok) => setTimeout(ok, 1200));
    await route.continue();
  });
  await newPhrase(page);
  await page.keyboard.press('c');
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveText('■ 停止');
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveText('▶ 再生');
  // 読み込みが終わるころまで待っても、再生位置の線は出ない
  await page.waitForTimeout(2500);
  await expect(page.getByTestId('playhead')).toBeHidden();
  await expect(page.getByTestId('play')).toHaveText('▶ 再生');
  // もう一度押せば、ふつうに鳴る
  await page.getByTestId('play').click();
  await expect(page.getByTestId('playhead')).toBeVisible({ timeout: 10000 });
  await page.getByTestId('play').click();
  await expect(page.getByTestId('playhead')).toBeHidden();
});
