// A4 コードの入力欄。PCはキーボード（Ctrl＋K・スペース・Enter）、iPad幅は下のシートの記号ボタンで入れて、
// 楽譜に出ること・選択が元に戻ること・再読み込みしても残ることを確かめる。画面は test-results/screens に保存。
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
}
/** 画面の更新を1回待つ（カーソルを動かした直後は、コード欄が新しい位置を読み込むのが1拍遅れるため） */
const settle = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))));
const isPc = (info: TestInfo) => info.project.name === 'pc';
const shot = (page: Page, info: TestInfo, name: string) =>
  page.screenshot({ path: `test-results/screens/${name}-${info.project.name}.png`, fullPage: false });
/** 楽譜に描かれたコード（文字@位置の並び） */
const drawn = (page: Page) =>
  page
    .locator('[data-testid="score"] [data-chord-id]')
    .evaluateAll((ts) => ts.map((t) => t.getAttribute('data-text') ?? ''));
const savedChords = async (page: Page) => {
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jpl-user-00000000-0000-4000-8000-00000000000a');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const all = await new Promise<{ score: { chords: { at: number; kind: string }[] } }[]>((ok, ng) => {
      const r = db.transaction('phrases').objectStore('phrases').getAll();
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    db.close();
    return all[0]!.score.chords.map((c) => `${c.kind}@${c.at}`);
  });
};

test('A4（PC）：Ctrl＋Kで欄へ、スペースで次の拍、Enterで決めると音の入力に戻る。拍の途中にも置ける', async ({ page }, info) => {
  test.skip(!isPc(info), 'PCのキーボード操作');
  const errors = watchErrors(page);
  await open(page);
  // 8分で C D E → カーソルは 1拍目の裏の次（1440＝2拍目の裏）
  for (const k of ['4', 'c', 'd', 'e']) await page.keyboard.press(k);
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '1440');

  await page.keyboard.press('Control+k');
  const input = page.getByTestId('chord-input');
  await expect(input).toBeFocused();
  await expect(page.getByTestId('chord-where')).toContainText('1小節 2.5拍');
  await input.pressSequentially('G7b9');
  await expect(page.getByTestId('chord-where')).toContainText('→ G7(♭9)');
  await page.keyboard.press('Space');
  // 次の拍（3拍目）へ。欄は空になる
  await expect(page.getByTestId('chord-where')).toContainText('1小節 3拍');
  await expect(input).toHaveValue('');
  await input.pressSequentially('C△7/E');
  await page.keyboard.press('Enter');
  await expect(input).not.toBeFocused();
  await expect.poll(() => drawn(page)).toEqual(['G7(♭9)', 'C△7/E']);

  // 選択（入力カーソル）は元のまま。続けて音が打てる
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '1440');
  await page.keyboard.press('f');
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '1920');

  // 読めない文字は入らない
  await page.keyboard.press('Control+k');
  await input.fill('H7');
  await expect(page.getByTestId('chord-error')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await shot(page, info, 'a4-chords');

  expect(await savedChords(page)).toEqual(['dominant@1440', 'major-seventh@1920']);
  await page.reload();
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect.poll(() => drawn(page)).toEqual(['G7(♭9)', 'C△7/E']);
  expect(errors).toEqual([]);
});

test('A4（PC）：空のままEnterでその位置のコードを消す。同じ位置に打てば置き換える', async ({ page }, info) => {
  test.skip(!isPc(info), 'PCのキーボード操作');
  await open(page);
  for (const k of ['c', 'd']) await page.keyboard.press(k);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '0');
  await settle(page);
  const input = page.getByTestId('chord-input');
  await page.keyboard.press('Control+k');
  await input.fill('D-7');
  await page.keyboard.press('Enter');
  await expect.poll(() => drawn(page)).toEqual(['D-7']);
  // もう一度入ると、今のコードが欄に出ている
  await page.keyboard.press('Control+k');
  await expect(input).toHaveValue('D-7');
  await input.fill('Dm7b5');
  await page.keyboard.press('Enter');
  await expect.poll(() => drawn(page)).toEqual(['Dm7♭5']);
  await page.keyboard.press('Control+k');
  await input.fill('');
  await page.keyboard.press('Enter');
  await expect.poll(() => drawn(page)).toEqual([]);
});

test('A4（iPad幅）：音を選ぶと下のシートにコード欄。記号ボタンで入れても、シートは閉じない', async ({ page, browserName }, info) => {
  test.skip(isPc(info), 'iPadの下のシート');
  test.skip(browserName === 'webkit', 'Playwrightのデスクトップ版WebKitでは、押した瞬間の処理（pointerdownのpreventDefault）のあとタップのclickが届かない。実機のiPadではE1・E2で確認済み（E3でも見る）');
  const errors = watchErrors(page);
  await open(page);
  for (const k of ['c', 'd', 'e']) await page.keyboard.press(k);
  // ↑↓で直前の音（E4、3拍目）を選んだ状態にする（音高は元に戻る）
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowDown');
  const sheet = page.getByTestId('bottom-sheet');
  await expect(sheet).toBeVisible();
  // E1：下のシートは「音｜コード｜小節」の切り替え。コードの欄を開く
  await page.getByTestId('sheet-tab-chord').tap();
  await expect(page.getByTestId('chord-where')).toContainText('1小節 3拍');

  const input = page.getByTestId('chord-input');
  await input.tap();
  await input.fill('C');
  await sheet.getByRole('button', { name: '△', exact: true }).tap();
  await expect(input).toHaveValue('C△');
  await input.press('End');
  await page.keyboard.type('7');
  await page.getByTestId('chord-ok').tap();
  await expect.poll(() => drawn(page)).toEqual(['C△7']);
  await expect(sheet).toBeVisible();

  // 次の拍へ移って、候補ボタン（根音はそのまま種類だけ置き換え）
  await page.getByTestId('chord-next').tap();
  await expect(page.getByTestId('chord-where')).toContainText('1小節 4拍');
  await input.fill('D');
  await sheet.getByRole('button', { name: '-7', exact: true }).tap();
  await expect(input).toHaveValue('D-7');
  await page.getByTestId('chord-ok').tap();
  await expect.poll(() => drawn(page)).toEqual(['C△7', 'D-7']);
  await expect(sheet).toBeVisible();
  await shot(page, info, 'a4-sheet');
  expect(await savedChords(page)).toEqual(['major-seventh@1920', 'minor-seventh@2880']);
  expect(errors).toEqual([]);
});

test('E2：楽譜の上のコード名の△・♭・♯は図形で描き、ダークでも明るい色になる（iPadで記号が黒くなる対策）', async ({ page }, info) => {
  test.skip(!isPc(info), 'PCのキーボード操作（描き方は大きさによらない）');
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  await page.keyboard.press('c');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('cursor')).toHaveAttribute('data-at', '0');
  await settle(page);
  const input = page.getByTestId('chord-input');
  await page.keyboard.press('Control+k');
  await input.fill('Bb^7(#11)');
  await page.keyboard.press('Enter');
  await expect.poll(() => drawn(page)).toEqual(['B♭△7(♯11)']);
  const label = page.locator('[data-testid="score"] [data-chord-id]');
  // 文字の部分に記号は残っていない。記号は図形（path）で、色は親の<g>から受け継ぐ
  const texts = await label.locator('text').allTextContents();
  expect(texts.join('')).toBe('B7(11)');
  const symbols = await label.locator('path').evaluateAll((ps) => ps.map((p) => [p.getAttribute('data-symbol'), p.getAttribute('fill')]));
  expect(new Set(symbols.map((s) => s[0]))).toEqual(new Set(['♭', '△', '♯']));
  expect(symbols.every((s) => s[1] === null)).toBe(true);
  const fill = await label.evaluate((g) => getComputedStyle(g.querySelector('path')!).fill);
  expect(fill).not.toBe('rgb(0, 0, 0)');
  // ディミニッシュは○の図形
  await page.keyboard.press('ArrowRight');
  await settle(page);
  await page.keyboard.press('Control+k');
  await input.fill('Co7');
  await page.keyboard.press('Enter');
  await expect.poll(() => drawn(page)).toEqual(['B♭△7(♯11)', 'C°7']);
  await expect(page.locator('[data-testid="score"] [data-chord-id] path[data-symbol="°"]')).toHaveCount(1);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('[data-testid="score"]').screenshot({ path: `test-results/screens/e2-chord-symbols-dark.png` });
});
