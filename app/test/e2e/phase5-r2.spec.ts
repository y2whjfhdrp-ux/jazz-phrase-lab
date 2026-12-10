// Phase 5 R2：12キー練習の画面（設計§2.1、FR-PL-06〜08、AT-08・38）。
// 設定（オン・オフ、順番、開始キー、任意の順、反復、カウントインの頻度、終わったら）と端末への記憶、
// 鳴っている間の「1/12 C」の表示と楽譜の切り替え、再生中の変更の扱い。PC幅・iPad横・iPad縦で回す。
// 音を鳴らす所はChromiumだけ（WebKitはLinuxで音源の再生が動かない。耳で聴く確認はiPadのE7）。
import { expect, test, type Page } from '@playwright/test';
import { newPhrase } from './helpers';

const notes = (page: Page) => page.locator('[data-testid="practice-score"] [data-note-id]:not([data-rest])');
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/r2-${name}-${project}.png`, fullPage: true });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** C4 D4 E4 F4 を入れて、練習タブへ */
async function practiceWithNotes(page: Page) {
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-twelve')).toBeVisible();
  await expect(notes(page)).toHaveCount(4);
}

/** 楽譜の最初の音の符頭の縦の位置（楽譜の上の端から。キーが変わると動く） */
async function firstHeadY(page: Page) {
  return notes(page)
    .first()
    .locator('.vf-notehead')
    .first()
    .evaluate((el) => el.getBoundingClientRect().y - el.closest('svg')!.getBoundingClientRect().y);
}

test('12キーの設定：初期はオフ。オンで細かい設定が出て、変えると端末に覚える', async ({ page }, info) => {
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  const tw = page.getByTestId('practice-twelve');
  await expect(tw.getByTestId('twelve-off')).toHaveAttribute('aria-checked', 'true');
  await expect(tw.getByTestId('twelve-order-fourths')).toHaveCount(0);
  await expect(page.getByTestId('play')).toHaveText(/^再生$/);

  await tw.getByTestId('twelve-on').click();
  await expect(page.getByTestId('play')).toHaveText('12キーで再生');
  await expect(tw.getByTestId('twelve-now')).toHaveText('再生すると、今のキーをここに出します');
  // 既定：4度圏・開始は基準キー・各キー2回・カウントインは最初だけ・終わったら止める
  await expect(tw.getByTestId('twelve-order-fourths')).toHaveAttribute('aria-checked', 'true');
  await expect(tw.getByTestId('twelve-start').locator('option:checked')).toHaveText('基準キー（C）');
  await expect(tw.getByTestId('twelve-repeat')).toHaveText('2回');
  await expect(tw.getByTestId('twelve-countin-first')).toHaveAttribute('aria-checked', 'true');
  await expect(tw.getByTestId('twelve-end-stop')).toHaveAttribute('aria-checked', 'true');
  // 開始キーの選択肢：基準キーと12キー（調号の少ない方）
  await expect(tw.getByTestId('twelve-start').locator('option')).toHaveText(['基準キー（C）', 'C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']);

  // 反復は1〜8
  for (let i = 0; i < 6; i++) await tw.getByTestId('twelve-repeat-up').click(); // 2→8回
  await expect(tw.getByTestId('twelve-repeat')).toHaveText('8回');
  await expect(tw.getByTestId('twelve-repeat-up')).toBeDisabled();
  for (let i = 0; i < 8; i++) if (await tw.getByTestId('twelve-repeat-down').isEnabled()) await tw.getByTestId('twelve-repeat-down').click();
  await expect(tw.getByTestId('twelve-repeat')).toHaveText('1回');
  await expect(tw.getByTestId('twelve-repeat-down')).toBeDisabled();

  // ランダムでは開始キーを使わない
  await tw.getByTestId('twelve-order-random').click();
  await expect(tw.getByTestId('twelve-start')).toHaveCount(0);

  // 任意の順：上下のボタンで並べ替える（初期は半音上がる順）
  await tw.getByTestId('twelve-order-custom').click();
  await expect(tw.getByTestId('twelve-custom').locator('li')).toHaveCount(12);
  await expect(tw.getByTestId('twelve-custom-0-up')).toBeDisabled();
  await expect(tw.getByTestId('twelve-custom-11-down')).toBeDisabled();
  await tw.getByTestId('twelve-custom-0-down').click(); // C を2番目へ
  await expect(tw.getByTestId('twelve-custom-0')).toContainText('D♭');
  await expect(tw.getByTestId('twelve-custom-1')).toContainText('C');
  await tw.getByTestId('twelve-start').selectOption({ label: 'E♭' });
  await tw.getByTestId('twelve-countin-key').click();
  await tw.getByTestId('twelve-end-loop').click();
  await shot(page, 'settings', info.project.name);

  // カウントインが「なし」なら、その旨を出す
  await page.getByTestId('practice-countin-0').click();
  await expect(tw.getByTestId('twelve-countin-none')).toBeVisible();

  // 再読み込みしても、このフレーズの設定のまま
  await page.reload();
  const tw2 = page.getByTestId('practice-twelve');
  await expect(tw2.getByTestId('twelve-on')).toHaveAttribute('aria-checked', 'true');
  await expect(tw2.getByTestId('twelve-order-custom')).toHaveAttribute('aria-checked', 'true');
  await expect(tw2.getByTestId('twelve-custom-0')).toContainText('D♭');
  await expect(tw2.getByTestId('twelve-start').locator('option:checked')).toHaveText('E♭');
  await expect(tw2.getByTestId('twelve-repeat')).toHaveText('1回');
  await expect(tw2.getByTestId('twelve-countin-key')).toHaveAttribute('aria-checked', 'true');
  await expect(tw2.getByTestId('twelve-end-loop')).toHaveAttribute('aria-checked', 'true');

  // オフに戻すと細かい設定は隠れ、ふだんの再生に戻る
  await tw2.getByTestId('twelve-off').click();
  await expect(tw2.getByTestId('twelve-order-fourths')).toHaveCount(0);
  await expect(page.getByTestId('play')).toHaveText(/^再生$/);
  expect(errors).toEqual([]);
});

test('12キーで鳴らす：今の位置を出し、キーが変わると楽譜も移調して見せる。止めると元の楽譜', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音源の再生が動かない。iPadのE7で確かめる');
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  // 速く回るように：BPM 320、カウントインなし、1小節だけを各キー1回、半音上がる順
  await page.getByTestId('practice-bpm').fill('320');
  await page.getByTestId('practice-bpm').press('Enter');
  await page.getByTestId('practice-countin-0').click();
  await page.getByTestId('practice-loop-range').click();
  await page.getByTestId('practice-loop-from').selectOption({ value: '0' });
  await page.getByTestId('practice-loop-to').selectOption({ value: '0' });
  const tw = page.getByTestId('practice-twelve');
  await tw.getByTestId('twelve-on').click();
  await tw.getByTestId('twelve-order-up').click();
  await tw.getByTestId('twelve-repeat-down').click(); // 2→1回
  await tw.getByTestId('twelve-end-loop').click();

  const y0 = await firstHeadY(page);
  await page.getByTestId('play').click();
  await expect(tw.getByTestId('twelve-now')).toHaveText('1/12 C', { timeout: 10000 });
  await expect(tw.getByTestId('twelve-now')).toHaveText('2/12 D♭', { timeout: 5000 });
  // D♭の楽譜（C4→D♭4。符頭は1つ上の位置）
  await expect.poll(() => firstHeadY(page)).toBeLessThan(y0);
  await expect(tw.getByTestId('twelve-now')).toHaveText('3/12 D', { timeout: 5000 });
  await shot(page, 'playing', info.project.name);

  // 鳴らしたまま反復を変えても止まらない（次のキーから）
  await tw.getByTestId('twelve-repeat-up').click();
  await expect(tw.getByTestId('twelve-now')).toHaveText(/（2回目）/, { timeout: 8000 });
  await expect(page.getByTestId('play')).toHaveAttribute('aria-pressed', 'true');

  // 順番を変えたら止まり、元の楽譜に戻る
  await tw.getByTestId('twelve-order-fourths').click();
  await expect(page.getByTestId('play')).toHaveAttribute('aria-pressed', 'false');
  await expect(tw.getByTestId('twelve-now')).toHaveText('再生すると、今のキーをここに出します');
  await expect.poll(() => firstHeadY(page)).toBe(y0);
  expect(errors).toEqual([]);
});

test('12キーで最後まで鳴らすと止まり、12番目のキーまで進む', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音源の再生が動かない');
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  await page.getByTestId('practice-bpm').fill('320');
  await page.getByTestId('practice-bpm').press('Enter');
  await page.getByTestId('practice-countin-0').click();
  await page.getByTestId('practice-loop-range').click();
  await page.getByTestId('practice-loop-to').selectOption({ value: '0' });
  const tw = page.getByTestId('practice-twelve');
  await tw.getByTestId('twelve-on').click();
  await tw.getByTestId('twelve-repeat-down').click();
  // 4度圏・開始は基準キー（C）：C F B♭ E♭ A♭ D♭ G♭ B E A D G
  await page.getByTestId('play').click();
  await expect(tw.getByTestId('twelve-now')).toHaveText('2/12 F', { timeout: 10000 });
  await expect(tw.getByTestId('twelve-now')).toHaveText('12/12 G', { timeout: 15000 });
  await expect(page.getByTestId('play')).toHaveAttribute('aria-pressed', 'false', { timeout: 5000 });
  await expect(tw.getByTestId('twelve-now')).toHaveText('再生すると、今のキーをここに出します');
  expect(errors).toEqual([]);
});
