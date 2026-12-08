// Phase 3 K1：バックアップ・復元（最小版、設計§5）。
// - ログインして同期している端末で：書き出す→（ファイルの中を直す）→戻す。足す・飛ばす・別名で足すが件数どおりに起き、クラウドにも届く
// - ログインの記録だけある端末で：壊れたファイル・新しい形のファイルは何も変えずに理由を出す。5,000件の戻し・書き出しの時間（PC幅だけ）。
//   戻したフレーズが送れていない間は、次の戻しを断る（判断点1）
import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { demoRaw, demoScore } from '../../src/library/demo';
import { fakeCloud, signIn, U, type FakeCloud } from './fake-cloud';

const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/k1-${name}-${project}.png`, fullPage: true });

async function exportFile(page: Page): Promise<{ name: string; json: any; text: string }> {
  const wait = page.waitForEvent('download');
  await page.getByTestId('backup-export').click();
  const d = await wait;
  const text = readFileSync((await d.path())!, 'utf8');
  return { name: d.suggestedFilename(), json: JSON.parse(text), text };
}
const pickFile = (page: Page, name: string, text: string) =>
  page.getByTestId('backup-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

test.describe('同期している端末で', () => {
  let cloud: FakeCloud;
  const contexts: BrowserContext[] = [];
  test.beforeAll(async ({}, info) => {
    cloud = await fakeCloud(`k1_${info.project.name}_${info.workerIndex}`);
  });
  test.afterAll(async () => {
    await cloud?.close();
  });
  test.afterEach(async () => {
    await Promise.all(contexts.splice(0).map((c) => c.close()));
  });
  async function device(browser: Browser, user = U.O) {
    const info = test.info();
    const context = await browser.newContext({ ...info.project.use, baseURL: 'http://localhost:4173', storageState: undefined });
    contexts.push(context);
    await cloud.attach(context);
    await signIn(context, user);
    return context.newPage();
  }
  async function newPhrase(page: Page, title: string) {
    await page.goto('./');
    await page.getByTestId('library-new').click();
    await page.getByTestId('new-title').fill(title);
    await page.getByTestId('new-create').click();
    await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
    await page.keyboard.press('c');
    await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
    return decodeURIComponent(new URL(page.url()).hash.replace('#/phrase/', ''));
  }

  test('書き出す→戻す：ないものは足す・同じものは飛ばす・中身が違えば「（復元）」で足す。戻した分も同期される', async ({ browser }, info) => {
    const errors: string[] = [];
    const page = await device(browser);
    page.on('pageerror', (e) => errors.push(e.message));
    const a = await newPhrase(page, 'K1-A');
    const b = await newPhrase(page, 'K1-B');
    await page.goto('./#/settings');
    await expect(page.getByTestId('settings-backup')).toBeVisible();
    await expect(page.getByTestId('backup-last')).toHaveText('まだ書き出していません');

    const out = await exportFile(page);
    expect(out.name).toMatch(/^jpl-backup-\d{8}-\d{4}\.json$/);
    expect(out.json).toMatchObject({ format: 1, app: { name: 'jazz-phrase-lab' }, count: 2 });
    expect(out.json.phrases.map((p: any) => p.id).sort()).toEqual([a, b].sort());
    expect(out.text).not.toContain('"sync"');
    await expect(page.getByTestId('backup-last')).toContainText('最後に書き出した日：');
    await expect(page.getByTestId('backup-export-note')).toContainText('ダウンロードしました');

    // ファイルの中：A は昔の名前（中身が違う）、B はそのまま、C は端末にないフレーズ
    const file = structuredClone(out.json);
    file.phrases.find((p: any) => p.id === a).title = 'K1-A 昔';
    const c = structuredClone(file.phrases.find((p: any) => p.id === b));
    c.id = crypto.randomUUID();
    c.title = 'K1-C';
    file.phrases.push(c);
    file.count = 3;
    await pickFile(page, out.name, JSON.stringify(file));
    await expect(page.getByTestId('plan-add')).toHaveText('足す：1件');
    await expect(page.getByTestId('plan-skip')).toContainText('1件');
    await expect(page.getByTestId('plan-rename')).toContainText('1件');
    await shot(page, 'plan', info.project.name);
    await page.getByTestId('backup-apply').click();
    await expect(page.getByTestId('backup-done')).toHaveText('戻しました：足した1件・別名で足した1件・飛ばした1件');

    // 一覧：A はそのまま、「K1-A 昔（復元）」と「K1-C」が増える。全部クラウドに届く
    await page.getByTestId('back').click();
    await expect(page.getByTestId('library')).toBeVisible();
    for (const t of ['K1-A', 'K1-B', 'K1-A 昔（復元）', 'K1-C']) await expect(page.getByText(t, { exact: true })).toBeVisible();
    await expect
      .poll(async () => (await cloud.query("select title from public.phrases where title like 'K1-%' order by title")).rows.map((r) => r.title), { timeout: 10_000 })
      .toEqual(['K1-A', 'K1-A 昔（復元）', 'K1-B', 'K1-C']);
    await expect(page.getByTestId('phrase-sync').filter({ hasText: '送信待ち' })).toHaveCount(0, { timeout: 10_000 });
    expect(errors).toEqual([]);
  });
});

test.describe('ログインの記録だけある端末で（クラウドには送らない）', () => {
  test('壊れたファイル・別のファイル・新しい形のファイルは、何も変えずに理由を出す', async ({ page }) => {
    await page.goto('./#/settings');
    await pickFile(page, 'x.json', '<?xml version="1.0"?><score-partwise/>');
    await expect(page.getByTestId('backup-error')).toContainText('バックアップではありません');
    await pickFile(page, 'x.json', '{"hello":1}');
    await expect(page.getByTestId('backup-error')).toContainText('Jazz Phrase Labのバックアップではありません');
    await pickFile(page, 'x.json', JSON.stringify({ format: 99, app: { name: 'jazz-phrase-lab' }, phrases: [] }));
    await expect(page.getByTestId('backup-error')).toContainText('アプリを更新してから');
    await expect(page.getByTestId('backup-plan')).toHaveCount(0);
    await page.getByTestId('back').click();
    await expect(page.getByTestId('library')).toBeVisible();
    await expect(page.getByTestId('phrase-row')).toHaveCount(0);
  });

  test('5,000件：戻す・書き出すの時間。読めない1件・新しい形の1件は戻さない。送れていない間は次の戻しを断る', async ({ page }, info) => {
    test.skip(info.project.name !== 'pc', '時間を測るのはPC幅の1回だけ');
    test.setTimeout(120_000);
    const scores = Array.from({ length: 16 }, (_, k) => demoScore(k + 1));
    const phrases = Array.from({ length: 5000 }, (_, i) => {
      const { sync: _s, ...p } = demoRaw(i, scores).raw;
      return p;
    });
    phrases[10] = { ...phrases[10]!, score: { broken: true } } as never;
    phrases[20] = { ...phrases[20]!, schema: 99 } as never;
    const text = JSON.stringify({ format: 1, app: { name: 'jazz-phrase-lab', version: 'x', commit: 'x' }, exportedAt: new Date().toISOString(), count: 5000, phrases });

    await page.goto('./#/settings');
    let t0 = Date.now();
    await pickFile(page, 'jpl-backup-5000.json', text);
    await expect(page.getByTestId('plan-add')).toHaveText('足す：4998件', { timeout: 30_000 });
    const planMs = Date.now() - t0;
    await expect(page.getByTestId('plan-broken')).toContainText('1件');
    await expect(page.getByTestId('plan-too-new')).toContainText('1件');
    t0 = Date.now();
    await page.getByTestId('backup-apply').click();
    await expect(page.getByTestId('backup-done')).toContainText('足した4998件', { timeout: 60_000 });
    const restoreMs = Date.now() - t0;
    await shot(page, 'done-5000', info.project.name);

    t0 = Date.now();
    const out = await exportFile(page);
    const exportMs = Date.now() - t0;
    expect(out.json.count).toBe(4998);
    console.log(`K1 5,000件：読んで数える ${planMs}ms・戻す ${restoreMs}ms・書き出す ${exportMs}ms（${(out.text.length / 1e6).toFixed(1)}MB）`);
    expect(restoreMs).toBeLessThan(30_000);
    expect(exportMs).toBeLessThan(15_000);

    // 戻した分はまだクラウドに送れていない（この端末はログインの記録だけ）：次の戻しは断る
    await pickFile(page, 'jpl-backup-5000.json', text);
    await expect(page.getByTestId('plan-skip')).toContainText('4998件', { timeout: 30_000 });
    await expect(page.getByTestId('backup-apply')).toBeDisabled();
    const small = JSON.stringify({ format: 1, app: { name: 'jazz-phrase-lab' }, exportedAt: new Date().toISOString(), count: 1, phrases: [{ ...phrases[0], id: 'one-more' }] });
    await pickFile(page, 'one.json', small);
    await expect(page.getByTestId('plan-add')).toHaveText('足す：1件');
    await page.getByTestId('backup-apply').click();
    await expect(page.getByTestId('backup-error')).toContainText('まだ送れていない変更が');
    await expect(page.getByTestId('backup-done')).toHaveCount(0);
  });
});

test('iPadの共有シート：用意ができたら「ファイルに保存」をもう一度押して開く（押した流れの中で開く決まり）', async ({ page }, info) => {
  test.skip(info.project.name !== 'ipad-portrait', '共有シートのまねはiPad縦の1回だけ');
  // 指で操作する画面で、ファイルの共有ができる端末のまね。共有した中身を覚えておく
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => (q === '(pointer: coarse)' ? ({ matches: true } as MediaQueryList) : real(q));
    (window as any).__shared = [];
    navigator.canShare = () => true;
    navigator.share = async (d?: ShareData) => {
      for (const f of d?.files ?? []) (window as any).__shared.push({ name: f.name, text: await f.text() });
    };
  });
  await page.goto('./#/settings');
  await page.getByTestId('backup-export').click();
  const save = page.getByTestId('backup-save');
  await expect(save).toContainText(/ファイルに保存（jpl-backup-\d{8}-\d{4}\.json）/);
  await expect(page.getByTestId('backup-last')).toHaveText('まだ書き出していません');
  await save.click();
  await expect(page.getByTestId('backup-export-note')).toHaveText('書き出しました');
  await expect(page.getByTestId('backup-save')).toHaveCount(0);
  await expect(page.getByTestId('backup-last')).toContainText('最後に書き出した日：');
  const shared = await page.evaluate(() => (window as any).__shared as { name: string; text: string }[]);
  expect(shared).toHaveLength(1);
  expect(JSON.parse(shared[0]!.text)).toMatchObject({ format: 1, count: 0, phrases: [] });
});
