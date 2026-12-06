// A5：区間の選択・コピー・貼り付け・区間の削除・Undo/Redo を、画面から通して確かめる（PC幅・iPad横・iPad縦）
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { newPhrase } from './helpers';

async function open(page: Page) {
  await newPhrase(page);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
}

/** 保存された楽譜の音（休符以外）を「C4@0」の形で読む */
async function savedNotes(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jpl-user-00000000-0000-4000-8000-00000000000a');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const all = await new Promise<{ score: { events: { at: number; pitch?: { step: string; octave: number } }[] } }[]>((ok, ng) => {
      const r = db.transaction('phrases').objectStore('phrases').getAll();
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    db.close();
    return all[0]!.score.events.filter((e) => e.pitch).map((e) => `${e.pitch!.step}${e.pitch!.octave}@${e.at}`);
  });
}

const press = (page: Page, info: TestInfo, id: string) =>
  info.project.use.hasTouch ? page.getByTestId(id).tap() : page.getByTestId(id).click();

test('区間を選んでコピー → 貼り付け → ↶で戻す → ↷でやり直す → 区間を消す', async ({ page }, info) => {
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  await open(page);
  await expect(page.getByTestId('undo')).toBeDisabled();
  for (const k of ['c', 'd']) await page.keyboard.press(k);
  await expect(page.getByTestId('undo')).toBeEnabled();

  // Shift＋←を2回：C4・D4の区間
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.getByTestId('mark-range').first()).toBeVisible();
  // 区間を選ぶと、右パネル（iPadは下のシート）に区間の操作が出る
  await expect(page.getByTestId('range-tools')).toBeVisible();
  await page.keyboard.press(`${mod}+c`);
  await expect(page.getByTestId('message')).toHaveText('コピーしました');

  // →で区間の後ろ（2小節目の頭）にカーソル → 貼り付け
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press(`${mod}+v`);
  expect(await savedNotes(page)).toEqual(['C4@0', 'D4@960', 'C4@3840', 'D4@4800']);

  await press(page, info, 'undo');
  expect(await savedNotes(page)).toEqual(['C4@0', 'D4@960']);
  await press(page, info, 'redo');
  expect(await savedNotes(page)).toEqual(['C4@0', 'D4@960', 'C4@3840', 'D4@4800']);

  // 貼った区間が選ばれている → 区間の操作の「区間を消す」
  await press(page, info, 'range-delete');
  expect(await savedNotes(page)).toEqual(['C4@0', 'D4@960']);
  // Ctrl＋Zでも戻る
  await page.keyboard.press(`${mod}+z`);
  expect(await savedNotes(page)).toEqual(['C4@0', 'D4@960', 'C4@3840', 'D4@4800']);
});
