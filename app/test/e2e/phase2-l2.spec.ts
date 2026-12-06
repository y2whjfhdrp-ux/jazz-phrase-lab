// L2 メタデータ・タグ・検索（Phase 2設計§5.2）：情報の編集・候補・参考音源の開始時刻・検索/絞り込み/並べ替え・5,000件で0.5秒以内（NFR-P03）。
// PC幅・iPad横・iPad縦の3つで回す。5,000件は ?demo=5000（同期しない試験用のDB jpl-demo）で確かめる。
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { newPhrase } from './helpers';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}
const shot = (page: Page, name: string, info: TestInfo) => page.screenshot({ path: `test-results/screens/l2-${name}-${info.project.name}.png` });
const tapOrClick = async (page: Page, testId: string) => page.getByTestId(testId).first().click();

test('情報：演奏者・タグ・参考音源を入れると保存され、一覧と検索に出る。YouTubeは t=秒 を付けて開く', async ({ page }, info) => {
  const errors = watchErrors(page);
  await newPhrase(page);
  await page.getByTestId('title').click();
  await page.getByTestId('title-input').fill('Joy Spring の頭');
  await page.getByTestId('title-input').press('Enter');

  await tapOrClick(page, 'info-open');
  const panel = page.getByTestId('info-panel');
  await expect(panel).toBeVisible();
  // PCは右のパネル、iPadは下のシート
  await expect(panel).toHaveClass(info.project.name === 'pc' ? /info-side/ : /info-sheet/);

  await page.getByTestId('info-performer').fill('Clifford Brown');
  await page.getByTestId('info-performer').press('Enter');
  await page.getByTestId('info-song').fill('Joy Spring');
  await page.getByTestId('info-song').press('Tab');
  const tags = page.getByTestId('info-tags-input');
  await tags.fill('ビバップ');
  await tags.press('Enter');
  await tags.fill('ii-V、練習中、');
  await expect(page.getByTestId('info-tags').getByTestId('chip')).toHaveText(['ビバップ×', 'ii-V×', '練習中×']);
  // 同じもの（大文字・小文字の違い）は重ねない
  await tags.fill('II-v');
  await tags.press('Enter');
  await expect(page.getByTestId('info-tags').getByTestId('chip')).toHaveCount(3);
  // 文字キーを打っても楽譜に音は入らない（入力欄の中）
  await expect(page.locator('[data-testid="score"] .vf-stavenote')).toHaveCount(4);

  // 参考音源：YouTube
  await page.getByTestId('ref-add').click();
  const row = page.getByTestId('ref-row').first();
  await row.getByTestId('ref-url').fill('https://www.youtube.com/watch?v=abc123');
  await row.getByTestId('ref-start').fill('1:23');
  await row.getByTestId('ref-note').fill('2コーラス目');
  await row.getByTestId('ref-note').press('Enter');
  const listen = row.getByTestId('ref-listen');
  await expect(listen).toHaveText('▶ 1:23から聴く');
  await expect(listen).toHaveAttribute('href', 'https://www.youtube.com/watch?v=abc123&t=83');
  await expect(listen).toHaveAttribute('target', '_blank');
  // 読めない開始時刻は理由を出す
  await row.getByTestId('ref-start').fill('1:2x');
  await expect(row.getByTestId('ref-start-error')).toBeVisible();
  await row.getByTestId('ref-start').fill('83');
  await row.getByTestId('ref-start').press('Enter');
  await expect(row.getByTestId('ref-start-error')).toHaveCount(0);

  // 参考音源：開始の位置を指定できないサイトは、URLをそのまま開いて「1:23から」と出す
  await page.getByTestId('ref-add').click();
  const row2 = page.getByTestId('ref-row').nth(1);
  await row2.getByTestId('ref-url').fill('https://open.spotify.com/track/xyz');
  await row2.getByTestId('ref-start').fill('1:23');
  await row2.getByTestId('ref-start').press('Enter');
  await expect(row2.getByTestId('ref-listen')).toHaveText('▶ 聴く');
  await expect(row2.getByTestId('ref-listen')).toHaveAttribute('href', 'https://open.spotify.com/track/xyz');
  await expect(row2.getByTestId('ref-hint')).toHaveText('1:23から');
  await shot(page, 'info', info);

  // 保存される（再読み込みしても残る）
  // 保存ボタンが隠れていない（PCの右パネルは上のバーの下から）
  await expect(page.getByTestId('save')).toBeVisible();
  const covered = await page.getByTestId('save').evaluate((b) => {
    const r = b.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== b;
  });
  expect(covered).toBe(false);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await page.reload();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await tapOrClick(page, 'info-open');
  await expect(page.getByTestId('info-performer')).toHaveValue('Clifford Brown');
  await expect(page.getByTestId('info-song')).toHaveValue('Joy Spring');
  await expect(page.getByTestId('ref-row').first().getByTestId('ref-start')).toHaveValue('1:23');
  await expect(page.getByTestId('ref-row').first().getByTestId('ref-note')).toHaveValue('2コーラス目');
  await expect(page.getByTestId('ref-row')).toHaveCount(2);
  await page.getByTestId('info-close').click();

  // 一覧の行に演奏者・タグ
  await page.getByTestId('back').click();
  const item = page.getByTestId('phrase-row').first();
  await expect(item.getByTestId('phrase-performer')).toHaveText('Clifford Brown');
  await expect(item.getByTestId('phrase-tags')).toHaveText('#ビバップ #ii-V #練習中');

  // もう1件（情報なし）を作って、検索・絞り込みで分かれることを確かめる
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-create').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  // 2件目の情報には、1件目で入れたタグが候補に出る
  await tapOrClick(page, 'info-open');
  await expect(page.locator('#info-tags-list option')).toHaveCount(3);
  await page.getByTestId('info-close').click();
  await page.getByTestId('back').click();
  await expect(page.getByTestId('phrase-row')).toHaveCount(2);

  await page.getByTestId('search-input').fill('ｃｌｉｆｆｏｒｄ');
  await expect(page.getByTestId('phrase-row')).toHaveCount(1);
  await expect(page.getByTestId('search-count')).toContainText('1件（全2件）');
  await page.getByTestId('search-clear').click();
  await expect(page.getByTestId('phrase-row')).toHaveCount(2);
  await page.getByTestId('filter-toggle').click();
  await page.getByTestId('facet-tags').getByTestId('facet-value').filter({ hasText: '練習中' }).click();
  await expect(page.getByTestId('phrase-row')).toHaveCount(1);
  await expect(page.getByTestId('filter-toggle')).toHaveText('絞り込み（1）');
  await shot(page, 'filter', info);
  expect(errors).toEqual([]);
});

test('5,000件：検索・絞り込み・並べ替えは0.5秒以内。Dm7 と D-7 は同じに当たる。開いて戻っても条件が残る', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.goto('./?demo=5000');
  await expect(page.getByTestId('phrase-list')).toHaveAttribute('data-count', '5000', { timeout: 60_000 });

  const input = page.getByTestId('search-input');
  const count = page.getByTestId('search-count');
  const measure = async (label: string) => {
    const ms = Number(await count.getAttribute('data-ms'));
    console.log(`[${info.project.name}] 5,000件の検索「${label}」 ${ms}ms`);
    expect(ms).toBeLessThan(500);
  };

  // 一覧の件数は、検索欄の結果（「N件（全5000件）」）の次の描画で変わるので、両方がそろうまで待ってから読む
  const list = page.getByTestId('phrase-list');
  const settled = async () => {
    let n = -1;
    await expect
      .poll(async () => {
        const text = (await count.textContent()) ?? '';
        const shown = Number(await list.getAttribute('data-count'));
        n = shown;
        return text.startsWith(`${shown}件`);
      })
      .toBe(true);
    return n;
  };

  // 試験データのコード進行は D-7・G7・C△7・B♭7 から作っている
  await input.fill('Dm7');
  const n1 = String(await settled());
  expect(Number(n1)).toBeGreaterThan(0);
  expect(Number(n1)).toBeLessThan(5000);
  await measure('Dm7');
  await input.fill('D-7');
  await expect(page.getByTestId('phrase-list')).toHaveAttribute('data-count', n1);
  await input.fill('d-7');
  await expect(page.getByTestId('phrase-list')).toHaveAttribute('data-count', n1);
  await measure('d-7');

  // 演奏者＋コード（すべて含む）
  await input.fill('Dm7 rollins');
  await expect(count).not.toContainText(`${n1}件`);
  const n2 = await settled();
  expect(n2).toBeGreaterThan(0);
  expect(n2).toBeLessThan(Number(n1));
  await measure('Dm7 rollins');
  await expect(page.getByTestId('phrase-row').first().getByTestId('phrase-performer')).toHaveText('Sonny Rollins');

  // 絞り込み（タグ）
  await page.getByTestId('filter-toggle').click();
  await page.getByTestId('facet-tags').getByTestId('facet-value').filter({ hasText: 'ラテン' }).click();
  await expect(page.getByTestId('filter-toggle')).toHaveText('絞り込み（1）');
  await expect(count).not.toContainText(`${n2}件（`);
  const n3 = await settled();
  expect(n3).toBeLessThan(n2);
  await measure('Dm7 rollins＋ラテン');

  // 並べ替え（名前）
  await page.getByTestId('search-clear').click();
  await expect(page.getByTestId('phrase-list')).toHaveAttribute('data-count', '5000');
  await page.getByTestId('sort').selectOption('title');
  await expect(page.getByTestId('phrase-row').first()).toContainText('試験フレーズ 1');
  await expect(page.getByTestId('phrase-row').nth(1)).toContainText('試験フレーズ 2');

  // 条件を入れて開き、戻っても残る
  await input.fill('kenny');
  const n4 = String(await settled());
  await page.getByTestId('phrase-row').first().getByTestId('phrase-open').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await page.getByTestId('back').click();
  await expect(page.getByTestId('search-input')).toHaveValue('kenny');
  await expect(page.getByTestId('sort')).toHaveValue('title');
  await expect(page.getByTestId('phrase-list')).toHaveAttribute('data-count', n4);
  await shot(page, 'search-5000', info);
  expect(errors).toEqual([]);
});
