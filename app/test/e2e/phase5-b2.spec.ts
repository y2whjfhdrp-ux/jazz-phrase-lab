// Phase 5 B2：バックアップの残り（設計§7）。形式2のファイルに練習の記録と設定（既定の練習設定・音域・テーマ）が入る。
// 戻すと練習の記録はidで重ならないように足し、設定は「設定も戻す」を選んだときだけ書く（既定はオフ）。形式1のファイルも今までどおり戻せる。
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { demoRaw, demoScore } from '../../src/library/demo';
import { USER_DB } from './helpers';

const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/b2-${name}-${project}.png`, fullPage: true });

const pickFile = (page: Page, name: string, text: string) =>
  page.getByTestId('backup-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

async function exportFile(page: Page): Promise<any> {
  const wait = page.waitForEvent('download');
  await page.getByTestId('backup-export').click();
  const d = await wait;
  return JSON.parse(readFileSync((await d.path())!, 'utf8'));
}

/** 端末のDBの練習の記録のid */
const eventIds = (page: Page) =>
  page.evaluate(
    (name) =>
      new Promise<string[]>((ok, ng) => {
        const req = indexedDB.open(name);
        req.onerror = () => ng(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('practice_events').objectStore('practice_events').getAllKeys();
          get.onsuccess = () => {
            ok((get.result as string[]).sort());
            db.close();
          };
          get.onerror = () => ng(get.error);
        };
      }),
    USER_DB,
  );

const ev = (id: string, phraseId: string) => ({
  id,
  phraseId,
  startedAt: '2026-12-17T10:00:00.000Z',
  seconds: 42,
  kind: 'play',
  key: 0,
  bpm: 180,
  plays: 3,
  completed: true,
  device: '別の端末',
});

function fileText() {
  const { sync: _s, ...p } = demoRaw(0, [demoScore(1)]).raw;
  return JSON.stringify({
    format: 2,
    app: { name: 'jazz-phrase-lab', version: 'x', commit: 'x' },
    exportedAt: '2026-12-17T12:00:00.000Z',
    count: 1,
    phrases: [p],
    settings: { practiceDefaults: { bpm: 200, swing: 0.62, metronome: false, countIn: 1 }, range: { low: 45, high: 72 }, theme: 'dark' },
    practiceEvents: [ev('ev-1', p.id), ev('ev-2', p.id), { id: 'bad' }],
  });
}

test('形式2：記録の件数を出して足す。「設定も戻す」は既定でオフ、選ぶとテーマ・音域・既定の練習設定が変わる。2回目は二重にならない', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./#/settings');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  const text = fileText();

  // 1回目：設定は戻さない（チェックしないまま）
  await pickFile(page, 'jpl-backup-b2.json', text);
  await expect(page.getByTestId('plan-add')).toHaveText('足す：1件');
  await expect(page.getByTestId('plan-events')).toHaveText('練習の記録：足す2件・飛ばす（もうある）0件・戻さない（読めない）1件');
  await expect(page.getByTestId('backup-with-settings')).not.toBeChecked();
  await shot(page, 'plan', info.project.name);
  await page.getByTestId('backup-apply').click();
  await expect(page.getByTestId('backup-done')).toContainText('練習の記録：足した2件・飛ばした0件・戻さなかった1件');
  await expect(page.getByTestId('backup-done')).not.toContainText('設定を戻しました');
  expect(await eventIds(page)).toEqual(['ev-1', 'ev-2']);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');

  // 2回目：記録は全部「飛ばす」。フレーズも同じなので、設定を選ばなければ戻すものはない
  await pickFile(page, 'jpl-backup-b2.json', text);
  await expect(page.getByTestId('plan-events')).toContainText('足す0件・飛ばす（もうある）2件');
  await expect(page.getByTestId('backup-apply')).toBeDisabled();
  await page.getByTestId('backup-with-settings').check();
  await expect(page.getByTestId('backup-apply')).toHaveText(/設定を戻す/);
  await page.getByTestId('backup-apply').click();
  // 戻したフレーズはまだ送れていない（ログインの記録だけの端末）ので断る。設定も書かない
  await expect(page.getByTestId('backup-error')).toContainText('まだ送れていない変更が');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  expect(await eventIds(page)).toEqual(['ev-1', 'ev-2']);
  expect(errors).toEqual([]);
});

test('形式2：「設定も戻す」を選ぶと、テーマ・音域・既定の練習設定を書きかえる。書き出すと形式2に記録と設定が入る', async ({ page }, info) => {
  await page.goto('./#/settings');
  await pickFile(page, 'jpl-backup-b2.json', fileText());
  await page.getByTestId('backup-with-settings').check();
  await page.getByTestId('backup-apply').click();
  await expect(page.getByTestId('backup-done')).toContainText('設定を戻しました');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const stored = await page.evaluate(() => ({ range: localStorage.getItem('jpl.range.v1'), d: localStorage.getItem('jpl.practiceDefaults.v1') }));
  expect(JSON.parse(stored.range!)).toEqual({ low: 45, high: 72 });
  expect(JSON.parse(stored.d!)).toEqual({ bpm: 200, swing: 0.62, metronome: false, countIn: 1 });
  // 設定画面の欄も、読み込み直さずにすぐ新しい値になる
  await expect(page.getByTestId('defaults-bpm')).toHaveValue('200');
  await expect(page.getByTestId('range-low')).toHaveValue('45');
  await expect(page.getByTestId('range-high')).toHaveValue('72');
  await shot(page, 'done-settings', info.project.name);

  // 再読み込みしてもテーマ・音域はそのまま。設定画面の既定のBPMも変わっている
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const out = await exportFile(page);
  expect(out.format).toBe(2);
  expect(out.practiceEvents.map((e: { id: string }) => e.id).sort()).toEqual(['ev-1', 'ev-2']);
  expect(out.settings).toMatchObject({ range: { low: 45, high: 72 }, theme: 'dark', practiceDefaults: { bpm: 200, countIn: 1 } });
  expect(JSON.stringify(out.settings)).not.toMatch(/device|user|token|email/i);
});

test('形式1のファイル：今までどおり戻せる。記録の行と「設定も戻す」は出ない', async ({ page }) => {
  const { sync: _s, ...p } = demoRaw(0, [demoScore(1)]).raw;
  await page.goto('./#/settings');
  await pickFile(page, 'old.json', JSON.stringify({ format: 1, app: { name: 'jazz-phrase-lab' }, exportedAt: '2026-12-09T00:00:00.000Z', count: 1, phrases: [p] }));
  await expect(page.getByTestId('plan-add')).toHaveText('足す：1件');
  await expect(page.getByTestId('plan-events')).toHaveCount(0);
  await expect(page.getByTestId('plan-settings')).toHaveCount(0);
  await page.getByTestId('backup-apply').click();
  await expect(page.getByTestId('backup-done')).toHaveText('戻しました：足した1件・別名で足した0件・飛ばした0件');
});
