// L1 一覧とプレビュー（Phase 2設計§5.1）：楽譜のプレビュー・同期の状態・遅延描画・5,000件で一覧2秒以内（NFR-P02）。
// 5,000件は ?demo=5000（同期しない試験用のDB jpl-demo）で確かめる。PC幅・iPad横・iPad縦の3つで回す。
import { expect, test, type Page } from '@playwright/test';
import { USER_DB, newPhrase } from './helpers';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/l1-${name}-${project}.png` });

test('入力したフレーズの行に楽譜のプレビューと「送信待ち」（アイコン＋文字）が出る。直すとプレビューも変わる', async ({ page }) => {
  const errors = watchErrors(page);
  await newPhrase(page);
  await page.keyboard.press('c');
  await page.keyboard.press('e');
  await page.getByTestId('back').click();
  const row = page.getByTestId('phrase-row').first();
  await expect(row.getByTestId('phrase-preview')).toHaveAttribute('data-ready', 'true');
  const svg = row.getByTestId('phrase-preview-svg');
  await expect(svg).toBeVisible();
  // 編集画面の楽譜と取り違えない印。音符が2つ描かれている
  await expect(page.locator('[data-testid="score-svg"]')).toHaveCount(0);
  const notes = () => svg.locator('.vf-stavenote').count();
  const before = await notes();
  expect(before).toBeGreaterThan(0);
  // ログインの記録がない端末なので送れない＝送信待ち
  await expect(row.getByTestId('phrase-sync')).toHaveText('送信待ち');
  await expect(row).toHaveAttribute('data-sync', 'pending');

  // 開いて1音足して戻ると、描き直される（更新日時が変わる）
  const old = await svg.evaluate((e) => e.outerHTML);
  await row.getByTestId('phrase-open').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await page.keyboard.press('g');
  await page.getByTestId('back').click();
  await expect(page.getByTestId('phrase-row').first().getByTestId('phrase-preview-svg')).not.toHaveJSProperty('outerHTML', old);
  expect(errors).toEqual([]);
});

test('5,000件：一覧は2秒以内に出て、作る行は見えている分だけ。最後までスクロールでき、プレビューも出る', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  // 1回目は試験データを作る（時間がかかってよい）
  await page.goto('./?demo=5000');
  await expect(page.getByTestId('demo-note')).toBeVisible();
  await expect(page.getByTestId('phrase-list')).toHaveAttribute('data-count', '5000', { timeout: 60_000 });

  // 2回目：開き直して、起動から一覧が出るまでを測る
  await page.goto('./?demo=5000&perf');
  await expect(page.getByTestId('perf-list')).toBeVisible();
  const list = await page.evaluate(() => (window as unknown as { __jplPerf: { list: number[] } }).__jplPerf.list[0]!);
  console.log(`[${info.project.name}] 5,000件の一覧の表示 ${Math.round(list)}ms`);
  expect(list).toBeLessThan(2000);

  const rows = page.getByTestId('phrase-row');
  await expect(rows.first()).toContainText('試験フレーズ 1');
  const made = await rows.count();
  expect(made).toBeGreaterThan(5);
  expect(made).toBeLessThan(60);
  // 見えている行のプレビューが描かれる
  await expect(rows.first().getByTestId('phrase-preview')).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
  // 競合あり・送信待ちの行（試験データの4件目・2件目）
  await expect(page.locator('[data-index="3"]').getByTestId('phrase-sync')).toHaveText('競合あり');
  await expect(page.locator('[data-index="1"]').getByTestId('phrase-sync')).toHaveText('送信待ち');
  await expect(page.locator('[data-index="0"]').getByTestId('phrase-sync')).toHaveCount(0);
  await shot(page, 'list-5000', info.project.name);

  // 最後までスクロール：最後の行が作られ、作る行の数は増えない
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const last = page.locator('[data-index="4999"]');
  await expect(last).toBeVisible();
  await expect(last).toContainText('試験フレーズ 5000');
  await expect(last.getByTestId('phrase-preview')).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
  expect(await rows.count()).toBeLessThan(60);
  await expect(rows.first()).not.toContainText('試験フレーズ 1');

  // 真ん中あたりの行を開ける
  await page.evaluate(() => window.scrollTo(0, 96 * 2500));
  const mid = page.locator('[data-index="2500"]');
  await expect(mid).toBeVisible();
  await mid.getByTestId('phrase-open').click();
  await expect(page.getByTestId('title')).toHaveText('試験フレーズ 2501');

  // 本人のDBには何も入っていない（試験用のDBだけ）
  const mine = await page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open(name);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    if (!db.objectStoreNames.contains('phrases')) return 0;
    const n = await new Promise<number>((ok) => {
      const r = db.transaction('phrases').objectStore('phrases').count();
      r.onsuccess = () => ok(r.result);
    });
    db.close();
    return n;
  }, USER_DB);
  expect(mine).toBe(0);
  expect(errors).toEqual([]);
});
