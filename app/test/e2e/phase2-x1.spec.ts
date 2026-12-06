// X1 MusicXML読込：一覧の「MusicXMLを読み込む」→ ファイルを選ぶ → 新しいフレーズとして保存して開く。
// 断る理由・読み込まなかった記号の知らせ・移調楽器の実音変換を、PC幅・iPad横・iPad縦で確かめる。
// 保存されたデータはIndexedDBから直接読んで確かめる。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { USER_DB } from './helpers';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const P4 = join(repo, 'poc-04/fixtures/musescore');
const P5 = join(repo, 'poc-05/fixtures/musescore');

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function stored(page: Page, id: string) {
  return page.evaluate(
    async ({ db: name, id }) => {
      const db = await new Promise<IDBDatabase>((ok, ng) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ng(r.error);
      });
      const v = await new Promise<any>((ok, ng) => {
        const r = db.transaction('phrases').objectStore('phrases').get(id);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ng(r.error);
      });
      db.close();
      return v;
    },
    { db: USER_DB, id },
  );
}
const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace('#/phrase/', ''));
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/x1-${name}-${project}.png` });

async function choose(page: Page, name: string, buffer: Buffer) {
  await page.getByTestId('library-import-file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
}

test('読み込まなかった記号があれば一覧を出し、「開く」で新しいフレーズを開く（X05）', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('library-import')).toBeVisible();
  await choose(page, 'X05.musicxml', readFileSync(join(P4, 'X05.musicxml')));
  const notice = page.getByTestId('import-notice');
  await expect(notice).toBeVisible();
  await expect(notice.getByRole('heading')).toHaveText('「X05」を読み込みました');
  for (const w of ['強弱記号', 'メトロノーム記号', 'リハーサルマーク', 'フェルマータ']) await expect(page.getByTestId('import-warnings')).toContainText(w);
  await shot(page, 'notice', info.project.name);
  await page.getByTestId('import-open').click();

  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  await expect(page.getByTestId('title')).toHaveText('X05');
  const p = await stored(page, idOf(page));
  expect(p.meta.song).toBe('X05');
  expect(p.origin).toMatchObject({ kind: 'musicxml', fileName: 'X05.musicxml' });
  expect(p.sync.dirty).toBe(true);
  await shot(page, 'opened', info.project.name);

  // 一覧に戻ると出ている
  await page.goto('./');
  await expect(page.getByTestId('phrase-row').filter({ hasText: 'X05' })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('知らせのないファイル（.mxl）はすぐ開く', async ({ page }) => {
  await page.goto('./');
  // MuseScoreのファイルには作曲者などの曲情報（読み込まない）が入っているので、外したものを .mxl にして選ぶ
  const { zipSync } = await import('fflate');
  const text = readFileSync(join(P4, 'X03.musicxml'), 'utf8').replace(/<identification>[\s\S]*?<\/identification>/, '');
  const mxl = Buffer.from(zipSync({ 'score.musicxml': new TextEncoder().encode(text) }));
  await choose(page, 'X03.mxl', mxl);
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await expect(page.getByTestId('title')).toHaveText('X03');
  await expect(page.getByTestId('import-notice')).toHaveCount(0);
});

test('移調楽器（アルトサックス）は実音にしたことを知らせる', async ({ page }, info) => {
  await page.goto('./');
  await choose(page, 'T02.musicxml', readFileSync(join(P5, 'T02.musicxml')));
  await expect(page.getByTestId('import-concert')).toHaveText(/E♭管のパートを実音（コンサートピッチ）に変換しました/);
  await shot(page, 'concert', info.project.name);
  await page.getByTestId('import-close').click();
  await expect(page.getByTestId('import-notice')).toHaveCount(0);
  // 「一覧に戻る」でも保存はされている
  await expect(page.getByTestId('phrase-row')).toHaveCount(1);
});

test('対応外のファイルは理由を出して断り、フレーズは作らない', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await choose(page, 'X06a.musicxml', readFileSync(join(P4, 'X06a.musicxml')));
  await expect(page.getByTestId('library-message')).toHaveText(/「X06a.musicxml」を読み込めません：.*2つ目の声部.*（J02）/);
  await shot(page, 'reject', info.project.name);
  await expect(page.getByTestId('library-empty')).toBeVisible();
  // 同じファイルをもう一度選んでも動く
  await choose(page, 'X06a.musicxml', readFileSync(join(P4, 'X06a.musicxml')));
  await expect(page.getByTestId('library-message')).toContainText('J02');
  expect(errors).toEqual([]);
});
