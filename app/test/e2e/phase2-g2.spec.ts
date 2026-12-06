// Phase 2 G2：競合の見比べと外からの変更（設計§4.2・§4.3）。
// 2つのブラウザー（PC役・iPad役、同じ人）を偽のクラウド（手元のPostgreSQLの本番のSQL）につなぐ。G1の phase2-g1.spec.ts と同じ道具。
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { SUPABASE } from '../../src/auth/config';
import { fakeCloud, signIn, U, type FakeCloud } from './fake-cloud';

let cloud: FakeCloud;
const contexts: BrowserContext[] = [];
test.beforeAll(async ({}, info) => {
  cloud = await fakeCloud(`g2_${info.project.name}_${info.workerIndex}`);
});
test.afterAll(async () => {
  await cloud?.close();
});
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  cloud.offline = false;
});

async function device(browser: Browser) {
  const info = test.info();
  const context = await browser.newContext({ ...info.project.use, baseURL: 'http://localhost:4173', storageState: undefined });
  contexts.push(context);
  await cloud.attach(context);
  await signIn(context, U.O);
  const page = await context.newPage();
  /** この端末だけ通信を切る・戻す（後から足した横取りが先に効く） */
  const cut = () => context.route(`${SUPABASE.url}/rest/**`, (r) => r.abort('internetdisconnected'));
  const reconnect = () => context.unroute(`${SUPABASE.url}/rest/**`);
  /** 取り込みのきっかけ（通信の復帰の知らせ。タブの切り替えはしない） */
  const nudge = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
  return { context, page, cut, reconnect, nudge };
}
const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace('#/phrase/', ''));
const score = (page: Page) => page.locator('[data-testid="score"] svg');
const notes = (page: Page) => page.locator('[data-testid="score"] [data-note-id]:not([data-rest])');
const synced = (page: Page) => expect(page.getByTestId('sync-status')).toHaveText('✓ 同期済み', { timeout: 10_000 });

async function rename(page: Page, title: string) {
  await page.getByTestId('title').click();
  await page.getByTestId('title-input').fill(title);
  await page.getByTestId('title-input').press('Enter');
}

/** PCで作って両方で開く */
async function shared(browser: Browser, title: string) {
  const pc = await device(browser);
  const ipad = await device(browser);
  await pc.page.goto('./');
  await pc.page.getByTestId('library-new').click();
  await pc.page.getByTestId('new-title').fill(title);
  await pc.page.getByTestId('new-create').click();
  await expect(score(pc.page)).toBeVisible();
  const id = idOf(pc.page);
  await synced(pc.page);
  // iPad：一覧に届いてから開く
  await ipad.page.goto('./');
  await ipad.page.getByTestId('phrase-row').filter({ hasText: title }).getByTestId('phrase-open').click({ timeout: 10_000 });
  await expect(ipad.page.getByTestId('title')).toHaveText(title);
  await expect(score(ipad.page)).toBeVisible();
  return { pc, ipad, id };
}

/** 両方で直して競合を起こす：iPadは通信が切れている間に音を1つ入れて名前を変え、PCの後に送る */
async function makeConflict(browser: Browser) {
  const s = await shared(browser, '競合の元');
  await s.ipad.cut();
  await s.pc.page.keyboard.press('d');
  await rename(s.pc.page, 'PCで直した');
  await synced(s.pc.page);
  await s.ipad.page.keyboard.press('c');
  await s.ipad.page.keyboard.press('e');
  await rename(s.ipad.page, 'iPadで直した');
  await expect(s.ipad.page.getByTestId('sync-status')).toContainText('↑ 送信待ち', { timeout: 10_000 });
  await s.ipad.reconnect();
  await s.ipad.nudge();
  return s;
}

test('両方で直す→競合→帯→見比べて「別の版を残す」→選んだ版が両方の端末に出る', async ({ browser }, info) => {
  const { pc, ipad, id } = await makeConflict(browser);
  // iPad：送ったら競合。画面はクラウドの今の版（PCの版）になり、帯とお知らせが出る（iPadの版は競合の版として残る）
  await expect(ipad.page.getByTestId('conflict-banner')).toBeVisible({ timeout: 10_000 });
  await expect(ipad.page.getByTestId('title')).toHaveText('PCで直した');
  await expect(ipad.page.getByText('こちらの版は「競合の版」として残しました')).toBeVisible();
  await expect(ipad.page.getByTestId('sync-status')).toHaveText('⚠ 競合あり');
  // PC：取り込むと帯が出る
  await pc.nudge();
  await expect(pc.page.getByTestId('conflict-banner')).toBeVisible({ timeout: 10_000 });

  // iPadで見比べる
  await ipad.page.getByTestId('conflict-open').click();
  await expect(ipad.page.getByTestId('screen-conflict')).toBeVisible();
  expect(new URL(ipad.page.url()).hash).toBe(`#/phrase/${id}/conflict`);
  await expect(ipad.page.getByTestId('conflict-current')).toContainText('PCで直した');
  await expect(ipad.page.getByTestId('conflict-other')).toContainText('iPadで直した');
  await expect(ipad.page.getByTestId('conflict-measures')).toHaveText('違う小節：1');
  await expect(ipad.page.getByTestId('conflict-fields')).toContainText('名前');
  await expect(ipad.page.locator('[data-testid="conflict-score-current"] svg')).toBeVisible();
  await expect(ipad.page.locator('[data-testid="conflict-score-other"] svg')).toBeVisible();
  // iPad縦は上下、PC・iPad横は左右に並ぶ
  const a = (await ipad.page.getByTestId('conflict-current').boundingBox())!;
  const b = (await ipad.page.getByTestId('conflict-other').boundingBox())!;
  if (info.project.name.includes('portrait')) expect(b.y).toBeGreaterThan(a.y + a.height - 1);
  else expect(Math.abs(b.y - a.y)).toBeLessThan(2);
  await ipad.page.screenshot({ path: `test-results/screens/g2-conflict-${info.project.name}.png`, fullPage: true });

  await ipad.page.getByTestId('keep-other').click();
  // 選んだらフレーズの画面に戻り、iPadの版（音2つ）になる。帯は消える
  await expect(ipad.page.getByTestId('title')).toHaveText('iPadで直した', { timeout: 10_000 });
  expect(idOf(ipad.page)).toBe(id);
  await expect(notes(ipad.page)).toHaveCount(2);
  await expect(ipad.page.getByTestId('conflict-banner')).toHaveCount(0);
  await synced(ipad.page);

  // PC：取り込むと、選んだ版に入れ替わり、帯が消える。Undoの履歴は空（別の端末の変更を消せない）
  await pc.nudge();
  await expect(pc.page.getByTestId('title')).toHaveText('iPadで直した', { timeout: 10_000 });
  await expect(notes(pc.page)).toHaveCount(2);
  await expect(pc.page.getByTestId('conflict-banner')).toHaveCount(0);
  await expect(pc.page.getByText('別の端末（またはタブ）の変更を取り込みました')).toBeVisible();
  await expect(pc.page.getByTestId('undo')).toBeDisabled();
  // クラウドにも、選ばなかった版（PCの版）は今の版の前の版として、競合の版（片付け済み）は残る
  const rows = await cloud.query('select resolved, resolution, title from public.phrase_conflicts where phrase_id = $1', [id]);
  expect(rows.rows).toEqual([{ resolved: true, resolution: 'conflict', title: 'iPadで直した' }]);
});

test('「いまの版を残す」：両方で競合が消え、中身は今の版のまま', async ({ browser }) => {
  test.skip(test.info().project.name !== 'pc', '流れは上と同じなので、PC幅の1回だけ');
  const { pc, ipad, id } = await makeConflict(browser);
  await expect(ipad.page.getByTestId('conflict-banner')).toBeVisible({ timeout: 10_000 });
  await pc.nudge();
  await expect(pc.page.getByTestId('conflict-banner')).toBeVisible({ timeout: 10_000 });
  await pc.page.getByTestId('conflict-open').click();
  await pc.page.getByTestId('keep-current').click();
  await expect(pc.page.getByTestId('title')).toHaveText('PCで直した', { timeout: 10_000 });
  await expect(pc.page.getByTestId('conflict-banner')).toHaveCount(0);
  await ipad.nudge();
  await expect(ipad.page.getByTestId('conflict-banner')).toHaveCount(0, { timeout: 10_000 });
  await expect(ipad.page.getByTestId('title')).toHaveText('PCで直した');
  const rows = await cloud.query('select resolution from public.phrase_conflicts where phrase_id = $1', [id]);
  expect(rows.rows).toEqual([{ resolution: 'current' }]);
});

test('通信が切れているときは選べない（理由を出し、つながってから押せば選べる）', async ({ browser }) => {
  test.skip(test.info().project.name !== 'pc', '画面の大きさに関係しないので、PC幅の1回だけ');
  const { ipad } = await makeConflict(browser);
  await ipad.page.getByTestId('conflict-open').click({ timeout: 10_000 });
  await expect(ipad.page.getByTestId('keep-other')).toBeVisible();
  await ipad.cut();
  await ipad.page.getByTestId('keep-other').click();
  await expect(ipad.page.getByTestId('conflict-error')).toContainText('通信がつながっていないので、今は選べません', { timeout: 10_000 });
  await expect(ipad.page.getByTestId('screen-conflict')).toBeVisible();
  await ipad.reconnect();
  await ipad.page.getByTestId('keep-other').click();
  await expect(ipad.page.getByTestId('title')).toHaveText('iPadで直した', { timeout: 10_000 });
});

test('外からの変更：名前を打っている途中は書き換えず、打った名前は消えない（送ると競合になる）', async ({ browser }) => {
  test.skip(test.info().project.name !== 'pc', '画面の大きさに関係しないので、PC幅の1回だけ');
  const { pc, ipad } = await shared(browser, '打っている途中');
  // PCで名前を打ち始める
  await pc.page.getByTestId('title').click();
  await pc.page.getByTestId('title-input').fill('PCで打っている');
  // iPadで音を入れて送り、PCが取り込む
  await ipad.page.keyboard.press('g');
  await synced(ipad.page);
  await pc.nudge();
  await expect(pc.page.getByTestId('sync-status')).toHaveText('✓ 同期済み');
  await pc.page.waitForTimeout(800);
  await expect(pc.page.getByTestId('title-input')).toHaveValue('PCで打っている');
  await expect(notes(pc.page)).toHaveCount(0);
  // 打ち終わる：こちらの編集（名前）は残り、送ると競合になる（どちらも消えない）
  await pc.page.getByTestId('title-input').press('Enter');
  await expect(pc.page.getByTestId('conflict-banner')).toBeVisible({ timeout: 10_000 });
  await pc.page.getByTestId('conflict-open').click();
  await expect(pc.page.getByTestId('conflict-current')).toContainText('打っている途中');
  await expect(pc.page.getByTestId('conflict-other')).toContainText('PCで打っている');
});

test('外からの変更：未保存の編集がなければすぐ入れ替わる（選んだ音はそのまま）', async ({ browser }) => {
  test.skip(test.info().project.name !== 'pc', '画面の大きさに関係しないので、PC幅の1回だけ');
  const { pc, ipad } = await shared(browser, '入れ替わる');
  await ipad.page.keyboard.press('c');
  await synced(ipad.page);
  await pc.nudge();
  await expect(notes(pc.page)).toHaveCount(1, { timeout: 10_000 });
  await expect(pc.page.getByTestId('undo')).toBeDisabled();
  await expect(pc.page.getByTestId('conflict-banner')).toHaveCount(0);
});
