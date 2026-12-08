// Phase 3 T2：練習タブの移調（設計§4.2〜4.5）。基準キー・一時移調（キー・半音・オクターブ）・一時の綴り直し・上書き→元に戻す・別名保存。
// 楽譜の音の高さは、音をタップしたときの「綴り直し」の欄の音名で確かめる（描いた楽譜の中身を読まずに済む）。
// PC幅・iPad横・iPad縦の3つで回す（WebKitはGitHubで）。別名保存の同期は「偽のクラウド」（手元のPostgreSQL）で確かめる。
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { fakeCloud, signIn, U, type FakeCloud } from './fake-cloud';
import { newPhrase } from './helpers';

const notes = (page: Page) => page.locator('[data-testid="practice-score"] [data-note-id]:not([data-rest])');
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/t2-${name}-${project}.png` });
const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace(/^#\/phrase\//, '').replace(/\/practice$/, ''));

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** n番目の音をタップして、綴り直しの欄に出る音名を読む */
async function pitchOf(page: Page, n: number) {
  // 操作の欄が伸びて楽譜が画面の外に出ていることがあるので、見える所へ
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

/** C4 D4 E4 F4 を入れて、練習タブへ */
async function practiceWithNotes(page: Page) {
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-transpose')).toBeVisible();
  await expect(notes(page)).toHaveCount(4);
}

test('一時移調：キーを選ぶと楽譜だけが移り、正本は変わらない。綴り直しはその場だけ。再読み込みでもキーを覚えている', async ({ page }, info) => {
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  await expect(page.getByTestId('ref-key').locator('option:checked')).toHaveText('C（調号から）');
  expect(await pitchOf(page, 0)).toBe('C4');

  // C → B♭：近いほう（長2度下）
  await page.getByTestId('transpose-key').selectOption({ label: 'B♭' });
  await expect(page.getByTestId('semitones')).toHaveText('−2');
  expect(await pitchOf(page, 0)).toBe('B♭3');
  expect(await pitchOf(page, 3)).toBe('E♭4');
  await shot(page, 'transposed', info.project.name);

  // 綴り直し（AT-33）：E♭4 → D♯4。高さは同じ
  await page.getByTestId('respell-choice').filter({ hasText: 'D♯4' }).click();
  expect(await pitchOf(page, 3)).toBe('D♯4');

  // 半音 ▲ で −1（キーは A）。綴り直しは消える
  await page.getByTestId('semi-up').click();
  await expect(page.getByTestId('semitones')).toHaveText('−1');
  await expect(page.getByTestId('transpose-key').locator('option:checked')).toHaveText('B');
  // オクターブ ▲
  await page.getByTestId('octave-up').click();
  await expect(page.getByTestId('octave')).toHaveText('＋1');
  expect(await pitchOf(page, 0)).toBe('B4');

  // 編集タブは正本（C4のまま、未保存の変更なし）
  await page.getByTestId('tab-edit').click();
  await expect(page.getByTestId('save-status')).not.toHaveText('○ 未保存');
  await page.getByTestId('tab-practice').click();
  // 練習タブに戻ると、一時移調は覚えている
  await expect(page.getByTestId('octave')).toHaveText('＋1');
  await page.reload();
  await expect(page.getByTestId('practice-transpose')).toBeVisible();
  await expect(page.getByTestId('octave')).toHaveText('＋1');
  await expect(page.getByTestId('semitones')).toHaveText('−1');
  expect(await pitchOf(page, 0)).toBe('B4');

  // 元のキー
  await page.getByTestId('transpose-reset').click();
  await expect(page.getByTestId('semitones')).toHaveText('0');
  await expect(page.getByTestId('octave')).toHaveText('0');
  expect(await pitchOf(page, 0)).toBe('C4');
  expect(errors).toEqual([]);
});

test('AT-32：基準キーを調号と違うキー（Am）にすると、移調先は短調から選び、基準キーから動く', async ({ page }) => {
  await practiceWithNotes(page);
  await page.getByTestId('ref-key').selectOption({ label: 'Am' });
  await expect(page.getByTestId('transpose-key').locator('option:checked')).toHaveText('Am（元）');
  await page.getByTestId('transpose-key').selectOption({ label: 'Em' });
  // A → E は完全4度下（近いほう）
  await expect(page.getByTestId('semitones')).toHaveText('−5');
  expect(await pitchOf(page, 0)).toBe('G3');
  // 基準キーの変更は編集として保存される（未保存→保存済み）
  await page.getByTestId('tab-edit').click();
  await page.getByTestId('save').click();
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('ref-key').locator('option:checked')).toHaveText('Am');
});

test('上書き：確認してから正本を移調し、「元に戻す」（Undo）で戻せる', async ({ page }, info) => {
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  await page.getByTestId('transpose-key').selectOption({ label: 'D' });
  await page.getByTestId('transpose-overwrite').click();
  await expect(page.getByTestId('confirm-overwrite')).toContainText('C から D');
  await shot(page, 'confirm-overwrite', info.project.name);
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('transpose-note')).toContainText('楽譜を D に書き換えました');
  // 正本が D になったので、一時移調は元のまま
  await expect(page.getByTestId('semitones')).toHaveText('0');
  await expect(page.getByTestId('ref-key').locator('option:checked')).toHaveText('D（調号から）');
  expect(await pitchOf(page, 0)).toBe('D4');

  // 編集タブでも D4（正本が変わった・未保存）
  await page.getByTestId('tab-edit').click();
  await expect(page.getByTestId('save-status')).toHaveText('○ 未保存');
  await page.getByTestId('tab-practice').click();

  // 編集タブの↶で戻す
  await expect(page.getByTestId('transpose-overwrite')).toBeDisabled();
  await page.getByTestId('tab-edit').click();
  await page.getByTestId('undo').click();
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('ref-key').locator('option:checked')).toHaveText('C（調号から）');
  expect(await pitchOf(page, 0)).toBe('C4');
  expect(errors).toEqual([]);
});

test('上書きのすぐ後は、練習タブの「元に戻す」でも戻せる', async ({ page }) => {
  await practiceWithNotes(page);
  await page.getByTestId('transpose-key').selectOption({ label: 'G' });
  await page.getByTestId('transpose-overwrite').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('ref-key').locator('option:checked')).toHaveText('G（調号から）');
  await page.getByTestId('transpose-undo').click();
  await expect(page.getByTestId('transpose-note')).toContainText('元に戻しました');
  await expect(page.getByTestId('ref-key').locator('option:checked')).toHaveText('C（調号から）');
  expect(await pitchOf(page, 0)).toBe('C4');
});

test('別名保存：名前の候補「元の名前（F）」で新しいフレーズを作り、元は変えない。「開く」で新しいフレーズの練習タブへ', async ({ page }, info) => {
  await practiceWithNotes(page);
  const srcId = idOf(page);
  await page.getByTestId('transpose-key').selectOption({ label: 'F' });
  await page.getByTestId('transpose-copy').click();
  await expect(page.getByTestId('copy-title')).toHaveValue('無題のフレーズ（F）');
  await shot(page, 'confirm-copy', info.project.name);
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('transpose-note')).toContainText('「無題のフレーズ（F）」を作りました');
  // 元のフレーズはそのまま（一時移調も残る）
  await expect(page.getByTestId('transpose-key').locator('option:checked')).toHaveText('F');
  await page.getByTestId('open-copy').click();
  await expect(page).not.toHaveURL(new RegExp(srcId));
  await expect(page.getByTestId('practice-title')).toHaveText('無題のフレーズ（F）');
  await expect(page.getByTestId('ref-key').locator('option:checked')).toHaveText('F（調号から）');
  await expect(page.getByTestId('semitones')).toHaveText('0');
  expect(await pitchOf(page, 0)).toBe('F4');
  await page.getByTestId('back').click();
  await expect(page.getByTestId('phrase-row')).toHaveCount(2);
});

test.describe('別名保存したフレーズが同期される（偽のクラウド）', () => {
  let cloud: FakeCloud;
  const contexts: BrowserContext[] = [];
  test.beforeAll(async ({}, info) => {
    cloud = await fakeCloud(`t2_${info.project.name}_${info.workerIndex}`);
  });
  test.afterAll(async () => {
    await Promise.all(contexts.splice(0).map((c) => c.close()));
    await cloud?.close();
  });
  async function device(browser: Browser) {
    const context = await browser.newContext({ ...test.info().project.use, baseURL: 'http://localhost:4173', storageState: undefined });
    contexts.push(context);
    await cloud.attach(context);
    await signIn(context, U.O);
    return context.newPage();
  }

  test('移調したフレーズを別名保存すると、クラウドに新しい1件として届く', async ({ browser }) => {
    const page = await device(browser);
    await page.goto('./');
    await page.getByTestId('library-new').click();
    await page.getByTestId('new-title').fill('Blues');
    await page.getByTestId('new-create').click();
    await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
    await page.keyboard.press('c');
    await page.getByTestId('tab-practice').click();
    await page.getByTestId('transpose-key').selectOption({ label: 'B♭' });
    await page.getByTestId('transpose-copy').click();
    await page.getByTestId('confirm-yes').click();
    await expect(page.getByTestId('transpose-note')).toContainText('「Blues（B♭）」を作りました');
    await expect
      .poll(async () => (await cloud.query(`select doc from public.phrases where title = 'Blues（B♭）'`)).rows[0]?.doc.score.keys, { timeout: 15_000 })
      .toEqual([{ measure: 0, fifths: -2 }]);
  });
});
