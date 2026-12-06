// D1 簡易ライブラリ：新規作成（拍子・調号・音部記号・弱起・小節数）→ 一覧 → 開く → 戻る、複製・削除・名前変更。
// 保存されたデータはIndexedDBから直接読んで確かめる。PC幅・iPad横・iPad縦の3つで回す。
import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

/** 保存データを直接読む */
async function stored(page: Page, id: string) {
  return page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jpl-user-00000000-0000-4000-8000-00000000000a');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const v = await new Promise<any>((ok, ng) => {
      const r = db.transaction('phrases').objectStore('phrases').get(id);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    db.close();
    return v as { title: string; deleted: boolean; schema: number; score: { clef: string; keys: { fifths: number }[]; measures: { time: string; len: number; pickup?: boolean }[]; events: { pitch?: unknown }[] } } | undefined;
  }, id);
}
const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace('#/phrase/', ''));
const rows = (page: Page) => page.getByTestId('phrase-row');
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/d1-${name}-${project}.png` });

test('新規作成：選んだ拍子・調号・音部記号・弱起・小節数で作られ、入力して戻ると一覧に出る', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await expect(page.getByTestId('library-empty')).toBeVisible();
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-title').fill('Blues 3拍子');
  await page.getByTestId('new-time').selectOption('3/4');
  await page.getByTestId('new-key').selectOption('-3');
  await page.getByTestId('new-clef').selectOption('bass');
  await page.getByTestId('new-pickup').selectOption('960');
  await page.getByTestId('new-measures').selectOption('8');
  await shot(page, 'new-form', info.project.name);
  await page.getByTestId('new-create').click();

  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await expect(page.getByTestId('title')).toHaveText('Blues 3拍子');
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  const id = idOf(page);
  const s = (await stored(page, id))!.score;
  expect(s.clef).toBe('bass');
  expect(s.keys[0]!.fifths).toBe(-3);
  expect(s.measures).toHaveLength(9);
  expect(s.measures[0]).toMatchObject({ pickup: true, len: 960, time: '3/4' });

  // 1音入れて、2秒待たずに「← 一覧」：保存してから戻る
  await page.keyboard.press('c');
  await expect(page.getByTestId('save-status')).toHaveText('○ 未保存');
  await page.getByTestId('back').click();
  await expect(page.getByTestId('library')).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText('Blues 3拍子');
  expect((await stored(page, id))!.score.events.filter((e) => e.pitch)).toHaveLength(1);
  await shot(page, 'list', info.project.name);

  // 開き直すと同じ。再読み込みしても同じフレーズのまま
  await page.getByTestId('phrase-open').first().click();
  await expect(page.locator('[data-testid="score"] [data-note-id]:not([data-rest])')).toHaveCount(1);
  await page.reload();
  await expect(page.getByTestId('title')).toHaveText('Blues 3拍子');
  await expect(page.locator('[data-testid="score"] [data-note-id]:not([data-rest])')).toHaveCount(1);
  // ブラウザーの「戻る」でも一覧へ
  await page.goBack();
  await expect(page.getByTestId('library')).toBeVisible();
  expect(errors).toEqual([]);
});

test('複製は「〇〇のコピー」で中身も同じ。削除は「本当に削除」をもう一度押したときだけ消える', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-title').fill('II-V');
  await page.getByTestId('new-create').click();
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  for (const k of ['d', 'f', 'a']) await page.keyboard.press(k);
  await page.getByTestId('back').click();

  await page.getByTestId('phrase-duplicate').first().click();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText('II-Vのコピー');
  const [copyId, srcId] = await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-id')!));
  expect((await stored(page, copyId!))!.score).toEqual((await stored(page, srcId!))!.score);

  // 1回目は確かめるだけ。「やめる」で戻る
  await rows(page).first().getByTestId('phrase-delete').click();
  await rows(page).first().getByTestId('phrase-delete-cancel').click();
  await expect(rows(page)).toHaveCount(2);
  await rows(page).first().getByTestId('phrase-delete').click();
  await rows(page).first().getByTestId('phrase-delete-confirm').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText('II-V');
  await expect(rows(page).first()).not.toContainText('コピー');
  // ゴミ箱に入れただけ：中身は残り、印が付く
  expect((await stored(page, copyId!))!.deleted).toBe(true);
  expect(errors).toEqual([]);
});

test('名前の変更：フレーズ名を押して入力（文字キーは音にならない）→ Enter → 自動保存', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-create').click();
  await expect(page.getByTestId('title')).toHaveText('無題のフレーズ');
  await page.getByTestId('title').click();
  await page.getByTestId('title-input').fill('Cedar');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title')).toHaveText('Cedar');
  // 「Cedar」の c・e・d・a は音として入らない
  await expect(page.locator('[data-testid="score"] [data-note-id]:not([data-rest])')).toHaveCount(0);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  expect((await stored(page, idOf(page)))!.title).toBe('Cedar');
  // 保存ボタン（iPad用）：入力 → すぐ保存
  await page.keyboard.press('c');
  await expect(page.getByTestId('save')).toBeEnabled();
  await page.getByTestId('save').click();
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect(page.getByTestId('save')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('Phase 1のフレーズは版2に読み替えて写る。読めないデータは理由つきで出て、開けないがゴミ箱には入れられる', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('library-empty')).toBeVisible();
  // Phase 1のDB（jazz-phrase-lab）に、Phase 1の形のフレーズ1件と壊れたデータ1件を置く
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jazz-phrase-lab', 10);
      r.onupgradeneeded = () => r.result.createObjectStore('phrases', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const score = {
      version: 1, clef: 'treble', referenceKey: null,
      measures: [{ at: 0, len: 3840, time: '4/4' }], keys: [{ measure: 0, fifths: 0 }], analysisKeys: [],
      events: [{ id: 'n1', at: 0, len: 3840, rest: true, measureRest: true }],
      chords: [{ id: 'c1', at: 0, root: { step: 'D', alter: 0 }, kind: 'minor-seventh' }, { id: 'c2', at: 1920, root: { step: 'G', alter: 0 }, kind: 'dominant' }],
      slurs: [],
    };
    await new Promise<void>((ok) => {
      const tx = db.transaction('phrases', 'readwrite');
      tx.objectStore('phrases').put({ id: 'old', title: 'Phase 1のフレーズ', score, createdAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z' });
      tx.objectStore('phrases').put({ id: 'bad', title: '壊れた', score: {}, createdAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-05T01:00:00.000Z' });
      tx.oncomplete = () => ok();
    });
    db.close();
  });
  await page.reload();
  await expect(rows(page)).toHaveCount(2);
  const old = await stored(page, 'old');
  expect(old!.schema).toBe(2);
  expect((old as unknown as { meta: { progression: string } }).meta.progression).toBe('D-7 G7');

  const row = rows(page).first();
  await expect(row).toHaveAttribute('data-broken', 'true');
  await expect(row.getByTestId('phrase-open')).toBeDisabled();
  await expect(row.getByTestId('phrase-duplicate')).toHaveCount(0);
  await row.getByTestId('phrase-delete').click();
  await row.getByTestId('phrase-delete-confirm').click();
  await expect(rows(page)).toHaveCount(1);
  await rows(page).first().getByTestId('phrase-open').click();
  await expect(page.getByTestId('title')).toHaveText('Phase 1のフレーズ');
});
