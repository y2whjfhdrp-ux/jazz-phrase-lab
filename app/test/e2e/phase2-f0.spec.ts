// Phase 2 F0：画面のURL（空の画面）、新しい版のデータは「読むだけ」、別のタブの変更が一覧に届く。
import { expect, test, type Page } from '@playwright/test';
import { newPhrase } from './helpers';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}
const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace('#/phrase/', ''));

test('Phase 2の画面はURLで開け、「← 一覧」で戻れる（中身は後の作業で作る）', async ({ page }) => {
  const errors = watchErrors(page);
  for (const [hash, id] of [
    ['#/login', 'screen-login'],
    ['#/trash', 'screen-trash'],
    ['#/settings', 'screen-settings'],
    ['#/selftest', 'screen-selftest'],
    ['#/phrase/x/conflict', 'screen-conflict'],
  ]) {
    await page.goto(`./${hash}`);
    await expect(page.getByTestId(id!)).toBeVisible();
    await page.getByTestId('back').click();
    await expect(page.getByTestId('library')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('新しい版のアプリで保存されたフレーズは「読むだけ」：一覧に印、開くと帯が出て編集できない', async ({ page }) => {
  const errors = watchErrors(page);
  await newPhrase(page);
  const id = idOf(page);
  await page.getByTestId('back').click();
  // 保存データの版を、このアプリより新しい3にする（新しい版のアプリが書いた代わり）
  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jpl-user-00000000-0000-4000-8000-00000000000a');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const tx = db.transaction(['phrases', 'heads'], 'readwrite');
    const ph = tx.objectStore('phrases');
    const hd = tx.objectStore('heads');
    ph.get(id).onsuccess = (e) => ph.put({ ...(e.target as IDBRequest).result, schema: 3, newField: '新しい項目' });
    hd.get(id).onsuccess = (e) => hd.put({ ...(e.target as IDBRequest).result, schema: 3, readOnly: true });
    await new Promise((ok) => (tx.oncomplete = ok));
    db.close();
  }, id);
  await page.reload();
  const row = page.getByTestId('phrase-row').first();
  await expect(row).toHaveAttribute('data-readonly', 'true');
  await expect(row.getByTestId('phrase-readonly')).toBeVisible();
  await expect(row.getByTestId('phrase-duplicate')).toHaveCount(0);
  await expect(row.getByTestId('phrase-delete')).toHaveCount(0);

  await row.getByTestId('phrase-open').click();
  await expect(page.getByTestId('readonly-banner')).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveText('🔒 読むだけ');
  await expect(page.getByTestId('save')).toBeDisabled();
  const notes = page.locator('[data-testid="score"] [data-note-id]:not([data-rest])');
  await expect(notes).toHaveCount(0);
  if (!test.info().project.use.hasTouch) {
    await page.keyboard.press('c');
    await expect(page.getByTestId('message')).toContainText('読むだけ');
    await expect(notes).toHaveCount(0);
  }
  await page.getByTestId('back').click();
  await expect(page.getByTestId('library')).toBeVisible();
  expect(errors).toEqual([]);
});

test('別のタブで作ったフレーズが、再読み込みしなくても一覧に出る（変更の知らせ）', async ({ page, context }) => {
  await page.goto('./');
  await expect(page.getByTestId('library-empty')).toBeVisible();
  const other = await context.newPage();
  await newPhrase(other);
  await other.getByTestId('title').click();
  await other.getByTestId('title-input').fill('別のタブ');
  await other.keyboard.press('Enter');
  await expect(other.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  await expect(page.getByTestId('phrase-row')).toHaveCount(1);
  await expect(page.getByTestId('phrase-row').first()).toContainText('別のタブ');
  await other.close();
});
