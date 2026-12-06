// X2 MusicXML書き出し：フレーズ画面の「書き出し」→ 形式を選ぶ → ファイルが出てくる。
// PC幅・iPad横・iPad縦（とCIのWebKit）で確かめる。iPadの共有シートは実機（E3）で見るので、ここでは「共有シートに渡すファイル」を確かめる。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Download, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { newPhrase } from './helpers';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const P4 = join(repo, 'poc-04/fixtures/musescore');
const P5 = join(repo, 'poc-05/fixtures/musescore');
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/x2-${name}-${project}.png` });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}
async function bytesOf(d: Download): Promise<Buffer> {
  const s = await d.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of s) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}
async function exportAs(page: Page, format: 'mxl' | 'musicxml') {
  await page.getByTestId('export').click();
  await expect(page.getByTestId('export-menu')).toBeVisible();
  const wait = page.waitForEvent('download');
  await page.getByTestId(`export-${format}`).click();
  const d = await wait;
  await expect(page.getByTestId('export-menu')).toHaveCount(0);
  return { name: d.suggestedFilename(), bytes: await bytesOf(d) };
}
async function importFile(page: Page, name: string, buffer: Buffer) {
  await page.goto('./');
  await page.getByTestId('library-import-file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
}

test('新しいフレーズ：保存前に入れた音も .musicxml に入る。日本語の名前は英数字のファイル名', async ({ page }, info) => {
  const errors = watchErrors(page);
  await newPhrase(page);
  await page.keyboard.press('c');
  await page.getByTestId('export').click();
  await expect(page.getByTestId('export-menu')).toBeVisible();
  await shot(page, 'menu', info.project.name);
  await page.getByTestId('export').click();
  const f = await exportAs(page, 'musicxml');
  expect(f.name).toMatch(/^phrase-\d{8}-\d{4}\.musicxml$/);
  const xml = f.bytes.toString('utf8');
  expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"')).toBe(true);
  expect(xml).toContain('<step>C</step>');
  expect(xml).toMatch(/<part-name\/>|<part-name><\/part-name>/);
  expect(errors).toEqual([]);
});

test('移調楽器（アルトサックス）を取り込んだフレーズ：.mxl は実音・パート名に (in C)、名前は英数字', async ({ page }) => {
  await importFile(page, 'T02.musicxml', readFileSync(join(P5, 'T02.musicxml')));
  await page.getByTestId('import-open').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  const title = (await page.getByTestId('title').textContent())!.trim();
  const f = await exportAs(page, 'mxl');
  expect(f.name).toBe(/^[\x20-\x7e]+$/.test(title) ? `${title.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')}.mxl` : expect.stringMatching(/^phrase-/));
  const files = unzipSync(new Uint8Array(f.bytes));
  expect(Object.keys(files)[0]).toBe('mimetype');
  const inner = Object.keys(files).find((k) => k.endsWith('.musicxml'))!;
  const xml = new TextDecoder().decode(files[inner]);
  expect(xml).toMatch(/<part-name>[^<]+ \(in C\)<\/part-name>/);
  expect(xml).not.toContain('<transpose>');
});

test('書き出したファイルを読み込み直すと、同じ楽譜のフレーズになる（X04）', async ({ page }) => {
  const errors = watchErrors(page);
  await importFile(page, 'X04.musicxml', readFileSync(join(P4, 'X04.musicxml')));
  await page.getByTestId('import-open').or(page.getByTestId('edit-tab')).first().click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  const labels = () => page.locator('[data-testid="score"] [data-note-id]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const before = await labels();
  const f = await exportAs(page, 'mxl');
  expect(new TextDecoder().decode(unzipSync(new Uint8Array(f.bytes))[f.name.replace(/\.mxl$/, '.musicxml')])).toContain('<part-name>Trombone</part-name>');
  await importFile(page, f.name, f.bytes);
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await expect(page.getByTestId('import-notice')).toHaveCount(0);
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  expect(await labels()).toEqual(before);
  await expect(page.getByTestId('phrase-row')).toHaveCount(0);
  await page.goto('./');
  await expect(page.getByTestId('phrase-row')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('iPad：共有シートが使えるときは共有シートにファイルを渡す。閉じたら何もしない', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shared: { name: string; type: string; size: number }[]; cancel: boolean };
    w.shared = [];
    w.cancel = false;
    const mm = window.matchMedia.bind(window);
    // 「指で操作する画面」と答える（ほかの使い方はそのまま）
    window.matchMedia = (q: string) => {
      const r = mm(q);
      if (q !== '(pointer: coarse)') return r;
      return new Proxy(r, { get: (t, k) => (k === 'matches' ? true : typeof Reflect.get(t, k) === 'function' ? Reflect.get(t, k).bind(t) : Reflect.get(t, k)) });
    };
    Object.assign(navigator, {
      canShare: (d: { files?: File[] }) => !!d.files?.length,
      share: async (d: { files: File[] }) => {
        if (w.cancel) throw new DOMException('cancel', 'AbortError');
        w.shared.push(...d.files.map((f) => ({ name: f.name, type: f.type, size: f.size })));
      },
    });
  });
  let downloads = 0;
  page.on('download', () => downloads++);
  await newPhrase(page);
  await page.getByTestId('export').click();
  await page.getByTestId('export-mxl').click();
  await expect(page.getByTestId('export-menu')).toHaveCount(0);
  const shared = await page.evaluate(() => (window as unknown as { shared: { name: string; type: string; size: number }[] }).shared);
  expect(shared).toHaveLength(1);
  expect(shared[0]).toMatchObject({ name: expect.stringMatching(/^phrase-\d{8}-\d{4}\.mxl$/), type: 'application/vnd.recordare.musicxml' });
  expect(shared[0]!.size).toBeGreaterThan(100);
  // 共有シートを自分で閉じた：ダウンロードもしない、窓は開いたまま
  await page.evaluate(() => ((window as unknown as { cancel: boolean }).cancel = true));
  await page.getByTestId('export').click();
  await page.getByTestId('export-musicxml').click();
  await page.waitForTimeout(300);
  await expect(page.getByTestId('export-menu')).toBeVisible();
  expect(downloads).toBe(0);
});
