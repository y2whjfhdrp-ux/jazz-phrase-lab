// C2：AT-01「同じフレーズを3種類の入力方式で作り、中身のデータが一致する」のうち、PCキーと画面鍵盤の2つ（タッチはC1で足す）。
// 同じフレーズを別々のブラウザー（保存場所も別）で入れ、保存されたデータを比べる。
import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import { newPhrase } from './helpers';

async function open(page: Page) {
  await newPhrase(page);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  // PCでは画面鍵盤が最初は折りたたまれている（C3）。開いてから使う
  const toggle = page.getByTestId('piano-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
}

/** 保存されたフレーズの楽譜を読む（idは入れるたびに変わるので外す） */
async function savedScore(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  const score = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jpl-user-00000000-0000-4000-8000-00000000000a');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const all = await new Promise<{ score: unknown }[]>((ok, ng) => {
      const r = db.transaction('phrases').objectStore('phrases').getAll();
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    db.close();
    return all[0]!.score;
  });
  return JSON.parse(JSON.stringify(score, (k, v) => (k === 'id' || k === 'group' ? undefined : v)));
}

async function newPage(browser: Browser, info: TestInfo) {
  const context = await browser.newContext({ ...info.project.use, baseURL: 'http://localhost:4173' });
  return context.newPage();
}

// フレーズ：C4(4分) B3(4分) E4(付点8分) G4(16分) A4(16分) 休(16分) C5(2分・小節をまたいでタイ)
test('AT-01：PCキーと画面鍵盤で同じフレーズを入れると、保存されるデータが一致する', async ({ browser }, info) => {
  // 1) PCキーだけ（音名は直前の音に近いオクターブ）
  const keys = await newPage(browser, info);
  await open(keys);
  for (const k of ['c', 'b', '4', '.', 'e', '3', 'g', 'a', '0', '6', 'c']) await keys.keyboard.press(k);
  const byKeys = await savedScore(keys);

  // 2) 画面鍵盤（音価と付点はキー。iPadではタップ）
  const piano = await newPage(browser, info);
  await open(piano);
  const tap = (id: string) => (info.project.use.hasTouch ? piano.getByTestId(id).tap() : piano.getByTestId(id).click());
  await tap('piano-C4');
  await tap('piano-octave-down');
  await tap('piano-B3');
  for (const k of ['4', '.']) await piano.keyboard.press(k);
  await tap('piano-E4');
  await piano.keyboard.press('3');
  await tap('piano-G4');
  await tap('piano-A4');
  await tap('rest');
  await piano.keyboard.press('6');
  await tap('piano-octave-up');
  await tap('piano-C5');
  const byPiano = await savedScore(piano);

  expect(byPiano).toEqual(byKeys);
  // 念のため中身も確かめる（音の高さと長さ）
  const sounding = (byKeys.events as { pitch?: { step: string; alter: number; octave: number }; len: number; rest?: boolean }[])
    .filter((e) => !e.rest)
    .map((e) => `${e.pitch!.step}${e.pitch!.octave} ${e.len}`);
  expect(sounding).toEqual(['C4 960', 'B3 960', 'E4 720', 'G4 240', 'A4 240', 'C5 480', 'C5 1440']);
});

test('画面鍵盤の♯／♭切り替え：黒鍵の綴りが変わる', async ({ page }, info) => {
  await open(page);
  const tap = (id: string) => (info.project.use.hasTouch ? page.getByTestId(id).tap() : page.getByTestId(id).click());
  await tap('piano-F♯4');
  await tap('piano-spell-flat');
  await tap('piano-G♭4');
  const labels = await page
    .locator('[data-testid="score"] [data-note-id]:not([data-rest])')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  expect(labels).toEqual(['F♯4 960', 'G♭4 960']);
});

test('↑↓・Ctrl＋↓で直前の音が変わり、Backspaceで消える。J（A2がまだ）を押しても画面は壊れない', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const labels = () =>
    page.locator('[data-testid="score"] [data-note-id]:not([data-rest])').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  await page.keyboard.press('c');
  await page.keyboard.press('ArrowUp');
  expect(await labels()).toEqual(['C♯4 960']);
  await page.keyboard.press('Control+ArrowDown');
  expect(await labels()).toEqual(['C♯3 960']);
  for (const k of ['j', 'ArrowLeft', 'ArrowRight', 'Escape']) await page.keyboard.press(k);
  await page.keyboard.press('Backspace');
  expect(await labels()).toEqual([]);
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  expect(errors).toEqual([]);
});
