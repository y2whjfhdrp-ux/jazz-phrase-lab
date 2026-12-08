// Phase 2 F1：ログイン→保存→同期の一本道。
// 2つのブラウザー（PC役・iPad役。中身の別々な端末）を同じ「偽のクラウド」（手元のPostgreSQLに読み込んだ本番のSQL）につなぐ。
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { SUPABASE } from '../../src/auth/config';
import { ABORTED_BY_RELOAD } from './helpers';
import { fakeCloud, signIn, U, type FakeCloud } from './fake-cloud';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // 通信を止めたときの失敗はブラウザーが自分で出すので数えない
    if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text()) && !ABORTED_BY_RELOAD.test(m.text())) errors.push(m.text());
  });
  return errors;
}
const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace('#/phrase/', ''));

let cloud: FakeCloud;
const contexts: BrowserContext[] = [];
test.beforeAll(async ({}, info) => {
  // 同じ設定（project）のテストが別々の作業者（worker）で同時に動くことがあるので、作業者ごとにDBを分ける
  cloud = await fakeCloud(`f1_${info.project.name}_${info.workerIndex}`);
});
test.afterAll(async () => {
  await cloud?.close();
});
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  cloud.offline = false;
});

/** 新しい端末（中身が空のブラウザー）。user を渡すとログイン済みで始める */
async function device(browser: Browser, user?: string, opts: { lastUser?: boolean } = {}) {
  const info = test.info();
  const context = await browser.newContext({ ...info.project.use, baseURL: 'http://localhost:4173', storageState: undefined });
  contexts.push(context);
  await cloud.attach(context);
  if (user) await signIn(context, user, opts);
  const page = await context.newPage();
  return { context, page, errors: watchErrors(page) };
}

test('PCで作って入力したフレーズが、もう一方の端末に出る（同期済みの表示つき）', async ({ browser }, info) => {
  const pc = await device(browser, U.O);
  await pc.page.goto('./');
  await expect(pc.page.getByTestId('library-empty')).toBeVisible();
  await pc.page.getByTestId('library-new').click();
  await pc.page.getByTestId('new-title').fill('同期のテスト');
  await pc.page.getByTestId('new-create').click();
  await expect(pc.page.locator('[data-testid="score"] svg')).toBeVisible();
  const id = idOf(pc.page);
  await pc.page.keyboard.press('c');
  await pc.page.getByTestId('save').click();
  await expect(pc.page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect(pc.page.getByTestId('sync-status')).toHaveText('✓ 同期済み', { timeout: 10_000 });
  await pc.page.screenshot({ path: `test-results/screens/f1-synced-${info.project.name}.png` });

  // クラウドの中身：本人の行として1件、版1以上、中身に楽譜、同期の記録は送らない
  const row = (await cloud.query('select owner_id, rev, title, doc from public.phrases where id = $1', [id])).rows[0];
  expect(row).toMatchObject({ owner_id: U.O, title: '同期のテスト' });
  expect(row.doc.score.events.length).toBeGreaterThan(0);
  expect(row.doc).not.toHaveProperty('sync');

  // もう一方の端末：開くと取り込み、一覧に出る。開くと同じ楽譜で「同期済み」
  const ipad = await device(browser, U.O);
  await ipad.page.goto('./');
  const rows = ipad.page.getByTestId('phrase-row');
  await expect(rows.filter({ hasText: '同期のテスト' })).toHaveCount(1, { timeout: 10_000 });
  await rows.filter({ hasText: '同期のテスト' }).getByTestId('phrase-open').click();
  await expect(ipad.page.getByTestId('title')).toHaveText('同期のテスト');
  await expect(ipad.page.getByTestId('sync-status')).toHaveText('✓ 同期済み');
  const pcNotes = await pc.page.locator('[data-testid="score"] [data-note-id]:not([data-rest])').count();
  await expect(ipad.page.locator('[data-testid="score"] [data-note-id]:not([data-rest])')).toHaveCount(pcNotes);

  // iPadで名前を変える→PCがタブに戻ると取り込む（一覧に新しい名前）
  await ipad.page.getByTestId('title').click();
  await ipad.page.getByTestId('title-input').fill('iPadで直した');
  await ipad.page.getByTestId('title-input').press('Enter');
  await expect.poll(async () => (await cloud.query('select title from public.phrases where id = $1', [id])).rows[0]?.title, { timeout: 10_000 }).toBe('iPadで直した');
  await expect(ipad.page.getByTestId('sync-status')).toHaveText('✓ 同期済み', { timeout: 10_000 });
  await pc.page.getByTestId('back').click();
  // PCのタブに戻る（隠れていたタブが見えると取り込む）
  await ipad.page.bringToFront();
  await pc.page.bringToFront();
  await pc.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(pc.page.getByTestId('phrase-row').filter({ hasText: 'iPadで直した' })).toHaveCount(1, { timeout: 10_000 });
  expect(pc.errors).toEqual([]);
  expect(ipad.errors).toEqual([]);
});

test('通信できない間も編集は端末に残り「送信待ち」。つながると送られる', async ({ browser }) => {
  const pc = await device(browser, U.O);
  await pc.page.goto('./');
  await pc.page.getByTestId('library-new').click();
  await pc.page.getByTestId('new-title').fill('オフライン');
  cloud.offline = true;
  await pc.page.getByTestId('new-create').click();
  await expect(pc.page.locator('[data-testid="score"] svg')).toBeVisible();
  const id = idOf(pc.page);
  await expect(pc.page.getByTestId('sync-status')).toContainText('↑ 送信待ち', { timeout: 10_000 });
  await expect(pc.page.getByTestId('sync-status')).toContainText('クラウドに届かない');
  expect((await cloud.query('select 1 from public.phrases where id = $1', [id])).rowCount).toBe(0);
  cloud.offline = false;
  await pc.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(pc.page.getByTestId('sync-status')).toHaveText('✓ 同期済み', { timeout: 10_000 });
  expect((await cloud.query('select rev from public.phrases where id = $1', [id])).rows[0]).toMatchObject({ rev: 1 });
});

test('ログインしていない（記録が切れた）端末：編集はでき、「送信待ち（ログインしていません）」とログインへの入口が出る', async ({ page }) => {
  // ふだんのテストの端末（前にログインした人はいるが、ログインの記録はない）
  await page.goto('./');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-create').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await expect(page.getByTestId('sync-status')).toContainText('↑ 送信待ち（ログインしていません）');
  await page.getByTestId('sync-login').click();
  await expect(page.getByTestId('screen-login')).toBeVisible();
  await expect(page.getByTestId('login-state')).toContainText('ログインが切れています');
});

test('初めての端末はログイン画面から。「Googleでログイン」でGoogleへ向かう（戻り先はこのアプリ）', async ({ browser }) => {
  const fresh = await device(browser);
  await fresh.page.goto('./#/phrase/x');
  await expect(fresh.page.getByTestId('screen-login')).toBeVisible();
  await expect(fresh.page.getByTestId('back')).toHaveCount(0);
  const authorize = fresh.page.waitForRequest((r) => r.url().startsWith(`${new URL(SUPABASE.url).origin}/auth/v1/authorize`));
  await fresh.context.route('**/auth/v1/authorize**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>Google</p>' }));
  await fresh.page.getByTestId('login-google').click();
  const url = new URL((await authorize).url());
  expect(url.searchParams.get('provider')).toBe('google');
  expect(url.searchParams.get('redirect_to')).toBe('http://localhost:4173/');
  expect(url.searchParams.get('code_challenge_method')?.toLowerCase()).toBe('s256');
});

test('Googleから戻ってきたら、許可を確かめてその人のDBで始まる。Phase 1・F0の端末のフレーズが写り、送られる', async ({ browser }) => {
  const first = await device(browser, U.O, { lastUser: false });
  // ログイン前の端末にF0の端末のDB（jpl-device）があった。アプリが動く前に置くため、同じ場所の空のページで置く
  await first.context.route('**/seed.html', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>seed</p>' }));
  await first.page.goto('./seed.html');
  await first.page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jpl-device', 10);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('phrases', { keyPath: 'id' });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const score = {
      version: 1, clef: 'treble', referenceKey: null,
      measures: [{ at: 0, len: 3840, time: '4/4' }], keys: [{ measure: 0, fifths: 0 }], analysisKeys: [],
      events: [{ id: 'n1', at: 0, len: 3840, rest: true, measureRest: true }], chords: [], slurs: [],
    };
    await new Promise<void>((ok) => {
      const tx = db.transaction('phrases', 'readwrite');
      tx.objectStore('phrases').put({ id: '11111111-1111-4111-8111-111111111111', title: '前の版のフレーズ', score, createdAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z' });
      tx.oncomplete = () => ok();
    });
    db.close();
  });
  // ログインの記録はあるが、まだ「最後にログインした人」がいない＝Googleから戻った直後と同じ
  await first.page.goto('./');
  await expect(first.page.getByTestId('library')).toBeVisible({ timeout: 10_000 });
  await expect(first.page.getByTestId('phrase-row').filter({ hasText: '前の版のフレーズ' })).toHaveCount(1);
  expect(await first.page.evaluate(() => localStorage.getItem('jpl.lastUser'))).toBe('00000000-0000-4000-8000-00000000000a');
  await expect
    .poll(async () => (await cloud.query(`select title from public.phrases where id = '11111111-1111-4111-8111-111111111111'`)).rows[0]?.title, { timeout: 10_000 })
    .toBe('前の版のフレーズ');
});

test('許可されていないアカウントで戻ってきたら、ログアウトして理由を出す', async ({ browser }) => {
  const x = await device(browser, U.X, { lastUser: false });
  await x.page.goto('./');
  await expect(x.page.getByTestId('login-message')).toContainText('許可されていません', { timeout: 10_000 });
  expect(await x.page.evaluate(() => localStorage.getItem('jpl.lastUser'))).toBeNull();
  expect(await x.page.evaluate(() => localStorage.getItem('jpl-auth'))).toBeNull();
});

test('自己テスト：本番のSQLに対して全項目が合格し、自己テストの行は残らない', async ({ browser }, info) => {
  const pc = await device(browser, U.O);
  await pc.page.goto('./#/selftest');
  await pc.page.getByTestId('selftest-run').click();
  await expect(pc.page.getByTestId('selftest-result')).toHaveText(/すべて合格（12項目）/, { timeout: 15_000 });
  await pc.page.screenshot({ path: `test-results/screens/f1-selftest-${info.project.name}.png` });
  expect((await cloud.query('select count(*)::int n from public.phrases where selftest')).rows[0].n).toBe(0);
  expect((await cloud.query('select count(*)::int n from public.phrase_conflicts where selftest')).rows[0].n).toBe(0);
  expect(pc.errors).toEqual([]);
});
