// Phase 2 G1：同期の本番化（送り直しの間隔と理由の表示・今すぐ送る・30秒の見回り・新しい版の帯）。
// 偽のクラウド（手元のPostgreSQLの本番のSQL）につなぐ。F1の phase2-f1.spec.ts と同じ道具を使う。
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { fakeCloud, signIn, U, type FakeCloud } from './fake-cloud';

let cloud: FakeCloud;
const contexts: BrowserContext[] = [];
test.beforeAll(async ({}, info) => {
  cloud = await fakeCloud(`g1_${info.project.name}_${info.workerIndex}`);
});
test.afterAll(async () => {
  await cloud?.close();
});
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  cloud.offline = false;
  cloud.resuming = false;
});

async function device(browser: Browser, user = U.O) {
  const info = test.info();
  const context = await browser.newContext({ ...info.project.use, baseURL: 'http://localhost:4173', storageState: undefined });
  contexts.push(context);
  await cloud.attach(context);
  await signIn(context, user);
  const page = await context.newPage();
  return { context, page };
}
const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace('#/phrase/', ''));

async function newPhrase(page: Page, title: string) {
  await page.goto('./');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-title').fill(title);
  await page.getByTestId('new-create').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  return idOf(page);
}

test('届かない間は「理由・あと何秒で再試行」と「今すぐ送る」。つながってから押すとすぐ送られる', async ({ browser }, info) => {
  const pc = await device(browser);
  cloud.offline = true;
  const id = await newPhrase(pc.page, '届かない');
  const status = pc.page.getByTestId('sync-status');
  await expect(status).toContainText('↑ 送信待ち（クラウドに届かない（休止の可能性）・あと', { timeout: 10_000 });
  await expect(status).toContainText(/あと\d+秒で再試行/);
  await expect(pc.page.getByTestId('sync-now')).toBeVisible();
  await pc.page.screenshot({ path: `test-results/screens/g1-retry-${info.project.name}.png` });
  // 失敗が続くと待ち時間が延びる（2秒→4秒→8秒…）：しばらく待つと、表示の秒数が4秒より大きくなる
  await expect
    .poll(async () => Number((await status.textContent())?.match(/あと(\d+)秒/)?.[1] ?? 0), { timeout: 20_000, intervals: [500] })
    .toBeGreaterThan(4);
  cloud.offline = false;
  await pc.page.getByTestId('sync-now').click();
  await expect(status).toHaveText('✓ 同期済み', { timeout: 5_000 });
  await expect(pc.page.getByTestId('sync-now')).toHaveCount(0);
  expect((await cloud.query('select rev from public.phrases where id = $1', [id])).rows[0]).toMatchObject({ rev: 1 });
});

test('休止から再開した直後（関数がまだない）は「再開の途中」。直れば、押さなくても自動で送られる', async ({ browser }) => {
  const pc = await device(browser);
  cloud.resuming = true;
  const id = await newPhrase(pc.page, '再開の途中');
  const status = pc.page.getByTestId('sync-status');
  await expect(status).toContainText('再開の途中', { timeout: 10_000 });
  cloud.resuming = false;
  await expect(status).toHaveText('✓ 同期済み', { timeout: 20_000 });
  expect((await cloud.query('select title from public.phrases where id = $1', [id])).rows[0]).toMatchObject({ title: '再開の途中' });
});

test('見回り：画面を開いたままでも、30秒ごとに別の端末の変更を取り込む', async ({ browser }, info) => {
  test.skip(info.project.name !== 'pc', '30秒待つので、PC幅の1回だけ');
  test.setTimeout(90_000);
  const pc = await device(browser);
  const ipad = await device(browser);
  await pc.page.goto('./');
  await expect(pc.page.getByTestId('library')).toBeVisible();
  // iPadで作って送る（PCはタブの切り替えも、通信の復帰も、何もしない）
  await newPhrase(ipad.page, '見回りで届く');
  await expect(ipad.page.getByTestId('sync-status')).toHaveText('✓ 同期済み', { timeout: 10_000 });
  await expect(pc.page.getByTestId('phrase-row').filter({ hasText: '見回りで届く' })).toHaveCount(1, { timeout: 40_000 });
});

test('新しい版が公開されたら、タブに戻ったときに帯が出る。「再読み込み」は編集を保存してから読み込む', async ({ browser }, info) => {
  const pc = await device(browser);
  const id = await newPhrase(pc.page, '新しい版の帯');
  await expect(pc.page.getByTestId('update-banner')).toHaveCount(0);
  // 公開中の版が変わった（build-info.json の答えを差し替える）
  await pc.context.route('**/build-info.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: '9.9.9', builtAt: '2099-01-01T00:00:00.000Z', commit: 'abcdef0' }) }));
  await pc.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(pc.page.getByTestId('update-banner')).toBeVisible();
  await pc.page.screenshot({ path: `test-results/screens/g1-update-banner-${info.project.name}.png` });
  // 「あとで」で閉じられる
  await pc.page.getByTestId('update-later').click();
  await expect(pc.page.getByTestId('update-banner')).toHaveCount(0);
  // 帯は次の機会にまた出る（読み込み直しまで）。音を1つ入れてすぐ「再読み込み」：保存されてから読み込む
  await pc.page.reload();
  await expect(pc.page.locator('[data-testid="score"] svg')).toBeVisible();
  await pc.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(pc.page.getByTestId('update-banner')).toBeVisible();
  await pc.page.keyboard.press('c');
  await pc.page.getByTestId('update-reload').click();
  await expect(pc.page.locator('[data-testid="score"] svg')).toBeVisible();
  await expect(pc.page.locator('[data-testid="score"] [data-note-id]:not([data-rest])')).toHaveCount(1);
  expect(idOf(pc.page)).toBe(id);
});

test('新しい版のアプリで保存されたデータを取り込んだら、公開中の版を確かめて帯を出す', async ({ browser }) => {
  const pc = await device(browser);
  await pc.page.goto('./');
  await expect(pc.page.getByTestId('library')).toBeVisible();
  await pc.context.route('**/build-info.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: '9.9.9', builtAt: '2099-01-01T00:00:00.000Z', commit: 'abcdef0' }) }));
  // 新しい版（版3）のアプリが別の端末から保存した
  const newer = { schema: 3, title: '版3のフレーズ', meta: { tags: [] }, score: {}, createdAt: '2026-12-06T00:00:00.000Z', updatedAt: '2026-12-06T00:00:00.000Z', deleted: false };
  await cloud.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ role: 'authenticated', sub: U.O })]);
  await cloud.query(`select public.jpl_push(gen_random_uuid(), gen_random_uuid(), 0, $1::jsonb, 'new-app')`, [JSON.stringify(newer)]);
  await cloud.query(`select set_config('request.jwt.claims', '', false)`);
  // 通信の復帰で同期する（タブの切り替えはしない＝帯は取り込みをきっかけに出る）
  await pc.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(pc.page.getByTestId('phrase-row').filter({ hasText: '版3のフレーズ' })).toHaveCount(1, { timeout: 10_000 });
  await expect(pc.page.getByTestId('update-banner')).toBeVisible();
});
