// Phase 3 H0：練習タブの枠（URL・編集｜練習の切り替え・見るだけの楽譜・空の差し込み口）、設定画面の空の枠、
// 版の表示の「試し用DB」。PC幅・iPad横・iPad縦の3つで回す（WebKitはGitHubで）。
import { expect, test, type Page } from '@playwright/test';
import { newPhrase } from './helpers';

const notes = (page: Page) => page.locator('[data-testid="score"] [data-note-id]:not([data-rest])');
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/h0-${name}-${project}.png` });

test('編集｜練習を切り替えても、未保存の音を失わない。練習タブの楽譜は見るだけ', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await newPhrase(page);
  const editUrl = page.url();
  await expect(page.getByTestId('tab-edit')).toHaveAttribute('aria-current', 'page');

  // 1音入れて、保存を待たずに練習タブへ
  await page.keyboard.press('c');
  await expect(page.getByTestId('save-status')).toHaveText('○ 未保存');
  await page.getByTestId('tab-practice').click();
  await expect(page).toHaveURL(/#\/phrase\/[^/]+\/practice$/);
  await expect(page.getByTestId('practice-tab')).toBeVisible();
  await expect(page.getByTestId('tab-practice')).toHaveAttribute('aria-current', 'page');
  await expect(notes(page)).toHaveCount(1);
  await expect(page.getByTestId('practice-play')).toContainText('準備中');
  await expect(page.getByTestId('practice-transpose')).toContainText('基準キー');
  // PCは右のパネル、iPadは楽譜の下
  const side = info.project.name === 'pc';
  await expect(page.locator('aside[data-testid="practice-panel"]')).toHaveCount(side ? 1 : 0);
  await shot(page, 'practice', info.project.name);

  // 見るだけ：キーを押しても音は増えない
  await page.keyboard.press('d');
  await page.locator('[data-testid="score"]').click();
  await expect(notes(page)).toHaveCount(1);

  // 編集タブに戻ると、同じ音がある。編集も続けられる
  await page.getByTestId('tab-edit').click();
  await expect(page).toHaveURL(editUrl);
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await expect(notes(page)).toHaveCount(1);
  await page.keyboard.press('e');
  await expect(notes(page)).toHaveCount(2);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });

  // 練習タブのURLで再読み込みしても、そのフレーズの練習タブが開く
  await page.getByTestId('tab-practice').click();
  await page.reload();
  await expect(page.getByTestId('practice-tab')).toBeVisible();
  await expect(notes(page)).toHaveCount(2);

  // 練習タブから一覧へ戻れる
  await page.getByTestId('back').click();
  await expect(page.getByTestId('library')).toBeVisible();
  expect(errors).toEqual([]);
});

test('設定：既定の練習設定・バックアップの枠。版の表示に「試し用DB」', async ({ page }, info) => {
  await page.goto('./#/settings');
  await expect(page.getByTestId('settings-practice')).toContainText('準備中');
  await expect(page.getByTestId('settings-backup')).toContainText('書き出す');
  // 自動テストは試し用の組み立て（本番につながるのは JPL_DB=prod の組み立てだけ）
  await expect(page.getByTestId('settings-version')).toContainText('試し用DB');
  await expect(page.getByTestId('build-info')).toContainText('試し用DB');
  await shot(page, 'settings', info.project.name);
});
