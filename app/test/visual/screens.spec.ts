// Phase 4 W0：いまの全画面の写真（直す前の記録。設計文書 phase4-design.md §6）。npm run shots で撮る。
// これはテストではなく写真の道具：見た目の良し悪しは判定せず、決まった場面を決まった名前で撮るだけ。
// 画面の操作は e2e（test/e2e/）と同じ部品の名前（data-testid）を使う。CIでは回さない。
// 競合の見比べだけは、偽のクラウド（手元のPostgreSQL、DATABASE_URL）が要る。無ければその1枚を飛ばす。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { SUPABASE } from '../../src/auth/config';
import { newPhrase } from '../e2e/helpers';

const FIXTURES = join(import.meta.dirname, '../../../poc-04/fixtures/musescore');
const touch = (info: TestInfo) => !!info.project.use.hasTouch;
const isPc = (info: TestInfo) => info.project.name.startsWith('pc-');
const press = (page: Page, info: TestInfo, testId: string) =>
  touch(info) ? page.getByTestId(testId).tap() : page.getByTestId(testId).click();

/** 見えている範囲だけ撮る（fullPage は撮る間だけ配置が変わるため。layout.spec.ts と同じ） */
async function shot(page: Page, info: TestInfo, name: string) {
  // 動き（点滅・切り替えの動き）を止め、文字の入力位置の点滅も隠す
  await page.screenshot({ path: `shots/${info.project.name}/${name}.png`, animations: 'disabled', caret: 'hide' });
}

const score = (page: Page) => page.locator('[data-testid="score"] svg');

/** 検証譜（POC-04のMuseScoreの譜例）を読み込んで編集画面を開く */
async function importScore(page: Page, file: string) {
  await page.goto('./');
  await expect(page.getByTestId('library-import')).toBeVisible();
  await page.getByTestId('library-import-file').setInputFiles({
    name: file,
    mimeType: 'application/octet-stream',
    buffer: readFileSync(join(FIXTURES, file)),
  });
  // 読まなかった記号があると知らせが出る。そのときは「開く」
  const notice = page.getByTestId('import-notice');
  await expect(notice.or(score(page))).toBeVisible({ timeout: 10_000 });
  if (await notice.isVisible()) await page.getByTestId('import-open').click();
  await expect(score(page)).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
}

async function toLibrary(page: Page) {
  await page.goto('./');
  await expect(page.getByTestId('library')).toBeVisible();
  // 読み込みが終わって一覧（または「まだありません」）が出てから数える（読み込み中に数えると0件で、プレビューを待たずに撮ってしまう）
  await expect(page.getByTestId('phrase-list').or(page.getByTestId('library-empty'))).toBeVisible();
  // 一覧のプレビュー（小さな楽譜）が描かれるまで待つ
  const previews = page.getByTestId('phrase-preview');
  const n = await previews.count();
  for (let i = 0; i < n; i++) await expect(previews.nth(i)).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
}

test('01 一覧（空）', async ({ page }, info) => {
  await toLibrary(page);
  await shot(page, info, '01-library-empty');
});

test('02 一覧（5件）と新しいフレーズ', async ({ page }, info) => {
  for (const f of ['X01.musicxml', 'X02.musicxml', 'X03.musicxml', 'X04.musicxml', 'X05.musicxml']) await importScore(page, f);
  await toLibrary(page);
  await shot(page, info, '02-library');
  await page.getByTestId('library-new').click();
  await expect(page.getByTestId('new-create')).toBeVisible();
  await shot(page, info, '03-library-new');
});

test('04 読み込みの知らせ', async ({ page }, info) => {
  await page.goto('./');
  await page.getByTestId('library-import-file').setInputFiles({
    name: 'X05.musicxml',
    mimeType: 'application/octet-stream',
    buffer: readFileSync(join(FIXTURES, 'X05.musicxml')),
  });
  await expect(page.getByTestId('import-notice')).toBeVisible();
  await shot(page, info, '04-import-notice');
});

test('05〜 編集タブ', async ({ page }, info) => {
  await importScore(page, 'X01.musicxml');
  await shot(page, info, '05-edit');

  // 区間を選んだところ（Shift＋→で3つ分。区間の帯）
  await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  await shot(page, info, '06-edit-range-selected');
  await page.keyboard.press('Escape');

  // 音を1つ選んだところ（選択の色・枠。PCは右のパネル、iPadは下のシート）。
  // 「選択」に切り替えて2つ目の音を押す（toolbar.spec.ts の tapNote と同じ。音は変えない）
  await press(page, info, 'tool-select');
  const head = (await page.locator('[data-testid="score"] [data-note-id]:not([data-rest]) .vf-notehead').nth(1).boundingBox())!;
  if (touch(info)) await page.touchscreen.tap(head.x + head.width / 2, head.y + head.height / 2);
  else await page.mouse.click(head.x + head.width / 2, head.y + head.height / 2);
  await expect(page.getByTestId('mark-item').first()).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await shot(page, info, '07-edit-note-selected');

  if (!isPc(info)) {
    await expect(page.getByTestId('bottom-sheet')).toBeVisible();
    await press(page, info, 'sheet-tab-chord');
    await shot(page, info, '08-edit-sheet-chord');
    await press(page, info, 'sheet-tab-measure');
    await shot(page, info, '09-edit-sheet-measure');
    await press(page, info, 'sheet-close');
    await expect(page.getByTestId('bottom-sheet')).toHaveCount(0);
  } else {
    await page.keyboard.press('Escape');
  }

  // 画面鍵盤（PCは最初は閉じている、iPadは最初から出ている）
  const piano = page.getByTestId('piano');
  if (!(await piano.isVisible())) await press(page, info, 'piano-toggle');
  await expect(piano).toBeVisible();
  await piano.scrollIntoViewIfNeeded();
  await shot(page, info, '10-edit-piano');
  await page.evaluate(() => window.scrollTo(0, 0));

  // 書き出しのメニュー
  await press(page, info, 'export');
  await expect(page.getByTestId('export-menu')).toBeVisible();
  await shot(page, info, '11-edit-export-menu');
  await page.keyboard.press('Escape');
  if (await page.getByTestId('export-menu').isVisible()) await press(page, info, 'export');

  // 情報パネル（名前・タグ・参考音源など）
  await page.getByTestId('info-open').first().click();
  await expect(page.getByTestId('info-panel')).toBeVisible();
  await shot(page, info, '12-edit-info');
});

test('13 練習タブ', async ({ page }, info) => {
  await importScore(page, 'X01.musicxml');
  await press(page, info, 'tab-practice');
  await expect(page.getByTestId('practice-play')).toBeVisible();
  await expect(page.locator('[data-testid="practice-score"] svg').or(score(page)).first()).toBeVisible();
  await shot(page, info, '13-practice');
});

test('14 ゴミ箱・15 設定', async ({ page }, info) => {
  await newPhrase(page);
  await toLibrary(page);
  const row = page.getByTestId('phrase-row').first();
  await row.getByTestId('phrase-delete').click();
  await row.getByTestId('phrase-delete-confirm').click();
  await page.getByTestId('library-trash').click();
  await expect(page.getByTestId('trash-row')).toHaveCount(1);
  await shot(page, info, '14-trash');
  await page.goto('./#/settings');
  await expect(page.getByTestId('screen-settings')).toBeVisible();
  await shot(page, info, '15-settings');
});

test('16 ログイン（一度もログインしていない端末）', async ({ browser }, info) => {
  const context = await browser.newContext({ ...info.project.use, baseURL: 'http://localhost:4173', storageState: undefined });
  // 本物のSupabaseへは問い合わせない（休止の確認などの通信は「つながらない」にする）
  await context.route(`${SUPABASE.url}/**`, (r) => r.abort('internetdisconnected'));
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.getByTestId('screen-login')).toBeVisible();
  await expect(page.getByTestId('login-google')).toBeVisible();
  await shot(page, info, '16-login');
  await context.close();
});

test('17〜18 競合の見比べ（偽のクラウドが要る）', async ({ browser }, info) => {
  test.skip(!process.env.DATABASE_URL, 'DATABASE_URL（手元のPostgreSQL）が無いので飛ばす');
  const { fakeCloud, signIn, U } = await import('../e2e/fake-cloud');
  const cloud = await fakeCloud(`shots_${info.project.name.replace(/-/g, '_')}_${info.workerIndex}`);
  const contexts: BrowserContext[] = [];
  try {
    const device = async (b: Browser) => {
      const context = await b.newContext({ ...info.project.use, baseURL: 'http://localhost:4173', storageState: undefined });
      contexts.push(context);
      await cloud.attach(context);
      await signIn(context, U.O);
      return { context, page: await context.newPage() };
    };
    const synced = (p: Page) => expect(p.getByTestId('sync-status')).toHaveText('✓ 同期済み', { timeout: 10_000 });
    const rename = async (p: Page, title: string) => {
      await p.getByTestId('title').click();
      await p.getByTestId('title-input').fill(title);
      await p.getByTestId('title-input').press('Enter');
    };
    // phase2-g2.spec.ts の makeConflict と同じ手順：両方で直して、通信の切れていたiPad役が後から送る
    const pc = await device(browser);
    const ipad = await device(browser);
    await pc.page.goto('./');
    await pc.page.getByTestId('library-new').click();
    await pc.page.getByTestId('new-title').fill('競合の元');
    await pc.page.getByTestId('new-create').click();
    await expect(score(pc.page)).toBeVisible();
    await synced(pc.page);
    await ipad.page.goto('./');
    await ipad.page.getByTestId('phrase-row').filter({ hasText: '競合の元' }).getByTestId('phrase-open').click({ timeout: 10_000 });
    await expect(score(ipad.page)).toBeVisible();
    await ipad.context.route(`${SUPABASE.url}/rest/**`, (r) => r.abort('internetdisconnected'));
    await pc.page.keyboard.press('d');
    await rename(pc.page, 'PCで直した');
    await synced(pc.page);
    await ipad.page.keyboard.press('c');
    await ipad.page.keyboard.press('e');
    await rename(ipad.page, 'iPadで直した');
    await expect(ipad.page.getByTestId('sync-status')).toContainText('↑ 送信待ち', { timeout: 10_000 });
    await ipad.context.unroute(`${SUPABASE.url}/rest/**`);
    await ipad.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(ipad.page.getByTestId('conflict-banner')).toBeVisible({ timeout: 10_000 });
    await shot(ipad.page, info, '17-conflict-banner');
    await ipad.page.getByTestId('conflict-open').click();
    await expect(ipad.page.locator('[data-testid="conflict-score-other"] svg')).toBeVisible();
    await shot(ipad.page, info, '18-conflict');
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    await cloud.close();
  }
});
