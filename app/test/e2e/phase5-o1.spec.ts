// Phase 5 O1：音域の自動調整（設計§3、FR-TR-04の自動、AT-19・35）。
// 設定画面の音域（端末に1つ・初期値E2〜B♭4）と、練習タブのオクターブの手動｜自動。
// 楽譜の音の高さは、T2と同じく音をタップしたときの「綴り直し」の欄の音名で確かめる。PC幅・iPad横・iPad縦の3つで回す（WebKitはGitHubで）。
import { expect, test, type Page } from '@playwright/test';
import { newPhrase } from './helpers';

const notes = (page: Page) => page.locator('[data-testid="practice-score"] [data-note-id]:not([data-rest])');
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/o1-${name}-${project}.png` });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function pitchOf(page: Page, n: number) {
  const head = notes(page).nth(n).locator('.vf-notehead').first();
  await head.scrollIntoViewIfNeeded();
  const box = (await head.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  const label = page.getByTestId('respell').locator('span').first();
  await expect(label).toContainText('の綴り直し');
  return (await label.textContent())!.replace(/ の綴り直し.*$/, '').trim();
}

/** 設定画面で音域を選ぶ（音名で） */
async function setRange(page: Page, low: string, high: string) {
  await page.goto('./#/settings');
  const sec = page.getByTestId('settings-range');
  await expect(sec).toBeVisible();
  // 最低音の選択肢は最高音より下だけなので、広げる側から選ぶ
  await sec.getByTestId('range-high').selectOption({ label: 'C8' });
  await sec.getByTestId('range-low').selectOption({ label: low });
  await sec.getByTestId('range-high').selectOption({ label: high });
}

/** C4 D4 E4 F4 を入れて、練習タブへ */
async function practiceWithNotes(page: Page) {
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-transpose')).toBeVisible();
  await expect(notes(page)).toHaveCount(4);
}

test('設定の音域：初期値はE2〜B♭4。変えると端末に覚え、ボタンで初期値に戻る', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('./#/settings');
  const sec = page.getByTestId('settings-range');
  await expect(sec.getByTestId('range-low').locator('option:checked')).toHaveText('E2');
  await expect(sec.getByTestId('range-high').locator('option:checked')).toHaveText('B♭4');
  await expect(sec.getByTestId('range-reset')).toBeDisabled();
  // 最低音より下の音は最高音に選べない（逆にならない）
  await expect(sec.getByTestId('range-high').locator('option').first()).toHaveText('F2');

  await sec.getByTestId('range-low').selectOption({ label: 'G2' });
  await sec.getByTestId('range-high').selectOption({ label: 'D5' });
  await page.reload();
  await expect(sec.getByTestId('range-low').locator('option:checked')).toHaveText('G2');
  await expect(sec.getByTestId('range-high').locator('option:checked')).toHaveText('D5');
  await shot(page, 'settings', info.project.name);

  await sec.getByTestId('range-reset').click();
  await expect(sec.getByTestId('range-low').locator('option:checked')).toHaveText('E2');
  await expect(sec.getByTestId('range-high').locator('option:checked')).toHaveText('B♭4');
  expect(errors).toEqual([]);
});

test('自動：音域に収まるオクターブを選び、音程の関係は保つ。手動に戻すと手動の値。再読み込みでも覚えている', async ({ page }, info) => {
  const errors = watchErrors(page);
  await setRange(page, 'C3', 'B3');
  await practiceWithNotes(page);
  // 初期は手動
  await expect(page.getByTestId('octave-manual')).toHaveAttribute('aria-checked', 'true');
  expect(await pitchOf(page, 0)).toBe('C4');

  await page.getByTestId('octave-auto').click();
  await expect(page.getByTestId('octave-auto')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('octave')).toHaveText('−1');
  await expect(page.getByTestId('octave-up')).toHaveCount(0);
  await expect(page.getByTestId('octave-range')).toContainText('C3〜B3');
  expect(await pitchOf(page, 0)).toBe('C3');
  await shot(page, 'auto', info.project.name);
  expect(await pitchOf(page, 3)).toBe('F3');

  // キーを変えても自動のまま（F → 完全4度上、C3〜B3 に収まるのは F3〜B♭3）
  await page.getByTestId('transpose-key').selectOption({ label: 'F' });
  await expect(page.getByTestId('octave-auto')).toHaveAttribute('aria-checked', 'true');
  expect(await pitchOf(page, 0)).toBe('F3');
  expect(await pitchOf(page, 3)).toBe('B♭3');

  // 楽譜を保存してから読み込み直す（練習の設定はフレーズごとに端末に覚える）
  await page.getByTestId('tab-edit').click();
  await page.getByTestId('save').click();
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await page.getByTestId('tab-practice').click();
  await page.reload();
  await expect(page.getByTestId('practice-transpose')).toBeVisible();
  await expect(page.getByTestId('octave-auto')).toHaveAttribute('aria-checked', 'true');
  expect(await pitchOf(page, 0)).toBe('F3');

  // 元のキー：キーは戻るが、自動のまま
  await page.getByTestId('transpose-reset').click();
  await expect(page.getByTestId('octave-auto')).toHaveAttribute('aria-checked', 'true');
  expect(await pitchOf(page, 0)).toBe('C3');

  // 手動に戻すと、手動のオクターブ（0）
  await page.getByTestId('octave-manual').click();
  await expect(page.getByTestId('octave')).toHaveText('0');
  expect(await pitchOf(page, 0)).toBe('C4');
  expect(errors).toEqual([]);
});

test('自動：収まらないときは知らせて、旋律は変えない（AT-19）', async ({ page }, info) => {
  const errors = watchErrors(page);
  await setRange(page, 'C4', 'D4'); // 2半音。フレーズ（C4〜F4、5半音）より狭い
  await practiceWithNotes(page);
  await page.getByTestId('octave-auto').click();
  await expect(page.getByTestId('transpose-notices')).toContainText('フレーズの音域（5半音）が設定の音域（2半音）より広いので、2音はみ出しています');
  await expect(page.getByTestId('octave')).toHaveText('0');
  expect(await pitchOf(page, 0)).toBe('C4');
  expect(await pitchOf(page, 3)).toBe('F4');
  await shot(page, 'too-wide', info.project.name);
  expect(errors).toEqual([]);
});

test('自動のまま上書きすると、選ばれたオクターブで書き換える', async ({ page }) => {
  await setRange(page, 'C3', 'B3');
  await practiceWithNotes(page);
  await page.getByTestId('octave-auto').click();
  await expect(page.getByTestId('octave')).toHaveText('−1');
  await page.getByTestId('transpose-overwrite').click();
  await expect(page.getByTestId('confirm-overwrite')).toContainText('（オクターブ−1）');
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('transpose-note')).toContainText('書き換えました');
  // 正本が C3〜F3 になったので、自動のままでも動かさない
  await expect(page.getByTestId('octave-auto')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('octave')).toHaveText('0');
  expect(await pitchOf(page, 0)).toBe('C3');
  await expect(page.getByTestId('transpose-overwrite')).toBeDisabled();
});
