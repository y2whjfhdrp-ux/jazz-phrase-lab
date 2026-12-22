// Phase 5 C2：まとめて見る（設計§5.2）。一覧の「まとめて見る」で、コード進行の形（ローマ数字）・演奏者・出典曲ごとにまとめる。
// 5,000件は ?demo=5000（同期しない試験用のDB）で確かめる。ローマ数字の付け方は単体テスト（test/unit/core/roman.test.ts）。
import { expect, test, type Page } from '@playwright/test';

const watchErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/c2-${name}-${test.info().project.name}.png` });
const counts = async (page: Page) => (await page.getByTestId('group-count').allTextContents()).map((t) => Number(t.replace('件', '')));

test('5,000件：3つのまとめ方で全部が1回ずつ入る。グループから開いて戻ると、前のグループに戻る', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.goto('./?demo=5000');
  await expect(page.getByTestId('phrase-list')).toHaveAttribute('data-count', '5000', { timeout: 60_000 });

  // まとめて見る：はじめはコード進行
  const t0 = Date.now();
  await page.getByTestId('view-groups').click();
  await expect(page.getByTestId('group-row').first()).toBeVisible();
  console.log(`[${info.project.name}] 5,000件のまとめて見る（コード進行）の表示 ${Date.now() - t0}ms`);
  await expect(page.getByTestId('view-groups')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('group-by-progression')).toHaveAttribute('aria-pressed', 'true');
  // 「すべて」のときだけの検索欄・「選ぶ」は出さない
  await expect(page.getByTestId('library-pick')).toHaveCount(0);
  const prog = await counts(page);
  expect(prog.reduce((a, b) => a + b, 0)).toBe(5000);
  // 多い順
  expect([...prog].sort((a, b) => b - a)).toEqual(prog);
  // 試験データは基準キーがないので、調号から数えた印が出る。列はローマ数字
  await expect(page.getByTestId('group-signature').first()).toBeVisible();
  await expect(page.getByTestId('group-title').first()).toHaveText(/^[♭♯]?[IV]+/);
  await shot(page, 'progression');

  // 演奏者：試験データは6人
  await page.getByTestId('group-by-performer').click();
  await expect(page.getByTestId('group-row')).toHaveCount(6);
  expect((await counts(page)).reduce((a, b) => a + b, 0)).toBe(5000);
  await expect(page.getByTestId('group-signature')).toHaveCount(0);
  // 出典曲：試験データは空なので「出典なし」1つ
  await page.getByTestId('group-by-song').click();
  await expect(page.getByTestId('group-title')).toHaveText(['出典なし']);
  await expect(page.getByTestId('group-count')).toHaveText(['5000件']);

  // 演奏者のグループを開いて、1件開いて戻る
  await page.getByTestId('group-by-performer').click();
  const name = (await page.getByTestId('group-title').first().textContent())!;
  await page.getByTestId('group-row').first().click();
  await expect(page.getByTestId('group-name')).toHaveText(name);
  await expect(page.getByTestId('group-member').first()).toBeVisible();
  await shot(page, 'performer-open');
  await page.getByTestId('group-open').first().click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await page.getByTestId('back').click();
  await expect(page.getByTestId('group-name')).toHaveText(name);
  await expect(page.getByTestId('group-by-performer')).toHaveCount(0);

  // グループの一覧へ戻る→まとめ方は演奏者のまま
  await page.getByTestId('group-back').click();
  await expect(page.getByTestId('group-by-performer')).toHaveAttribute('aria-pressed', 'true');
  // 「すべて」に戻すと一覧
  await page.getByTestId('view-all').click();
  await expect(page.getByTestId('phrase-list')).toBeVisible();
  expect(errors).toEqual([]);
});

test('コードのないフレーズは「コードなし」、演奏者が空なら「演奏者なし」', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-title').fill('コードのない');
  await page.getByTestId('new-create').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await page.getByTestId('back').click();
  await page.getByTestId('view-groups').click();
  await page.getByTestId('group-by-progression').click();
  await expect(page.getByTestId('group-title')).toHaveText(['コードなし']);
  await expect(page.getByTestId('group-title')).toHaveClass(/rest/);
  await page.getByTestId('group-by-performer').click();
  await expect(page.getByTestId('group-title')).toHaveText(['演奏者なし']);
  await page.getByTestId('group-row').click();
  await expect(page.getByTestId('group-member').locator('.member-title')).toHaveText(['コードのない']);
  await shot(page, 'empty');
  expect(errors).toEqual([]);
});
