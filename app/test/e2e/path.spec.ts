// S2 最小の一本道：入力 → 表示 → 保存 → 再読み込み → 再生。PC幅・iPad横・iPad縦の3つで回す。
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { newPhrase } from './helpers';

const notes = (page: Page) => page.locator('[data-testid="score"] [data-note-id]:not([data-rest])');
const labels = (page: Page) => notes(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function open(page: Page) {
  await newPhrase(page);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
}

test('PCキーでC・D・Eを入れる → 描かれる → 自動保存 → 再読み込みしても同じ', async ({ page }, info) => {
  const errors = watchErrors(page);
  await open(page);
  await expect(notes(page)).toHaveCount(0);
  for (const k of ['c', 'd', 'e']) await page.keyboard.press(k);

  expect(await labels(page)).toEqual(['C4 960', 'D4 960', 'E4 960']);
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '2880');
  await expect(page.getByTestId('save-status')).toHaveText('○ 未保存');
  // 編集が止まって2秒で自動保存
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  await page.screenshot({ path: `test-results/screens/path-${info.project.name}.png` });

  await page.reload();
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  expect(await labels(page)).toEqual(['C4 960', 'D4 960', 'E4 960']);
  expect(errors).toEqual([]);
});

test('音価キーと小節線をまたぐ音：2分のFはタイで2つに分かれる', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  for (const k of ['c', 'd', 'e', '6', 'f']) await page.keyboard.press(k);
  expect(await labels(page)).toEqual(['C4 960', 'D4 960', 'E4 960', 'F4 960', 'F4 960']);
  await expect(page.locator('[data-testid="score"] .vf-stavetie')).toHaveCount(1);
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '4800');
  // 0で休符（カーソルだけ進み、音は増えない）
  await page.keyboard.press('0');
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '6720');
  expect(await labels(page)).toHaveLength(5);
  expect(errors).toEqual([]);
});

test('画面鍵盤（iPadではタップ）で入れられる。白鍵はハ長調なので♮', async ({ page }, info) => {
  await open(page);
  const tap = async (id: string) => (info.project.use.hasTouch ? page.getByTestId(id).tap() : page.getByTestId(id).click());
  // PCでは画面鍵盤が最初は折りたたまれている（C3）
  if (!info.project.use.hasTouch) await page.getByTestId('piano-toggle').click();
  await tap('piano-G4');
  await tap('piano-A4');
  await tap('rest');
  await tap('piano-F4');
  expect(await labels(page)).toEqual(['G4 960', 'A4 960', 'F4 960']);
});

test('再生：音源22個を読み、再生位置の線が動き、停止で消える', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音源の再生が動かない。再生はChromiumと実機のiPadで確かめる');
  const errors = watchErrors(page);
  await open(page);
  for (const k of ['c', 'd', 'e', 'f', 'g']) await page.keyboard.press(k);
  const samples: string[] = [];
  page.on('response', (r) => {
    if (/\/samples\/\w+\.mp3$/.test(r.url()) && r.ok()) samples.push(r.url());
  });
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveText('■ 停止');
  await expect(page.getByTestId('playhead')).toBeVisible({ timeout: 10000 });
  expect(samples).toHaveLength(22);
  await expect(page.getByTestId('message')).toHaveCount(0);
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveText('▶ 再生');
  await expect(page.getByTestId('playhead')).toBeHidden();
  // 2回目（音源は読み直さない）。最後まで鳴ると自動で止まる
  await page.getByTestId('play').click();
  await expect(page.getByTestId('playhead')).toBeVisible();
  await expect(page.getByTestId('play')).toHaveText('▶ 再生', { timeout: 15000 });
  expect(samples).toHaveLength(22);
  expect(errors).toEqual([]);
});

// POC-04の譜例（MuseScoreから読んだ38小節）がエラーなく描けること。保存データとして入れて開く
for (const name of ['X01', 'X02', 'X03', 'X04', 'X05']) {
  test(`譜例${name}を開いて描ける（保存データの読み込みと検査も通る）`, async ({ page }, info) => {
    const errors = watchErrors(page);
    const score = JSON.parse(readFileSync(new URL(`../fixtures/scores/${name}.json`, import.meta.url), 'utf8'));
    await open(page);
    await page.evaluate(
      async ({ name, score }) => {
        const db = await new Promise<IDBDatabase>((ok, ng) => {
          const r = indexedDB.open('jpl-user-00000000-0000-4000-8000-00000000000a');
          r.onsuccess = () => ok(r.result);
          r.onerror = () => ng(r.error);
        });
        await new Promise<void>((ok, ng) => {
          const tx = db.transaction('phrases', 'readwrite');
          tx.objectStore('phrases').put({
            id: name, title: name, score, createdAt: '2026-12-04T00:00:00.000Z', updatedAt: '2099-01-01T00:00:00.000Z',
          });
          tx.oncomplete = () => ok();
          tx.onerror = () => ng(tx.error);
        });
        db.close();
      },
      { name, score },
    );
    // D1：URLの#でそのフレーズを開く
    await page.goto(`./#/phrase/${name}`);
    await page.reload();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    // 音符と前打音（B1から前打音も描き、正本のidを付ける）
    const events = score.events as { rest?: boolean; graces?: unknown[] }[];
    const pitched = events.filter((e) => !e.rest).length + events.reduce((v, e) => v + (e.graces?.length ?? 0), 0);
    await expect(notes(page)).toHaveCount(pitched);
    await page.screenshot({ path: `test-results/screens/${name}-${info.project.name}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}
