// Phase 2の受入（E3＋E4、受入表 docs/phase2-acceptance.md）。
// 作業ごとのテスト（phase2-*.spec.ts）でばらばらに確かめたことを、ふだんの使い方の順に1本で通す。
//   通し   … 読込→編集→情報・タグ→検索→書き出し→読み直して一致→もう1台に届く→ゴミ箱→戻す（AT-11・AT-13・AT-05）
//   AT-13 … 通信が切れたまま再読み込みしても、保存済みの編集は消えず、つながると送られる
//   速さ  … ?perf の数字で起動3秒・一覧2秒・検索0.5秒（NFR-P01〜03、5,000件）
// 2台（PC役・iPad役、同じ人）は偽のクラウド（手元のPostgreSQLの本番のSQL）につなぐ。G1・G2と同じ道具。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Download, type Page } from '@playwright/test';
import { SUPABASE } from '../../src/auth/config';
import { ABORTED_BY_RELOAD } from './helpers';
import { fakeCloud, signIn, U, type FakeCloud } from './fake-cloud';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const P4 = join(repo, 'poc-04/fixtures/musescore');

let cloud: FakeCloud;
const contexts: BrowserContext[] = [];
test.beforeAll(async ({}, info) => {
  cloud = await fakeCloud(`acc2_${info.project.name}_${info.workerIndex}`);
});
test.afterAll(async () => {
  await cloud?.close();
});
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  cloud.offline = false;
});

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // 通信を切ったときにブラウザーが出す「届かなかった」は、アプリの誤りではない
    if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text()) && !ABORTED_BY_RELOAD.test(m.text())) errors.push(m.text());
  });
  return errors;
}

async function device(browser: Browser) {
  const info = test.info();
  const context = await browser.newContext({ ...info.project.use, baseURL: 'http://localhost:4173', storageState: undefined });
  contexts.push(context);
  await cloud.attach(context);
  await signIn(context, U.O);
  const page = await context.newPage();
  const errors = watchErrors(page);
  const cut = () => context.route(`${SUPABASE.url}/rest/**`, (r) => r.abort('internetdisconnected'));
  const reconnect = () => context.unroute(`${SUPABASE.url}/rest/**`);
  const nudge = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
  return { context, page, errors, cut, reconnect, nudge };
}

const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace('#/phrase/', ''));
const score = (page: Page) => page.locator('[data-testid="score"] svg');
const labels = (page: Page) => page.locator('[data-testid="score"] [data-note-id]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const synced = (page: Page) => expect(page.getByTestId('sync-status')).toHaveText('✓ 同期済み', { timeout: 15_000 });
const rows = (page: Page) => page.getByTestId('phrase-row');

async function bytesOf(d: Download): Promise<Buffer> {
  const s = await d.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of s) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

async function importFile(page: Page, name: string, buffer: Buffer) {
  await page.goto('./');
  await page.getByTestId('library-import-file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  // 知らせ（読み込まなかった記号など）があれば「開く」、なければすぐ開く。
  // 編集画面を押すとiPadの大きさでは楽譜をタップしたことになり音が入るので、押すのは「開く」だけ
  await expect(page.getByTestId('import-open').or(page.getByTestId('edit-tab')).first()).toBeVisible();
  if (await page.getByTestId('import-open').isVisible()) await page.getByTestId('import-open').click();
  await expect(score(page)).toBeVisible();
}

test('通し：読込→編集→情報・タグ→検索→書き出し→読み直して一致→もう1台に届く→ゴミ箱→戻す', async ({ browser }, info) => {
  test.setTimeout(120_000);
  const pc = await device(browser);
  const ipad = await device(browser);

  // 1. MusicXMLを読み込む（AT-11）→ 先頭から2音を上書きする
  await importFile(pc.page, 'X04.musicxml', readFileSync(join(P4, 'X04.musicxml')));
  const id = idOf(pc.page);
  await expect(pc.page.getByTestId('title')).toHaveText('X04');
  await synced(pc.page);
  const before = await labels(pc.page);
  await pc.page.keyboard.press('c');
  await pc.page.keyboard.press('d');
  await expect.poll(() => labels(pc.page)).not.toEqual(before);
  await expect(pc.page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });

  // 2. 情報：タグを付ける（AT-05の検索の対象）
  await pc.page.getByTestId('info-open').first().click();
  await expect(pc.page.getByTestId('info-panel')).toBeVisible();
  const tags = pc.page.getByTestId('info-tags-input');
  await tags.fill('E3通し');
  await tags.press('Enter');
  await expect(pc.page.getByTestId('info-tags').getByTestId('chip')).toHaveText(['E3通し×']);
  await tags.press('Tab');
  await pc.page.getByTestId('info-open').first().click();
  await synced(pc.page);

  const edited = await labels(pc.page);
  // 3. 書き出し（.mxl）→ 読み込み直すと同じ楽譜（AT-11の往復）
  await pc.page.getByTestId('export').click();
  const wait = pc.page.waitForEvent('download');
  await pc.page.getByTestId('export-mxl').click();
  const file = await wait;
  const name = file.suggestedFilename();
  expect(name).toMatch(/^[A-Za-z0-9._-]+\.mxl$/);
  const bytes = await bytesOf(file);
  await importFile(pc.page, name, bytes);
  expect(await labels(pc.page)).toEqual(edited);
  await pc.page.goto('./');
  await expect(rows(pc.page)).toHaveCount(2);

  // 4. 検索：タグで1件に絞れる
  await pc.page.getByTestId('search-input').fill('E3通し');
  await expect(rows(pc.page)).toHaveCount(1);
  await expect(rows(pc.page).first()).toContainText('X04');
  await pc.page.getByTestId('search-clear').click();

  // 5. もう1台（iPad役）に、書き換えた音とタグが届く（AT-13）
  await ipad.page.goto('./');
  await expect(rows(ipad.page)).toHaveCount(2, { timeout: 15_000 });
  await ipad.page.getByTestId('search-input').fill('E3通し');
  await expect(rows(ipad.page)).toHaveCount(1);
  await rows(ipad.page).first().getByTestId('phrase-open').click();
  await expect(score(ipad.page)).toBeVisible();
  expect(idOf(ipad.page)).toBe(id);
  expect(await labels(ipad.page)).toEqual(edited);

  // 6. iPad役でゴミ箱へ → PC役の一覧から消える → PC役で戻す → iPad役に戻ってくる
  await ipad.page.goto('./');
  await ipad.page.getByTestId('search-clear').click();
  const target = ipad.page.locator(`[data-testid="phrase-row"][data-id="${id}"]`);
  await target.getByTestId('phrase-delete').click();
  await target.getByTestId('phrase-delete-confirm').click();
  await expect(rows(ipad.page)).toHaveCount(1);
  await expect.poll(async () => (await cloud.query('select deleted from public.phrases where id = $1', [id])).rows[0]?.deleted, { timeout: 15_000 }).toBe(true);
  await pc.page.goto('./');
  await pc.nudge();
  await expect(rows(pc.page)).toHaveCount(1, { timeout: 40_000 });
  await pc.page.getByTestId('library-trash').click();
  await pc.page.getByTestId('trash-row').first().getByTestId('trash-restore').click();
  await expect(pc.page.getByTestId('trash-empty')).toBeVisible();
  await expect.poll(async () => (await cloud.query('select deleted from public.phrases where id = $1', [id])).rows[0]?.deleted, { timeout: 15_000 }).toBe(false);
  await ipad.nudge();
  await expect(rows(ipad.page)).toHaveCount(2, { timeout: 40_000 });

  await pc.page.screenshot({ path: `test-results/screens/e3-flow-pc-${info.project.name}.png` });
  expect(pc.errors).toEqual([]);
  expect(ipad.errors).toEqual([]);
});

test('AT-13：通信が切れたまま再読み込みしても編集は残り、つながると送られて、もう1台に届く', async ({ browser }) => {
  test.skip(test.info().project.name !== 'pc', '画面の大きさに関係しないので、PC幅の1回だけ');
  const pc = await device(browser);
  await pc.page.goto('./');
  await pc.page.getByTestId('library-new').click();
  await pc.page.getByTestId('new-title').fill('AT13');
  await pc.page.getByTestId('new-create').click();
  await expect(score(pc.page)).toBeVisible();
  const id = idOf(pc.page);
  await synced(pc.page);

  cloud.offline = true;
  await pc.page.keyboard.press('e');
  await pc.page.keyboard.press('f');
  // 受入の基準は「保存済みと表示したもの」を失わないこと
  await expect(pc.page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  await expect(pc.page.getByTestId('sync-status')).toContainText('↑ 送信待ち', { timeout: 10_000 });
  const edited = await labels(pc.page);
  // 切れたまま読み込み直す（タブを閉じて開き直すのと同じ）
  await pc.page.reload();
  await expect(score(pc.page)).toBeVisible();
  expect(await labels(pc.page)).toEqual(edited);
  await expect(pc.page.getByTestId('sync-status')).toContainText('↑ 送信待ち', { timeout: 10_000 });
  expect((await cloud.query('select rev from public.phrases where id = $1', [id])).rows[0]).toMatchObject({ rev: 1 });

  cloud.offline = false;
  await pc.nudge();
  await synced(pc.page);
  expect(Number((await cloud.query('select rev from public.phrases where id = $1', [id])).rows[0]?.rev)).toBeGreaterThan(1);

  const ipad = await device(browser);
  await ipad.page.goto('./');
  await ipad.page.locator(`[data-testid="phrase-row"][data-id="${id}"]`).getByTestId('phrase-open').click({ timeout: 15_000 });
  await expect(score(ipad.page)).toBeVisible();
  await expect.poll(() => labels(ipad.page), { timeout: 15_000 }).toEqual(edited);
  expect(pc.errors).toEqual([]);
});

test('速さ（?perf、5,000件）：起動3秒・一覧2秒・検索0.5秒の数字が画面に出て、基準の内', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', 'WebKit（GitHubの仮想マシン）の速さはiPadの速さの目安にならない');
  test.setTimeout(120_000);
  // 5,000件の試験データを作る（1回目）→ 作り終えてから開き直して測る
  await page.goto('./?demo=5000');
  await expect(page.getByTestId('phrase-list')).toHaveAttribute('data-count', '5000', { timeout: 60_000 });
  await page.goto('about:blank');
  await page.goto('./?demo=5000&perf');
  await expect(page.getByTestId('phrase-list')).toHaveAttribute('data-count', '5000', { timeout: 30_000 });
  const meter = page.getByTestId('perf-meter');
  await expect(meter.getByTestId('perf-startup')).toBeVisible();
  await expect(meter.getByTestId('perf-list')).toBeVisible();

  await page.getByTestId('search-input').pressSequentially('Dm7', { delay: 50 });
  await expect(meter.getByTestId('perf-search')).toBeVisible();
  const s = await page.evaluate(() => (window as unknown as { __jplPerf: { startup: number[]; list: number[]; search: number[] } }).__jplPerf);
  console.log(`[${info.project.name}] 起動 ${Math.round(s.startup[0]!)}ms・一覧 ${Math.round(Math.max(...s.list))}ms・検索 最大 ${Math.round(Math.max(...s.search))}ms（${s.search.length}回）`);
  expect(s.startup).toHaveLength(1);
  expect(s.startup[0]!).toBeLessThan(3000);
  expect(Math.max(...s.list)).toBeLessThan(2000);
  expect(s.search.length).toBeGreaterThanOrEqual(1);
  expect(Math.max(...s.search)).toBeLessThan(500);
  await page.screenshot({ path: `test-results/screens/e3-perf-${info.project.name}.png` });
});

test('画面の写真（ダーク・端末に合わせる）：一覧・情報・書き出し・ゴミ箱・設定。横にはみ出さない', async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const errors = watchErrors(page);
  const shot = (name: string) => page.screenshot({ path: `test-results/screens/e3-dark-${name}-${info.project.name}.png` });
  const noOverflow = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await importFile(page, 'X04.musicxml', readFileSync(join(P4, 'X04.musicxml')));
  await page.getByTestId('info-open').first().click();
  await page.getByTestId('info-tags-input').fill('ii-V');
  await page.getByTestId('info-tags-input').press('Enter');
  await shot('info');
  await noOverflow();
  await page.getByTestId('info-open').first().click();
  await page.getByTestId('export').click();
  await expect(page.getByTestId('export-menu')).toBeVisible();
  await shot('export');
  await page.getByTestId('export').click();
  await page.goto('./');
  await expect(rows(page)).toHaveCount(1);
  await shot('library');
  await noOverflow();
  await rows(page).first().getByTestId('phrase-delete').click();
  await rows(page).first().getByTestId('phrase-delete-confirm').click();
  await page.getByTestId('library-trash').click();
  await expect(page.getByTestId('trash-row')).toHaveCount(1);
  await shot('trash');
  await noOverflow();
  await page.getByTestId('back').click();
  await page.getByTestId('library-settings').click();
  await expect(page.getByTestId('theme-system')).toHaveAttribute('aria-checked', 'true');
  await shot('settings');
  await noOverflow();
  expect(errors).toEqual([]);
});
