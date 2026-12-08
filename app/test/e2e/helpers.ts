// e2eの共通の手順。D1から、アプリを開くと一覧が出るので、新しいフレーズを最初の値（4/4・ハ長調・4小節）で作って編集画面に入る。
import { expect, type Page } from '@playwright/test';

// e2eのふだんの端末のDB：前にログインした人（test/e2e/signed-in.json の jpl.lastUser）のDB。テストでは文字で直接書いている
export const USER_DB = 'jpl-user-00000000-0000-4000-8000-00000000000a';

export async function newPhrase(page: Page) {
  await page.goto('./');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-create').click();
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  // 編集タブは読み込み中にも出るので、楽譜が描かれる（＝キー入力を受け付け始めた）まで待つ
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
}

/**
 * WebKit（Safariのエンジン）は、ページの読み込み直しで打ち切られた通信を console のエラーとして出す
 * （「Fetch API cannot load … due to access control checks.」）。アプリの誤りではないので、エラーを数えるテストでは数えない。
 * Chromiumは同じ場面で「Failed to load resource」と出す。本物の通信の誤り（CORSなど）はChromiumの3台で捕まえる
 */
export const ABORTED_BY_RELOAD = /Fetch API cannot load .* due to access control checks/;
