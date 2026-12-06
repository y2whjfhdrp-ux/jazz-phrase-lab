// E1：入力ツールバーと記譜ボタン。キーを使わず、ボタン・画面鍵盤・楽譜のタップだけで入れられることを
// PC幅・iPad横・iPad縦で確かめ、iPad確認の前に画面を test-results/screens に保存する（ライト・ダーク）。
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { newPhrase } from './helpers';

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
  const toggle = page.getByTestId('piano-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
}
type Ev = { at: number; len: number; rest?: boolean; pitch?: { step: string; alter: number; octave: number }; tuplet?: unknown; tie?: { start: boolean }; artic?: string[]; graces?: unknown[] };
async function saved(page: Page): Promise<{ events: Ev[]; slurs: unknown[] }> {
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jpl-user-00000000-0000-4000-8000-00000000000a');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const all = await new Promise<{ score: { events: Ev[]; slurs: unknown[] } }[]>((ok, ng) => {
      const r = db.transaction('phrases').objectStore('phrases').getAll();
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    db.close();
    return all[0]!.score;
  });
}
const name = (e: Ev) => (e.pitch ? `${e.pitch.step}${['bb', 'b', '', '#', '##'][e.pitch.alter + 2]}${e.pitch.octave}` : 'r');
const tapper = (page: Page, info: TestInfo) => (id: string) =>
  info.project.use.hasTouch ? page.getByTestId(id).tap() : page.getByTestId(id).click();
/** 楽譜の音符（i番目の音符・休符の符頭）を指・マウスで押す */
async function tapNote(page: Page, info: TestInfo, i: number) {
  const box = (await page.locator('[data-testid="score"] [data-note-id] .vf-notehead').nth(i).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}
const shot = (page: Page, info: TestInfo, n: string) =>
  page.screenshot({ path: `test-results/screens/${n}-${info.project.name}.png`, fullPage: false });

test('E1：ボタンだけで 付点・休符・▲・♯・タイ・3連・削除・挿入 が使える', async ({ page }, info) => {
  const errors = watchErrors(page);
  await open(page);
  const tap = tapper(page, info);

  // C4（付点4分）→ 8分C4 → タイで1つに
  await tap('dot');
  await expect(page.getByTestId('dot')).toHaveAttribute('aria-pressed', 'true');
  await tap('piano-C4');
  await tap('dur-480');
  await expect(page.getByTestId('dot')).toHaveAttribute('aria-pressed', 'false');
  await tap('piano-C4');
  await tap('tie');
  let s = await saved(page);
  expect(s.events.filter((e) => !e.rest).map((e) => `${name(e)} ${e.len}`)).toEqual(['C4 1920']);

  // 休符（8分）、D4 → ▲ → ♭ で D♭4（▲はD♯4、♭ボタンで音名そのままD♭4）
  await tap('rest');
  await tap('piano-D4');
  await tap('shift-up');
  await tap('acc-flat');
  s = await saved(page);
  expect(s.events.filter((e) => !e.rest).map(name)).toEqual(['C4', 'Db4']);

  // ▲で D♭4（8分）を選んだ状態のまま 3連 → その8分が16分3連に分かれ、1つ目は D♭4 のまま
  await tap('triplet');
  s = await saved(page);
  const tup = s.events.filter((e) => e.tuplet);
  expect(tup.map((e) => [e.at, e.len])).toEqual([
    [2400, 160],
    [2560, 160],
    [2720, 160],
  ]);
  expect(name(tup[0]!)).toBe('Db4');

  // 挿入モードで最初の音を選んで削除すると後ろが詰まる
  await tap('tool-select');
  await tapNote(page, info, 0);
  await tap('mode-insert');
  await expect(page.getByTestId('mode-insert')).toHaveAttribute('aria-checked', 'true');
  await tap('delete');
  s = await saved(page);
  expect(s.events[0]).toMatchObject({ at: 0, rest: true });
  expect(s.events.find((e) => e.pitch)).toMatchObject({ pitch: { step: 'D', alter: -1 } });
  expect(errors).toEqual([]);
});

test('E1：音を選ぶと右パネル／下のシートに記譜ボタン（奏法・前打音・スラー）', async ({ page }, info) => {
  const errors = watchErrors(page);
  await open(page);
  const tap = tapper(page, info);
  for (const k of ['piano-E4', 'piano-G4', 'piano-A4']) await tap(k);

  // 選択の道具で1つ目の音を選ぶ
  await tap('tool-select');
  await tapNote(page, info, 0);
  const tools = page.getByTestId('note-tools');
  await expect(tools).toBeVisible();
  if (info.project.name === 'pc') await expect(page.getByTestId('side-panel')).toContainText('アクセント');
  else await expect(page.getByTestId('bottom-sheet')).toContainText('アクセント');

  await tap('artic-staccato');
  await tap('grace-add');
  await tap('slur');
  const s = await saved(page);
  expect(s.events[0]).toMatchObject({ artic: ['staccato'] });
  expect(s.events[0]!.graces).toHaveLength(1);
  expect(s.slurs).toHaveLength(1);
  // 描画：スタッカート・前打音・スラーが楽譜に出ている
  await expect(page.locator('[data-testid="score"] .vf-stavenote').first()).toBeVisible();
  await shot(page, info, 'e1-note-tools');
  expect(errors).toEqual([]);
});

test('E1：ツールバーのボタンは44px以上、画面は横にはみ出さない', async ({ page }) => {
  await open(page);
  const sizes = await page
    .getByTestId('toolbar')
    .locator('button')
    .evaluateAll((bs) => bs.map((b) => [b.textContent, b.getBoundingClientRect().width, b.getBoundingClientRect().height] as const));
  for (const [label, w, h] of sizes) {
    expect(w, `${label}の幅`).toBeGreaterThanOrEqual(44);
    expect(h, `${label}の高さ`).toBeGreaterThanOrEqual(44);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`E1：記譜の入った楽譜の画面（${scheme}）`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    const tap = tapper(page, info);
    // C4 E4 G4（8分3連）→ A4 タイ → A4、休符、2小節目へタイ
    await tap('dur-480');
    await tap('triplet');
    for (const k of ['piano-C4', 'piano-E4', 'piano-G4']) await tap(k);
    await tap('dur-960');
    await tap('piano-A4');
    await tap('dur-1920');
    await tap('piano-B4');
    await tap('dur-960');
    await tap('piano-C5');
    await tap('piano-C5');
    await tap('tie');
    await saved(page);
    // 前打音・スラーを付けて、最後の音を選んだ状態で撮る
    await tap('tool-select');
    await tapNote(page, info, 3);
    await tap('grace-add');
    await tap('artic-accent');
    await tapNote(page, info, 1);
    await tap('slur');
    await saved(page);
    await shot(page, info, `e1-score-${scheme}`);
  });
}

test('E1（iPad）：下のシートの「小節」に切り替えると、小節の追加ボタンがスクロールなしで画面の中にある', async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, 'iPadの下のシート');
  await open(page);
  const tap = tapper(page, info);
  await tap('tool-select');
  await tapNote(page, info, 0);
  await expect(page.getByTestId('bottom-sheet')).toBeVisible();
  // 最初は「音」の欄。コード・小節の欄は隠れている
  await expect(page.getByTestId('sheet-tab-note')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('note-tools')).toBeVisible();
  await expect(page.getByTestId('measure-add')).toBeHidden();
  await tap('sheet-tab-measure');
  const add = page.getByTestId('measure-add');
  await expect(add).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('note-tools')).toBeHidden();
  const before = await page.locator('[data-testid="score"] [data-measure]').count();
  await add.tap();
  await expect.poll(() => page.locator('[data-testid="score"] [data-measure]').count()).toBe(before + 1);
  // 閉じて開き直しても「小節」の欄のまま
  await tap('sheet-close');
  await tapNote(page, info, 0);
  await expect(page.getByTestId('sheet-tab-measure')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('measure-add')).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(300); // シートがせり出す動き（0.18秒）が終わってから撮る
  await shot(page, info, 'e1-sheet-measure');
  // コードの欄も画面の中
  await tap('sheet-tab-chord');
  await expect(page.getByTestId('chord-input')).toBeInViewport();
});

test('E1（iPad）：コードの根音ボタンで、根音を1タップで入れ替えられる', async ({ page, browserName }, info) => {
  test.skip(!info.project.use.hasTouch, 'iPadの下のシート');
  test.skip(browserName === 'webkit', 'Playwrightのデスクトップ版WebKitでは、押した瞬間の処理（pointerdownのpreventDefault）のあとタップのclickが届かない。実機のiPadではE1・E2で確認済み（E3でも見る）');
  await open(page);
  const tap = tapper(page, info);
  await tap('tool-select');
  await tapNote(page, info, 0);
  await tap('sheet-tab-chord');
  const input = page.getByTestId('chord-input');
  await tap('chord-root-D');
  await page.getByTestId('chord-tools').getByRole('button', { name: '-7', exact: true }).tap();
  await expect(input).toHaveValue('D-7');
  await tap('chord-root-E♭');
  await expect(input).toHaveValue('E♭-7');
  await expect(page.getByTestId('chord-root-B♭')).toBeInViewport();
  await page.waitForTimeout(300);
  await shot(page, info, 'e1-chord-roots');
});
