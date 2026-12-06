// C1：AT-01「同じフレーズを3種類の入力方式で作り、中身のデータが一致する」のタッチ分。
// C2（input.spec.ts）のPCキー・画面鍵盤と同じフレーズを、本物の編集タブで五線をタッチして入れ、保存データを比べる。
// 入れ方は人と同じ：指を置いて拡大鏡の音名・小節・拍を見て、長押しの調整で目標に合わせてから離す。
import { expect, test, type Browser, type CDPSession, type Page, type TestInfo } from '@playwright/test';
import { newPhrase } from './helpers';

test.beforeEach(({}, info) => {
  test.skip(!info.project.use.hasTouch, 'タッチの確認はiPadの画面（横・縦）で回す');
});

async function open(page: Page) {
  await newPhrase(page);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
}

/** 保存されたフレーズの楽譜を読む（idは入れるたびに変わるので外す）。input.spec.ts と同じ */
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

const STEPS = 'CDEFGAB';
/** 「B♭3」→ 白鍵の番号（C0が0） */
const diatonic = (name: string) => Number(name.at(-1)) * 7 + STEPS.indexOf(name[0]!);
/** 「2小節 1.25拍」→ Tick（4/4、弱起なし） */
const whereTick = (where: string) => {
  const m = /(\d+)小節 ([\d.]+)拍/.exec(where);
  return m ? (Number(m[1]) - 1) * 3840 + Math.round((Number(m[2]) - 1) * 960) : NaN;
};

/** 指を置き、拡大鏡を見ながら長押しの調整で目標（音名・Tick）に合わせて離す */
async function touchNote(page: Page, cdp: CDPSession, name: string, at: number) {
  const touch = (type: string, pts: [number, number][]) =>
    cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: pts.map(([x, y]) => ({ x, y })) });
  const measure = Math.floor(at / 3840);
  const box = (await page.locator(`[data-testid="score"] [data-measure="${measure}"]`).boundingBox())!;
  let x = box.x + box.width * 0.5;
  let y = box.y + box.height * 0.5;
  await touch('touchStart', [[x, y]]);
  await page.waitForTimeout(350); // 0.25秒を過ぎて調整モード
  const loupe = page.getByTestId('touch-loupe');
  await expect(loupe).toHaveClass(/adjusting/);
  for (let i = 0; i < 40; i++) {
    const now = (await page.getByTestId('touch-loupe-name').textContent())!;
    const where = (await page.getByTestId('touch-loupe-where').textContent())!;
    const dy = diatonic(now) - diatonic(name); // 下へ動かすと低くなる
    const dt = at - whereTick(where);
    if (dy === 0 && dt === 0) break;
    if (dy !== 0) y += Math.sign(dy) * 15;
    else x += Math.sign(dt) * 30;
    await touch('touchMove', [[x, y]]);
    await page.waitForTimeout(20);
  }
  await expect(page.getByTestId('touch-loupe-name')).toHaveText(name);
  await touch('touchEnd', []);
  await expect(loupe).toBeHidden();
}

// フレーズ（input.spec.ts と同じ）：C4(4分) B3(4分) E4(付点8分) G4(16分) A4(16分) 休(16分) C5(2分・小節をまたいでタイ)
test('AT-01：タッチで入れたフレーズが、PCキーで入れたものと同じデータになる', async ({ browser }, info) => {
  const keys = await newPage(browser, info);
  await open(keys);
  for (const k of ['c', 'b', '4', '.', 'e', '3', 'g', 'a', '0', '6', 'c']) await keys.keyboard.press(k);
  const byKeys = await savedScore(keys);

  const page = await newPage(browser, info);
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  // 音価は画面のボタン・キー（タッチの範囲は五線への入力）。付点は . キー
  await touchNote(page, cdp, 'C4', 0);
  await touchNote(page, cdp, 'B3', 960);
  for (const k of ['4', '.']) await page.keyboard.press(k);
  await touchNote(page, cdp, 'E4', 1920);
  await page.keyboard.press('3');
  await touchNote(page, cdp, 'G4', 2640);
  await touchNote(page, cdp, 'A4', 2880);
  await page.getByTestId('rest').tap();
  await page.keyboard.press('6');
  await touchNote(page, cdp, 'C5', 3360);
  const byTouch = await savedScore(page);

  expect(byTouch).toEqual(byKeys);
});
