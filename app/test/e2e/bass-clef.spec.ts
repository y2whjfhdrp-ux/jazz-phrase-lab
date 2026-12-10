// 練習タブで低い音域だけヘ音記号で見せる（Phase 5の作業表外の追加、2026-12-10 守谷さん了解）。
// 移調・オクターブを動かしていて、見せる楽譜の高さ（一番低い音と一番高い音の真ん中）が C4 より低いとき、
// 練習タブの楽譜と「移調した楽譜でPDF」をヘ音記号にする。正本（編集タブ）の記号は変えない。
// 前の問題：ト音記号のまま2オクターブ下げると加線が多く、iPad幅では楽譜の枠の下で音符が切れていた。
import { expect, test, type Page } from '@playwright/test';
import { newPhrase } from './helpers';

const practiceSvg = (page: Page) => page.locator('[data-testid="practice-score"] [data-testid="score-svg"]');
const notes = (page: Page) => page.locator('[data-testid="practice-score"] [data-note-id]:not([data-rest])');
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/bass-clef-${name}-${project}.png` });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** 音符の玉が、楽譜の絵（svg）の中に全部入っているか（はみ出すと切れて見えない） */
async function headsInside(page: Page) {
  return practiceSvg(page).evaluate((svg) => {
    const box = svg.getBoundingClientRect();
    return [...svg.querySelectorAll('[data-note-id]:not([data-rest]) .vf-notehead')].every((h) => {
      const b = h.getBoundingClientRect();
      return b.top >= box.top - 0.5 && b.bottom <= box.bottom + 0.5;
    });
  });
}

test('オクターブを下げて C4 より低くなるとヘ音記号。0に戻すとト音記号。編集タブはト音記号のまま', async ({ page }, info) => {
  const errors = watchErrors(page);
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await page.getByTestId('tab-practice').click();
  await expect(notes(page)).toHaveCount(4);
  await expect(practiceSvg(page)).toHaveAttribute('data-clef', 'treble');

  // −1：C3〜F3（真ん中は C4 より低い）
  await page.getByTestId('octave-down').click();
  await expect(practiceSvg(page)).toHaveAttribute('data-clef', 'bass');
  // −2：C2〜F2。ヘ音記号なので加線4本以上の知らせは出ず、音符は枠の中に収まる
  await page.getByTestId('octave-down').click();
  await expect(page.getByTestId('octave')).toHaveText('−2');
  await expect(practiceSvg(page)).toHaveAttribute('data-clef', 'bass');
  await expect(page.getByText(/加線/)).toHaveCount(0);
  expect(await headsInside(page)).toBe(true);
  await shot(page, 'minus2', info.project.name);

  // 0 に戻すとト音記号
  await page.getByTestId('octave-up').click();
  await page.getByTestId('octave-up').click();
  await expect(page.getByTestId('octave')).toHaveText('0');
  await expect(practiceSvg(page)).toHaveAttribute('data-clef', 'treble');

  // 編集タブ（正本）はト音記号のまま
  await page.getByTestId('octave-down').click();
  await expect(practiceSvg(page)).toHaveAttribute('data-clef', 'bass');
  await page.getByTestId('tab-edit').click();
  await expect(page.locator('[data-testid="edit-tab"] [data-testid="score-svg"]')).toHaveAttribute('data-clef', 'treble');
  expect(errors).toEqual([]);
});

test('「移調した楽譜でPDF」も同じヘ音記号。上書きしても正本はト音記号のまま', async ({ page }) => {
  const errors = watchErrors(page);
  await newPhrase(page);
  await page.keyboard.press('KeyC');
  await page.getByTestId('tab-practice').click();
  await page.getByTestId('octave-down').click();
  await expect(practiceSvg(page)).toHaveAttribute('data-clef', 'bass');
  await page.getByTestId('transpose-pdf').click();
  await expect(page.getByTestId('print-page')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByTestId('print-phrase')).toHaveAttribute('data-clef', 'bass');
  await page.getByTestId('back').click();
  await expect(page.getByTestId('practice-panel')).toBeVisible();

  // 上書き：音は1オクターブ下がるが、記号はト音のまま（ト音記号で低い音を書く）
  await expect(page.getByTestId('octave')).toHaveText('−1');
  await expect(practiceSvg(page)).toHaveAttribute('data-clef', 'bass');
  await page.getByTestId('transpose-overwrite').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('transpose-note')).toContainText('書き換えました');
  await page.getByTestId('tab-edit').click();
  await expect(page.locator('[data-testid="edit-tab"] [data-testid="score-svg"]')).toHaveAttribute('data-clef', 'treble');
  expect(errors).toEqual([]);
});
