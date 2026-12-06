// e2eの共通の手順。D1から、アプリを開くと一覧が出るので、新しいフレーズを最初の値（4/4・ハ長調・4小節）で作って編集画面に入る。
import { expect, type Page } from '@playwright/test';

export async function newPhrase(page: Page) {
  await page.goto('./');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-create').click();
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  // 編集タブは読み込み中にも出るので、楽譜が描かれる（＝キー入力を受け付け始めた）まで待つ
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
}
