// Phase 5 C1：コレクション（設計§5.1、FR-LIB-03）。
// 一覧の「すべて｜コレクション」、選んで入れる・情報パネルで入れる、並べ替え（再読み込みでも残る）、名前の変更とまとめる、外す、
// 「順に開く」（タブのまま前へ・次へ）、コレクションごとPDF、戻ると前の見せ方。2台の同期は「偽のクラウド」（手元のPostgreSQL）で確かめる。
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { fakeCloud, signIn, U, type FakeCloud } from './fake-cloud';

const watchErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/c1-${name}-${test.info().project.name}.png` });

async function create(page: Page, title: string) {
  await page.goto('./');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-title').fill(title);
  await page.getByTestId('new-create').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
}

const row = (page: Page, t: string) => page.getByTestId('phrase-row').filter({ hasText: t });
const members = (page: Page) => page.getByTestId('collection-member').locator('.member-title');

/** 一覧で選んで、コレクションに入れる */
async function pickInto(page: Page, titles: string[], name: string) {
  await page.getByTestId('view-all').click();
  await page.getByTestId('library-pick').click();
  for (const t of titles) await row(page, t).getByTestId('phrase-open').click();
  await page.getByTestId('pick-collection').click();
  await page.getByTestId('add-collection-name').fill(name);
  await page.getByTestId('add-collection-ok').click();
}

test('選んで入れる・情報パネルで入れる・並べ替え（再読み込みでも残る）・外す。戻ると前の見せ方', async ({ page }) => {
  const errors = watchErrors(page);
  for (const t of ['いち', 'に', 'さん']) await create(page, t);
  await page.goto('./');
  await expect(page.getByTestId('phrase-row')).toHaveCount(3);

  // まだ何もない
  await page.getByTestId('view-collections').click();
  await expect(page.getByTestId('view-collections')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('collections-empty')).toBeVisible();
  // 「すべて」のときだけの検索欄・「選ぶ」は出さない
  await expect(page.getByTestId('library-pick')).toHaveCount(0);

  // 一覧で選んで入れる（押した順に最後へ）
  await pickInto(page, ['さん', 'いち'], 'バップ');
  await expect(page.getByTestId('library-message')).toHaveText('2件を「バップ」に入れました');
  await expect(page.getByTestId('pick-bar')).toHaveCount(0);

  // 情報パネルで入れる（全角半角・大文字小文字の違う書き方でも同じコレクション。既にある書き方にそろう）
  await row(page, 'に').getByTestId('phrase-open').click();
  await page.getByTestId('info-open').click();
  await page.getByTestId('info-collections-input').fill('ﾊﾞｯﾌﾟ');
  await page.getByTestId('info-collections-input').press('Enter');
  await expect(page.getByTestId('info-collections').getByTestId('chip')).toHaveText(['バップ']);
  await expect(page.getByTestId('save-status')).toHaveText(/保存済み/);
  await page.getByTestId('back').click();

  await page.getByTestId('view-collections').click();
  await expect(page.getByTestId('collection-row')).toHaveCount(1);
  await expect(page.getByTestId('collection-row')).toContainText('バップ');
  await expect(page.getByTestId('collection-count')).toHaveText('3件');
  await page.getByTestId('collection-row').click();
  await expect(page.getByTestId('collection-name')).toHaveText('バップ');
  await expect(members(page)).toHaveText(['さん', 'いち', 'に']);
  await expect(page.getByTestId('member-up').first()).toBeDisabled();
  await expect(page.getByTestId('member-down').last()).toBeDisabled();
  await shot(page, 'collection');

  // 並べ替え：「に」を1つ上、「さん」を1つ下
  await page.getByTestId('collection-member').nth(2).getByTestId('member-up').click();
  await expect(members(page)).toHaveText(['さん', 'に', 'いち']);
  await page.getByTestId('collection-member').nth(0).getByTestId('member-down').click();
  await expect(members(page)).toHaveText(['に', 'さん', 'いち']);

  // 再読み込みしても、コレクションを開いたまま・同じ並び
  await page.reload();
  await expect(page.getByTestId('collection-name')).toHaveText('バップ');
  await expect(members(page)).toHaveText(['に', 'さん', 'いち']);

  // 外す
  await page.getByTestId('collection-member').nth(1).getByTestId('member-remove').click();
  await expect(members(page)).toHaveText(['に', 'いち']);
  await expect(page.getByTestId('collection-message')).toContainText('「さん」を「バップ」から外しました');

  // 「すべて」に戻ると検索欄と一覧
  await page.getByTestId('view-all').click();
  await expect(page.getByTestId('phrase-row')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('順に開く：タブのまま前へ・次へ。終えると消える。「すべて」から開くと出ない', async ({ page }) => {
  const errors = watchErrors(page);
  for (const t of ['A', 'B', 'C']) await create(page, t);
  await page.goto('./');
  await pickInto(page, ['A', 'B', 'C'], 'セット');
  await page.getByTestId('view-collections').click();
  await page.getByTestId('collection-row').click();
  await page.getByTestId('collection-walk').click();

  const walk = page.getByTestId('collection-walk');
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await expect(page.getByTestId('walk-place')).toHaveText('セット 1/3');
  await expect(page.getByTestId('walk-prev')).toHaveCount(0);
  await shot(page, 'walk-edit');
  await page.getByTestId('walk-next').click();
  await expect(page.getByTestId('walk-place')).toHaveText('セット 2/3');
  await expect(page.getByTestId('title')).toHaveText('B');

  // 練習タブにしても出ていて、次へは練習タブのまま
  await page.getByTestId('tab-practice').click();
  await expect(walk).toBeVisible();
  await page.getByTestId('walk-next').click();
  await expect(page).toHaveURL(/\/practice$/);
  await expect(page.getByTestId('walk-place')).toHaveText('セット 3/3');
  await expect(page.getByTestId('walk-next')).toHaveCount(0);
  await shot(page, 'walk-practice');
  await page.getByTestId('walk-prev').click();
  await expect(page.getByTestId('walk-place')).toHaveText('セット 2/3');

  // 終える
  await page.getByTestId('walk-end').click();
  await expect(walk).toHaveCount(0);
  await page.getByTestId('tab-edit').click();
  await expect(walk).toHaveCount(0);

  // 一覧へ戻ると、前に見ていたコレクション。中の行を押して開くと、その位置から順に
  await page.getByTestId('back').click();
  await expect(page.getByTestId('collection-name')).toHaveText('セット');
  await page.getByTestId('member-open').nth(1).click();
  await expect(page.getByTestId('walk-place')).toHaveText('セット 2/3');

  // 「すべて」から開くと出ない
  await page.getByTestId('back').click();
  await page.getByTestId('view-all').click();
  await row(page, 'B').getByTestId('phrase-open').click();
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await expect(walk).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('名前を変える・既にある名前ならまとめる。コレクションごとPDF（並び順のまま）、戻るとコレクション', async ({ page }) => {
  const errors = watchErrors(page);
  for (const t of ['いち', 'に', 'さん']) await create(page, t);
  await page.goto('./');
  await pickInto(page, ['いち', 'に'], 'Bop');
  await pickInto(page, ['さん', 'いち'], 'Ballad');

  await page.getByTestId('view-collections').click();
  await expect(page.getByTestId('collection-row')).toHaveCount(2);
  await page.getByTestId('collection-row').filter({ hasText: 'Ballad' }).click();

  // 名前だけ変える
  await page.getByTestId('collection-rename').click();
  await page.getByTestId('collection-rename-input').fill('バラード');
  await page.getByTestId('collection-rename-ok').click();
  await expect(page.getByTestId('collection-name')).toHaveText('バラード');
  await expect(members(page)).toHaveText(['さん', 'いち']);

  // 既にある名前（書き方違い）→ 確かめてからまとめる。「いち」は両方に入っていたので Bop の順番のまま
  await page.getByTestId('collection-rename').click();
  await page.getByTestId('collection-rename-input').fill('bop');
  await page.getByTestId('collection-rename-ok').click();
  await expect(page.getByTestId('collection-merge-note')).toContainText('「Bop」はもうあります');
  await page.getByTestId('collection-merge-yes').click();
  await expect(page.getByTestId('collection-name')).toHaveText('Bop');
  await expect(members(page)).toHaveText(['いち', 'に', 'さん']);
  await expect(page.getByTestId('collection-message')).toHaveText('「バラード」を「Bop」にまとめました');
  await page.getByTestId('collection-back').click();
  await expect(page.getByTestId('collection-row')).toHaveCount(1);
  await expect(page.getByTestId('collection-count')).toHaveText('3件');

  // PDF：並び順のまま
  await page.getByTestId('collection-row').click();
  await page.getByTestId('collection-pdf').click();
  await expect(page.getByTestId('print-page')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByTestId('print-title')).toHaveText(['いち', 'に', 'さん']);
  await page.getByTestId('back').click();
  await expect(page.getByTestId('collection-name')).toHaveText('Bop');
  expect(errors).toEqual([]);
});

test.describe('コレクションが2台で同期される（偽のクラウド）', () => {
  let cloud: FakeCloud;
  const contexts: BrowserContext[] = [];
  test.beforeAll(async ({}, info) => {
    cloud = await fakeCloud(`c1_${info.project.name}_${info.workerIndex}`);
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

  test('1台目で入れて並べ替えたコレクションが、2台目に同じ並びで出る', async ({ browser }) => {
    const a = await device(browser);
    for (const t of ['x1', 'x2']) await create(a, t);
    await a.goto('./');
    await pickInto(a, ['x1', 'x2'], '同期テスト');
    await a.getByTestId('view-collections').click();
    await a.getByTestId('collection-row').click();
    await a.getByTestId('collection-member').nth(1).getByTestId('member-up').click();
    await expect(members(a)).toHaveText(['x2', 'x1']);
    await expect
      .poll(async () => (await cloud.query(`select title, doc from public.phrases order by title`)).rows.map((r) => [r.title, r.doc.meta.collections?.[0]?.order]), { timeout: 15_000 })
      .toEqual([
        ['x1', 1],
        ['x2', 0],
      ]);

    const b = await device(browser);
    await b.goto('./');
    await expect(b.getByTestId('phrase-row')).toHaveCount(2, { timeout: 15_000 });
    await b.getByTestId('view-collections').click();
    await b.getByTestId('collection-row').click();
    await expect(members(b)).toHaveText(['x2', 'x1']);
  });
});
