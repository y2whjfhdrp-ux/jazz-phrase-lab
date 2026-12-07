// Phase 2 L3：ゴミ箱（一覧・戻す）、設定（テーマ・アカウント・ログアウト・版）、ログイン画面（断られた理由とやり直し）。
// ゴミ箱とテーマは、ふだんのテストの端末（前にログインした人がいる・ログインの記録はない）で確かめる。
// ログアウトとログイン画面は「偽のクラウド」（手元のPostgreSQL）につないで確かめる。PC幅・iPad横・iPad縦の3つで回す。
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { fakeCloud, signIn, tokenFor, U, type FakeCloud } from './fake-cloud';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // 通信を止めたとき・休止をまねたときの失敗はブラウザーが自分で出すので数えない
    if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_FAILED|CORS|health/.test(m.text())) errors.push(m.text());
  });
  return errors;
}
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/l3-${name}-${project}.png` });
const rows = (page: Page) => page.getByTestId('phrase-row');
const bg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const DARK_BG = 'rgb(28, 28, 30)';
const LIGHT_BG = 'rgb(255, 255, 255)';

async function newPhrase(page: Page, title: string) {
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-title').fill(title);
  await page.getByTestId('new-create').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await page.getByTestId('back').click();
  await expect(page.getByTestId('library')).toBeVisible();
}

test.describe('ゴミ箱とテーマ（クラウドなし）', () => {
  test('ゴミ箱：一覧の入口に件数が出て、ゴミ箱から「戻す」と一覧に戻る', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto('./');
    await expect(page.getByTestId('library-trash')).toHaveText('ゴミ箱');
    await newPhrase(page, 'Autumn Leaves A');
    await newPhrase(page, 'Blue Bossa B');
    await expect(rows(page)).toHaveCount(2);

    // 空のゴミ箱
    await page.getByTestId('library-trash').click();
    await expect(page.getByTestId('screen-trash')).toBeVisible();
    await expect(page.getByTestId('trash-empty')).toBeVisible();
    await page.getByTestId('back').click();

    // 1件をゴミ箱に入れる → 入口に件数
    const row = rows(page).filter({ hasText: 'Autumn Leaves A' });
    await row.getByTestId('phrase-delete').click();
    await row.getByTestId('phrase-delete-confirm').click();
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByTestId('library-trash')).toHaveText('ゴミ箱（1）');

    await page.getByTestId('library-trash').click();
    await expect(page).toHaveURL(/#\/trash$/);
    const trashRows = page.getByTestId('trash-row');
    await expect(trashRows).toHaveCount(1);
    await expect(trashRows.first()).toContainText('Autumn Leaves A');
    await expect(trashRows.first()).toContainText('最後の編集');
    await shot(page, 'trash', info.project.name);

    // 戻す → ゴミ箱は空、「開く」で開ける
    await trashRows.first().getByTestId('trash-restore').click();
    await expect(page.getByTestId('trash-message')).toContainText('「Autumn Leaves A」を一覧に戻しました');
    await expect(page.getByTestId('trash-empty')).toBeVisible();
    await page.getByTestId('trash-open').click();
    await expect(page.getByTestId('title')).toHaveText('Autumn Leaves A');
    await page.getByTestId('back').click();
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByTestId('library-trash')).toHaveText('ゴミ箱');
    expect(errors).toEqual([]);
  });

  test('テーマ：ライト・ダーク・端末に合わせるを選べ、再読み込みしても残る（楽譜の色も変わる）', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('./');
    await page.getByTestId('library-settings').click();
    await expect(page.getByTestId('screen-settings')).toBeVisible();
    // 最初は「端末に合わせる」
    await expect(page.getByTestId('theme-system')).toHaveAttribute('aria-checked', 'true');
    expect(await bg(page)).toBe(LIGHT_BG);

    await page.getByTestId('theme-dark').click();
    await expect(page.getByTestId('theme-dark')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await bg(page)).toBe(DARK_BG);
    await shot(page, 'settings-dark', info.project.name);

    // 再読み込みしても残る。楽譜もダークで描く
    await page.reload();
    expect(await bg(page)).toBe(DARK_BG);
    await page.goto('./#/');
    await newPhrase(page, 'Theme Test');
    await rows(page).first().getByTestId('phrase-open').click();
    await expect(page.getByTestId('edit-tab')).toHaveAttribute('data-theme', 'dark');
    await page.getByTestId('back').click();

    // 端末がダークでも「ライト」を選べばライト
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('./#/settings');
    await page.getByTestId('theme-light').click();
    expect(await bg(page)).toBe(LIGHT_BG);
    await shot(page, 'settings-light', info.project.name);

    // 「端末に合わせる」に戻すと端末の設定（ダーク）に従う
    await page.getByTestId('theme-system').click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
    expect(await bg(page)).toBe(DARK_BG);
    expect(await page.evaluate(() => localStorage.getItem('jpl.theme.v1'))).toBeNull();
    expect(errors).toEqual([]);
  });

  test('設定：アプリの版と、ログインしていないことが出る', async ({ page }) => {
    await page.goto('./#/settings');
    await expect(page.getByTestId('settings-version')).toContainText('版 ');
    await expect(page.getByTestId('account-state')).toContainText('ログインしていません');
  });
});

test.describe('ログアウトとログイン画面（偽のクラウド）', () => {
  let cloud: FakeCloud;
  const contexts: BrowserContext[] = [];
  test.beforeAll(async ({}, info) => {
    cloud = await fakeCloud(`l3_${info.project.name}_${info.workerIndex}`);
  });
  test.afterAll(async () => {
    await cloud?.close();
  });
  test.afterEach(async () => {
    await Promise.all(contexts.splice(0).map((c) => c.close()));
    cloud.offline = false;
    cloud.paused = false;
  });

  async function device(browser: Browser, user?: string, opts: { lastUser?: boolean } = {}) {
    const info = test.info();
    const context = await browser.newContext({ ...info.project.use, baseURL: 'http://localhost:4173', storageState: undefined });
    contexts.push(context);
    await cloud.attach(context);
    if (user) await signIn(context, user, opts);
    const page = await context.newPage();
    return { context, page, errors: watchErrors(page) };
  }

  test('ログアウト：未送信があれば件数を出して確かめ、ログイン画面へ。端末のフレーズは消えず、入り直すと送られる', async ({ browser }, info) => {
    const pc = await device(browser, U.O);
    const { page } = pc;
    await page.goto('./');
    await expect(page.getByTestId('library')).toBeVisible();
    cloud.offline = true;
    await newPhrase(page, 'Unsent Lick');

    await page.getByTestId('library-settings').click();
    await expect(page.getByTestId('account-state')).toContainText('ログイン中：0a@example.test');
    await page.getByTestId('logout').click();
    await expect(page.getByTestId('logout-confirm')).toContainText('1 件');
    await shot(page, 'logout-confirm', info.project.name);
    // やめると何も起きない
    await page.getByTestId('logout-confirm-no').click();
    await expect(page.getByTestId('logout-confirm')).toHaveCount(0);
    await page.getByTestId('logout').click();
    await page.getByTestId('logout-confirm-yes').click();

    await expect(page.getByTestId('screen-login')).toBeVisible();
    await expect(page.getByTestId('back')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('jpl.lastUser'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('jpl-auth'))).toBeNull();
    // 一覧を開こうとしてもログイン画面
    await page.goto('./#/');
    await expect(page.getByTestId('screen-login')).toBeVisible();

    // 同じ人が入り直す（Googleから戻った後と同じ：ログインの記録を置いて読み込み直す）
    cloud.offline = false;
    await page.evaluate(
      ([user, token]) => {
        const now = Math.floor(Date.now() / 1000);
        localStorage.setItem(
          'jpl-auth',
          JSON.stringify({ access_token: token, token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, refresh_token: 'fake-refresh', user: { id: user, aud: 'authenticated', role: 'authenticated', email: '0a@example.test', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }),
        );
        localStorage.setItem('jpl.lastUser', user);
      },
      [U.O, tokenFor(U.O)] as const,
    );
    await page.reload();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('Unsent Lick');
    await expect
      .poll(async () => (await cloud.query(`select count(*)::int as n from public.phrases where title = 'Unsent Lick'`)).rows[0].n, { timeout: 15_000 })
      .toBe(1);
    expect(pc.errors).toEqual([]);
  });

  test('ログアウト：未送信がなければ、確かめずにログイン画面へ', async ({ browser }) => {
    const { page } = await device(browser, U.O);
    await page.goto('./#/settings');
    await expect(page.getByTestId('account-state')).toContainText('ログイン中');
    await page.getByTestId('logout').click();
    await expect(page.getByTestId('screen-login')).toBeVisible();
    await expect(page.getByTestId('logout-confirm')).toHaveCount(0);
  });

  test('ログイン画面：オフライン・休止中・届かないを分けて出し、直ったら「もう一度試す」でGoogleへ', async ({ browser }, info) => {
    const fresh = await device(browser);
    const { page, context } = fresh;
    await page.goto('./');
    await expect(page.getByTestId('screen-login')).toBeVisible();
    const login = page.getByTestId('login-google');
    const message = page.getByTestId('login-message');

    // オフライン（端末の通信が切れている）
    await context.setOffline(true);
    await login.click();
    await expect(message).toHaveAttribute('data-reason', 'offline');
    await expect(message).toContainText('オフライン');
    await expect(login).toHaveText('もう一度試す');
    await context.setOffline(false);

    // 休止中（クラウドが540を返す）
    cloud.paused = true;
    await login.click();
    await expect(message).toHaveAttribute('data-reason', 'paused');
    await expect(message).toContainText('休止中');
    await shot(page, 'login-paused', info.project.name);
    cloud.paused = false;

    // 届かない（端末はつながっているが、クラウドから返事がない）
    cloud.offline = true;
    await login.click();
    await expect(message).toHaveAttribute('data-reason', 'unreachable');
    await expect(message).toContainText('クラウドに届きません');
    cloud.offline = false;

    // 直ったので、もう一度試す → Googleへ
    await context.route('**/auth/v1/authorize**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>Google</p>' }));
    const authorize = page.waitForRequest((r) => r.url().includes('/auth/v1/authorize'));
    await login.click();
    const url = new URL((await authorize).url());
    expect(url.searchParams.get('provider')).toBe('google');
    expect(url.searchParams.get('prompt')).toBeNull();
  });

  test('ログイン画面：許可されていないアカウントで断られた後は、アカウントを選び直してやり直せる', async ({ browser }) => {
    const x = await device(browser, U.X, { lastUser: false });
    await x.page.goto('./');
    await expect(x.page.getByTestId('login-message')).toHaveAttribute('data-reason', 'not-allowed', { timeout: 10_000 });
    const login = x.page.getByTestId('login-google');
    await expect(login).toHaveText('別のGoogleアカウントでログイン');
    await x.context.route('**/auth/v1/authorize**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>Google</p>' }));
    const authorize = x.page.waitForRequest((r) => r.url().includes('/auth/v1/authorize'));
    await login.click();
    const url = new URL((await authorize).url());
    expect(url.searchParams.get('prompt')).toBe('select_account');
  });

  test('ログイン画面：Googleの画面で中止して戻ってきたら、その理由を出す', async ({ browser }) => {
    const { page } = await device(browser);
    await page.goto('./?error=access_denied&error_description=The+user+denied+access');
    await expect(page.getByTestId('login-message')).toHaveAttribute('data-reason', 'google');
    await expect(page.getByTestId('login-message')).toContainText('The user denied access');
    await expect(page).not.toHaveURL(/error=/);
  });
});
