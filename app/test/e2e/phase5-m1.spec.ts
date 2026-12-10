// Phase 5 M1：習熟度（設計§4.1、FR-LIB-06・FR-TR-03、AT-05・23・36・37）。
// 練習タブの12キーのボタン（1タップで 未習得→練習中→習得済み）、一覧の「習得済み n/12」・絞り込み・並べ替え、
// 別名保存の「引き継ぐ／初期化する」、音を直したときの一度だけの確認、ゴミ箱から戻すと習熟度も戻る。
// PC幅・iPad横・iPad縦の3つで回す（WebKitはGitHubで）。
import { expect, test, type Page } from '@playwright/test';
import { newPhrase } from './helpers';

const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/m1-${name}-${project}.png` });
const key = (page: Page, pc: number) => page.locator(`[data-testid="mastery-key"][data-pc="${pc}"]`);
const rows = (page: Page) => page.getByTestId('phrase-row');

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** 新しいフレーズ（名前つき）に C4 D4 E4 F4 を入れて、練習タブへ */
/** 一覧へ戻る（保存して閉じ終わり、一覧が出るまで待つ） */
async function back(page: Page) {
  await page.getByTestId('back').click();
  await expect(page.getByTestId('library-new')).toBeVisible();
}

async function practiceWithNotes(page: Page, title?: string) {
  await newPhrase(page);
  if (title) {
    await page.getByTestId('title').click();
    await page.getByTestId('title-input').fill(title);
    await page.getByTestId('title-input').press('Enter');
    await expect(page.getByTestId('title')).toHaveText(title);
  }
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-mastery')).toBeVisible();
}

/** 編集タブで保存が終わるまで待ってから、練習タブに戻る（自動保存。練習タブには保存の状態の表示がない） */
async function saved(page: Page) {
  await page.getByTestId('tab-edit').click();
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 10_000 });
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-mastery')).toBeVisible();
}

test('練習タブ：12キーは4度圏の順。タップで 未習得→練習中→習得済み→未習得。保存され、再読み込みしても残る', async ({ page }, info) => {
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  const keys = page.getByTestId('mastery-key');
  await expect(keys).toHaveCount(12);
  await expect(keys).toHaveText(['C', 'F', 'B♭', 'E♭', 'A♭', 'D♭', 'G♭', 'B', 'E', 'A', 'D', 'G']);
  await expect(page.getByTestId('mastery-summary')).toHaveText('習得済み 0/12');

  await key(page, 0).click();
  await expect(key(page, 0)).toHaveAttribute('data-level', 'learning');
  await expect(key(page, 0)).toHaveAttribute('aria-label', 'C：練習中');
  await key(page, 0).click();
  await expect(key(page, 0)).toHaveAttribute('data-level', 'mastered');
  await key(page, 10).click();
  await expect(page.getByTestId('mastery-summary')).toHaveText('習得済み 1/12・練習中 1');
  // 押せる大きさは44px以上（Design.md §5）
  const box = (await key(page, 0).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await shot(page, 'practice', info.project.name);

  await saved(page);
  await page.reload();
  await expect(key(page, 0)).toHaveAttribute('data-level', 'mastered');
  await expect(key(page, 10)).toHaveAttribute('data-level', 'learning');
  // 習得済み→未習得
  await key(page, 0).click();
  await expect(key(page, 0)).toHaveAttribute('data-level', 'none');
  await expect(page.getByTestId('mastery-summary')).toHaveText('習得済み 0/12・練習中 1');
  expect(errors).toEqual([]);
});

test('一覧：「習得済み n/12」を出し、習熟度で絞り込み・習得済みの数で並べ替えできる', async ({ page }, info) => {
  const errors = watchErrors(page);
  await practiceWithNotes(page, 'Two keys');
  await key(page, 0).click();
  await key(page, 0).click();
  await key(page, 5).click();
  await key(page, 5).click();
  await back(page);
  await practiceWithNotes(page, 'Learning');
  await key(page, 7).click();
  await back(page);
  await newPhrase(page);
  await back(page);
  await expect(rows(page)).toHaveCount(3);

  const two = rows(page).filter({ hasText: 'Two keys' });
  await expect(two.getByTestId('phrase-mastery')).toHaveText('習得済み 2/12');
  await expect(rows(page).filter({ hasText: 'Learning' }).getByTestId('phrase-mastery')).toHaveText('習得済み 0/12');
  await expect(rows(page).filter({ hasText: '無題のフレーズ' }).getByTestId('phrase-mastery')).toHaveCount(0);

  await page.getByTestId('filter-toggle').click();
  const filter = (v: string) => page.locator(`[data-testid="mastery-filter"][data-value="${v}"]`);
  await filter('none').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText('無題のフレーズ');
  await filter('learning').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText('Learning');
  await expect(page.getByTestId('filter-toggle')).toContainText('絞り込み（1）');
  await shot(page, 'library-filter', info.project.name);
  await filter('learning').click(); // もう一度押すと外す
  await expect(rows(page)).toHaveCount(3);

  await page.getByTestId('sort').selectOption({ label: '習得済みの数' });
  await expect(rows(page).first()).toContainText('Two keys');
  await shot(page, 'library', info.project.name);
  expect(errors).toEqual([]);
});

test('別名保存：習熟度があれば「引き継ぐ／初期化する」を選べる（初期は引き継ぐ）', async ({ page }) => {
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  // 習熟度がないときは選ぶ欄を出さない
  await page.getByTestId('transpose-key').selectOption({ label: 'F' });
  await page.getByTestId('transpose-copy').click();
  await expect(page.getByTestId('confirm-copy')).toBeVisible();
  await expect(page.getByTestId('copy-mastery')).toHaveCount(0);
  await page.getByTestId('confirm-copy').getByRole('button', { name: 'やめる' }).click();

  await key(page, 0).click();
  await key(page, 0).click();
  await page.getByTestId('transpose-copy').click();
  await expect(page.getByTestId('copy-mastery-keep')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('confirm-yes').click();
  await page.getByTestId('open-copy').click();
  await expect(page.getByTestId('practice-title')).toHaveText('無題のフレーズ（F）');
  await expect(key(page, 0)).toHaveAttribute('data-level', 'mastered');

  // 写しから、初期化してもう1つ写す
  await page.getByTestId('transpose-key').selectOption({ label: 'G' });
  await page.getByTestId('transpose-copy').click();
  await page.getByTestId('copy-mastery-reset').click();
  await expect(page.getByTestId('copy-mastery-reset')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('confirm-yes').click();
  await page.getByTestId('open-copy').click();
  await expect(page.getByTestId('practice-title')).toHaveText('無題のフレーズ（G）');
  await expect(page.getByTestId('mastery-summary')).toHaveText('習得済み 0/12');
  expect(errors).toEqual([]);
});

test('音を直したとき：習熟度があれば一度だけ「そのまま残す／未習得に戻す」を聞く', async ({ page }, info) => {
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  await key(page, 0).click();
  await key(page, 0).click();
  await page.getByTestId('tab-edit').click();
  await expect(page.locator('[data-testid="edit-tab"] [data-testid="score-svg"]')).toBeVisible();
  await expect(page.getByTestId('mastery-prompt')).toHaveCount(0);

  await page.keyboard.press('g');
  await expect(page.getByTestId('mastery-prompt')).toContainText('習得済み 1/12');
  await shot(page, 'prompt', info.project.name);
  await page.getByTestId('mastery-keep').click();
  await expect(page.getByTestId('mastery-prompt')).toHaveCount(0);
  // 2回目は聞かない
  await page.keyboard.press('a');
  await expect(page.getByTestId('mastery-prompt')).toHaveCount(0);
  await page.getByTestId('tab-practice').click();
  await expect(key(page, 0)).toHaveAttribute('data-level', 'mastered');

  // 開き直すとまた聞く。「未習得に戻す」で習熟度が消える
  await back(page);
  await rows(page).first().getByTestId('phrase-open').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await page.keyboard.press('b');
  await page.getByTestId('mastery-reset').click();
  await expect(page.getByTestId('mastery-prompt')).toHaveCount(0);
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('mastery-summary')).toHaveText('習得済み 0/12');
  expect(errors).toEqual([]);
});

test('ゴミ箱から戻すと習熟度も戻る（AT-23）', async ({ page }) => {
  const errors = watchErrors(page);
  await practiceWithNotes(page, 'Keep me');
  await key(page, 3).click();
  await key(page, 3).click();
  await back(page);
  const row = rows(page).filter({ hasText: 'Keep me' });
  await row.getByTestId('phrase-delete').click();
  await row.getByTestId('phrase-delete-confirm').click();
  await page.getByTestId('library-trash').click();
  await page.getByTestId('trash-row').first().getByTestId('trash-restore').click();
  await back(page);
  await expect(rows(page).filter({ hasText: 'Keep me' }).getByTestId('phrase-mastery')).toHaveText('習得済み 1/12');
  expect(errors).toEqual([]);
});

test('12キー練習の最中は、いま鳴っているキーのボタンを目立たせ、1タップで付けられる', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音源の再生が動かない。iPadのE7で確かめる');
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  // 速く回るように（R2のテストと同じ）：BPM 320、カウントインなし、1小節だけを各キー1回、4度圏、最初から繰り返す
  await page.getByTestId('practice-bpm').fill('320');
  await page.getByTestId('practice-bpm').press('Enter');
  await page.getByTestId('practice-countin-0').click();
  await page.getByTestId('practice-loop-range').click();
  await page.getByTestId('practice-loop-to').selectOption({ value: '0' });
  const tw = page.getByTestId('practice-twelve');
  await tw.getByTestId('twelve-on').click();
  await tw.getByTestId('twelve-repeat-down').click();
  await tw.getByTestId('twelve-end-loop').click();
  await expect(page.locator('[data-testid="mastery-key"][data-now]')).toHaveCount(0);

  await page.getByTestId('play').click();
  await expect(tw.getByTestId('twelve-now')).toHaveText('2/12 F', { timeout: 10000 });
  // 目立たせるのは、いま鳴っているキーの1つだけ（12キーの表示と同じキー）
  const now = page.locator('[data-testid="mastery-key"][data-now]');
  await expect(now).toHaveCount(1);
  // 2つの表示を同じ瞬間に読んで比べる（キーは約0.75秒ごとに進むので）
  const same = () =>
    page.evaluate(() => {
      const shown = document.querySelector('[data-testid="twelve-now"]')?.textContent ?? '';
      const lit = [...document.querySelectorAll('[data-testid="mastery-key"][data-now]')].map((b) => b.textContent);
      return lit.length === 1 && shown.replace(/^\d+\/12 /, '').replace(/（.*$/, '') === lit[0];
    });
  await expect.poll(same).toBe(true);
  await shot(page, 'twelve-now', info.project.name);
  // 鳴らしたまま1タップで付けられる（再生は止まらない）
  await now.click();
  await expect(page.locator('[data-testid="mastery-key"][data-level="learning"]')).toHaveCount(1);
  await expect(page.getByTestId('play')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-testid="mastery-key"][data-now]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
