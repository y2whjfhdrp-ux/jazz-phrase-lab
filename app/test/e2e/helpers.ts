// e2eの共通の手順。D1から、アプリを開くと一覧が出るので、新しいフレーズを最初の値（4/4・ハ長調・4小節）で作って編集画面に入る。
import { expect, type Page } from '@playwright/test';

export async function newPhrase(page: Page) {
  await page.goto('./');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-create').click();
  await expect(page.getByTestId('edit-tab')).toBeVisible();
}
