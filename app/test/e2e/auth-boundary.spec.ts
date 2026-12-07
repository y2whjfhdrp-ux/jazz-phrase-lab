// ログインの持ち主の境目（2026-12-07 監査の直し②）。
// - 別の人（初めての人を含む）がログインしたとき、許可リストを確かめられなければ先へ進めない（止めて理由を出す）。
// - 同じ端末で別の人に切り替えても、前の人のフレーズは見えず、前の人のアカウントにも送られない。
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { fakeCloud, signIn, U, type FakeCloud } from './fake-cloud';

let cloud: FakeCloud;
const contexts: BrowserContext[] = [];
test.beforeAll(async ({}, info) => {
  cloud = await fakeCloud(`auth_${info.project.name}_${info.workerIndex}`);
});
test.afterAll(async () => {
  await cloud?.close();
});
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  cloud.offline = false;
});

async function device(browser: Browser, user: string, opts: { lastUser?: boolean } = {}) {
  const context = await browser.newContext({ ...test.info().project.use, baseURL: 'http://localhost:4173', storageState: undefined });
  contexts.push(context);
  await cloud.attach(context);
  await signIn(context, user, opts);
  const page = await context.newPage();
  return { context, page };
}
const dbNames = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name ?? ''));

test('許可リストを確かめる通信が届かなければ、ログアウトして理由を出す（その人のDBは作らない）', async ({ browser }) => {
  const o = await device(browser, U.O, { lastUser: false });
  // 許可の確かめ（jpl_whoami）だけ届かない。後から足した横取りが先に効く
  await o.context.route('**/rest/v1/rpc/jpl_whoami', (r) => r.abort('internetdisconnected'));
  await o.page.goto('./');
  await expect(o.page.getByTestId('login-message')).toContainText('確かめられませんでした', { timeout: 10_000 });
  expect(await o.page.evaluate(() => localStorage.getItem('jpl.lastUser'))).toBeNull();
  expect(await o.page.evaluate(() => localStorage.getItem('jpl-auth'))).toBeNull();
  expect(await dbNames(o.page)).not.toContain(`jpl-user-${U.O}`);
});

test('同じ端末で別の人に切り替えると、前の人のフレーズは見えず、前の人のアカウントにも送られない', async ({ browser }) => {
  const d = await device(browser, U.O);
  await d.page.goto('./');
  await d.page.getByTestId('library-new').click();
  await d.page.getByTestId('new-title').fill('Oさんのフレーズ');
  await d.page.getByTestId('new-create').click();
  await expect(d.page.locator('[data-testid="score"] svg')).toBeVisible();
  await d.page.keyboard.press('c');
  await d.page.getByTestId('save').click();
  await expect(d.page.getByTestId('sync-status')).toHaveText('✓ 同期済み', { timeout: 10_000 });

  // 同じ端末で、許可されている別の人（Y）のログインの記録に入れ替わった（Googleから戻った直後と同じ）
  await d.page.evaluate((y) => {
    const s = JSON.parse(localStorage.getItem('jpl-auth')!);
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    s.access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: y, role: 'authenticated', aud: 'authenticated', exp })}.sig`;
    s.user = { ...s.user, id: y };
    localStorage.setItem('jpl-auth', JSON.stringify(s));
  }, U.Y);
  await d.page.goto('./#/');
  await d.page.reload();
  await expect.poll(() => d.page.evaluate(() => localStorage.getItem('jpl.lastUser')), { timeout: 10_000 }).toBe(U.Y);
  await expect(d.page.getByTestId('library')).toBeVisible({ timeout: 10_000 });
  await expect(d.page.getByTestId('phrase-row').filter({ hasText: 'Oさんのフレーズ' })).toHaveCount(0);

  // クラウド：Oさんのフレーズは1件のままOさんのもの、Yさんの行はない
  const rows = (await cloud.query(`select owner_id from public.phrases where title = 'Oさんのフレーズ'`)).rows;
  expect(rows).toEqual([{ owner_id: U.O }]);
});
