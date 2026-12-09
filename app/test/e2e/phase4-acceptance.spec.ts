// Phase 4 E6 受入「押しやすさ」（docs/phase4-acceptance.md、設計文書 docs/phase4-design.md §9）。
// iPadの大きさ（横・縦）で、主な画面に見えている押せる部品（ボタン・リンク・選ぶ欄・チェック）が
// 指で押せる大きさ（高さ・幅とも44px以上：POC-03、app/docs/Design.md の --touch）かを、全部まとめて測る。
// 小さくてよい部品は理由を書いて SMALL_OK に入れる（いまは無し）。PC幅はマウスなので測らない。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { newPhrase } from './helpers';

const FIXTURES = join(import.meta.dirname, '../../../poc-04/fixtures/musescore');
const TOUCH = 44;

/** 小さくてよい部品（data-testid と理由）。足すときは受入表にも理由を書く */
const SMALL_OK: Record<string, string> = {};

/** 見えている押せる部品のうち、44px に届かないもの（名前・大きさ） */
async function tooSmall(page: Page): Promise<string[]> {
  const items = await page
    .locator('button, a[href], select, [role="button"], [role="tab"], input[type="checkbox"], input[type="radio"]')
    .evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        // チェック・ラジオは、文字ごと押せる label に包まれていれば label の大きさで測る
        const label = (el as HTMLInputElement).type && el.closest('label');
        const box = label ? label.getBoundingClientRect() : r;
        return {
          name: el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 20),
          w: Math.round(box.width * 10) / 10,
          h: Math.round(box.height * 10) / 10,
          shown: r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden]'),
        };
      }),
    );
  return items
    .filter((i) => i.shown && (i.w < TOUCH || i.h < TOUCH) && !(i.name in SMALL_OK))
    .map((i) => `${i.name}（${i.w}×${i.h}）`);
}

async function importScore(page: Page, file: string) {
  await page.goto('./');
  await page.getByTestId('library-import-file').setInputFiles({
    name: file,
    mimeType: 'application/octet-stream',
    buffer: readFileSync(join(FIXTURES, file)),
  });
  const score = page.locator('[data-testid="score"] svg');
  const notice = page.getByTestId('import-notice');
  await expect(notice.or(score)).toBeVisible({ timeout: 10_000 });
  if (await notice.isVisible()) await page.getByTestId('import-open').click();
  await expect(score).toBeVisible();
}

const ipadOnly = (info: TestInfo) => test.skip(!info.project.use.hasTouch, 'iPadの大きさだけで測る');

test('一覧・新規作成・ゴミ箱・設定・自己テスト・読み込みの知らせの押せる部品は44px以上', async ({ page }, info) => {
  ipadOnly(info);
  const found: Record<string, string[]> = {};
  await newPhrase(page);
  await page.getByTestId('back').tap();
  await expect(page.getByTestId('phrase-row')).toHaveCount(1);
  await expect(page.getByTestId('phrase-preview').first()).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
  found['一覧'] = await tooSmall(page);
  await page.getByTestId('library-new').tap();
  await expect(page.getByTestId('new-create')).toBeVisible();
  found['新規作成'] = await tooSmall(page);
  await page.goto('./');
  const row = page.getByTestId('phrase-row').first();
  await row.getByTestId('phrase-delete').tap();
  found['一覧（削除の確かめ）'] = await tooSmall(page);
  await row.getByTestId('phrase-delete-confirm').tap();
  await page.getByTestId('library-trash').tap();
  await expect(page.getByTestId('trash-row')).toHaveCount(1);
  found['ゴミ箱'] = await tooSmall(page);
  for (const [hash, id] of [
    ['#/settings', 'screen-settings'],
    ['#/selftest', 'screen-selftest'],
  ] as const) {
    await page.goto(`./${hash}`);
    await expect(page.getByTestId(id)).toBeVisible();
    found[hash] = await tooSmall(page);
  }
  // 読み込みの知らせの窓（X05 は読まない記号があるので知らせが出る）
  await page.goto('./');
  await page.getByTestId('library-import-file').setInputFiles({
    name: 'X05.musicxml',
    mimeType: 'application/octet-stream',
    buffer: readFileSync(join(FIXTURES, 'X05.musicxml')),
  });
  await expect(page.getByTestId('import-notice')).toBeVisible();
  found['読み込みの知らせ'] = await tooSmall(page);
  expect(found).toEqual(Object.fromEntries(Object.keys(found).map((k) => [k, []])));
});

test('編集タブ（ツールバー・下のシート・書き出し・情報）と練習タブの押せる部品は44px以上', async ({ page }, info) => {
  ipadOnly(info);
  const found: Record<string, string[]> = {};
  await importScore(page, 'X01.musicxml');
  found['編集'] = await tooSmall(page);

  await page.getByTestId('tool-select').tap();
  const head = (await page.locator('[data-testid="score"] [data-note-id]:not([data-rest]) .vf-notehead').nth(1).boundingBox())!;
  await page.touchscreen.tap(head.x + head.width / 2, head.y + head.height / 2);
  await expect(page.getByTestId('bottom-sheet')).toBeVisible();
  found['下のシート（音）'] = await tooSmall(page);
  await page.getByTestId('sheet-tab-chord').tap();
  found['下のシート（コード）'] = await tooSmall(page);
  await page.getByTestId('sheet-tab-measure').tap();
  found['下のシート（小節）'] = await tooSmall(page);
  await page.getByTestId('sheet-close').tap();
  await expect(page.getByTestId('bottom-sheet')).toHaveCount(0);

  await page.getByTestId('export').tap();
  await expect(page.getByTestId('export-menu')).toBeVisible();
  found['書き出し'] = await tooSmall(page);
  await page.getByTestId('export').tap();
  await expect(page.getByTestId('export-menu')).toHaveCount(0);

  await page.getByTestId('info-open').first().tap();
  await expect(page.getByTestId('info-panel')).toBeVisible();
  found['情報'] = await tooSmall(page);
  await page.goto(page.url());

  await page.getByTestId('tab-practice').tap();
  await expect(page.getByTestId('practice-play')).toBeVisible();
  found['練習'] = await tooSmall(page);
  expect(found).toEqual(Object.fromEntries(Object.keys(found).map((k) => [k, []])));
});
