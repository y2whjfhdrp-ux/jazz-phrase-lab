// Phase 3 P2：練習タブの再生の操作（BPM・Swing・メトロノーム・カウントイン・ループ）、端末ごとの設定、既定の練習設定、
// 編集タブと共通の再生ボタン、練習タブで音をタップして選ぶ（T2の一時の綴り直し用）。PC幅・iPad横・iPad縦で回す。
// 音を鳴らす所はChromiumだけ（WebKitはLinuxで音源の再生が動かない。耳で聴く確認はiPadのE5）。
import { expect, test, type Page } from '@playwright/test';
import { newPhrase } from './helpers';

const notes = (page: Page) => page.locator('[data-testid="score"] [data-note-id]:not([data-rest])');
const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/p2-${name}-${project}.png`, fullPage: true });

/** 新しいフレーズに音を入れて、練習タブへ */
async function practiceWith(page: Page, keys: string[]) {
  await newPhrase(page);
  for (const k of keys) await page.keyboard.press(k);
  await expect(notes(page)).toHaveCount(keys.length);
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-play')).toBeVisible();
}

test('練習タブの設定：変えるとすぐ反映し、再読み込みしても残る。ほかのフレーズは既定のまま', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await practiceWith(page, ['c', 'd', 'e']);
  const p = page.getByTestId('practice-play');
  // 既定値：BPM 120・Even・メトロノームあり・カウントイン1小節・ループなし
  await expect(page.getByTestId('practice-bpm')).toHaveValue('120');
  await expect(page.getByTestId('practice-swing-even')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('practice-metronome-on')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('practice-countin-1')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('practice-loop-off')).toHaveAttribute('aria-checked', 'true');
  await expect(p.getByTestId('practice-loop-span')).toHaveCount(0);
  // 4/4は四分音符が1拍なので、拍の単位の説明は出さない
  await expect(page.getByTestId('practice-bpm-unit')).toHaveCount(0);

  // BPM：ボタン・打ち込み・範囲の外は端に寄せる
  await page.getByTestId('practice-bpm-up5').click();
  await page.getByTestId('practice-bpm-up').click();
  await expect(page.getByTestId('practice-bpm')).toHaveValue('126');
  await page.getByTestId('practice-bpm').fill('999');
  await page.getByTestId('practice-bpm').press('Enter');
  await expect(page.getByTestId('practice-bpm')).toHaveValue('320');
  await page.getByTestId('practice-bpm').fill('96');
  await page.getByTestId('practice-bpm').press('Enter');
  await expect(page.getByTestId('practice-bpm')).toHaveValue('96');

  // Swing：目安のボタンと1刻みの微調整
  await page.getByTestId('practice-swing-62').click();
  await expect(page.getByTestId('practice-swing-ratio')).toHaveText('Swing 62:38');
  await page.getByTestId('practice-swing-up').click();
  await expect(page.getByTestId('practice-swing-ratio')).toHaveText('Swing 63:37');
  await expect(page.getByTestId('practice-swing-62')).toHaveAttribute('aria-checked', 'false');

  await page.getByTestId('practice-metronome-off').click();
  await page.getByTestId('practice-countin-2').click();

  // ループの区間：小節を選ぶ（新しいフレーズは4小節）
  await page.getByTestId('practice-loop-range').click();
  await expect(page.getByTestId('practice-loop-from').locator('option')).toHaveText(['1', '2', '3', '4']);
  await page.getByTestId('practice-loop-from').selectOption({ value: '1' });
  await page.getByTestId('practice-loop-to').selectOption({ value: '2' });
  // 編集タブで何も選んでいなければ「編集で選んだ区間」は押せない
  await expect(page.getByTestId('practice-loop-from-edit')).toBeDisabled();
  await shot(page, 'controls', info.project.name);

  // 再読み込みしても、このフレーズの設定のまま
  await page.reload();
  await expect(page.getByTestId('practice-bpm')).toHaveValue('96');
  await expect(page.getByTestId('practice-swing-ratio')).toHaveText('Swing 63:37');
  await expect(page.getByTestId('practice-metronome-off')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('practice-countin-2')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('practice-loop-from')).toHaveValue('1');
  await expect(page.getByTestId('practice-loop-to')).toHaveValue('2');

  // 別のフレーズは既定のまま
  await practiceWith(page, ['c']);
  await expect(page.getByTestId('practice-bpm')).toHaveValue('120');
  await expect(page.getByTestId('practice-loop-off')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

test('既定の練習設定：まだ練習していないフレーズに使い、練習したフレーズは変えない', async ({ page }, info) => {
  await practiceWith(page, ['c']);
  await page.getByTestId('practice-bpm-up').click(); // このフレーズは BPM 121 で練習した
  const practiced = page.url();

  await page.goto('./#/settings');
  const s = page.getByTestId('settings-practice');
  await expect(s.getByTestId('defaults-bpm')).toHaveValue('120');
  await s.getByTestId('defaults-bpm').fill('90');
  await s.getByTestId('defaults-bpm').press('Enter');
  await s.getByTestId('defaults-swing-67').click();
  await s.getByTestId('defaults-metronome-off').click();
  await s.getByTestId('defaults-countin-0').click();
  await shot(page, 'defaults', info.project.name);
  await page.reload();
  await expect(s.getByTestId('defaults-bpm')).toHaveValue('90');
  await expect(s.getByTestId('defaults-swing-ratio')).toHaveText('Swing 67:33');

  // 新しいフレーズは既定の練習設定で始まる
  await practiceWith(page, ['d']);
  await expect(page.getByTestId('practice-bpm')).toHaveValue('90');
  await expect(page.getByTestId('practice-swing-ratio')).toHaveText('Swing 67:33');
  await expect(page.getByTestId('practice-metronome-off')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('practice-countin-0')).toHaveAttribute('aria-checked', 'true');
  // 前に練習したフレーズは、そのときの設定のまま
  await page.goto(practiced);
  await expect(page.getByTestId('practice-bpm')).toHaveValue('121');
});

test('編集タブで選んだ区間を、ループの区間に使える', async ({ page }) => {
  // 4分音符を8つ（1・2小節）。Shift＋←を2回で、最後の2音（2小節目の後半）を選ぶ
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f', 'g', 'a', 'b', 'c']) await page.keyboard.press(k);
  await expect(notes(page)).toHaveCount(8);
  for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.getByTestId('mark-range').first()).toBeVisible();
  await page.getByTestId('tab-practice').click();
  await page.getByTestId('practice-loop-range').click();
  // 区間にしたとき、編集タブで選んだ区間を最初から使う
  // 小節の番号は0から（画面の表示は「2」）
  const from = '1';
  const to = '1';
  await expect(page.getByTestId('practice-loop-from')).toHaveValue(from);
  await expect(page.getByTestId('practice-loop-to')).toHaveValue(to);
  await page.getByTestId('practice-loop-from').selectOption({ value: '3' });
  await page.getByTestId('practice-loop-to').selectOption({ value: '3' });
  await expect(page.getByTestId('practice-loop-from-edit')).toBeEnabled();
  await page.getByTestId('practice-loop-from-edit').click();
  await expect(page.getByTestId('practice-loop-from')).toHaveValue(from);
  await expect(page.getByTestId('practice-loop-to')).toHaveValue(to);
});

test('練習タブの楽譜：音をタップすると選ぶ（見るだけのまま）。何もない所で外れる', async ({ page }) => {
  await practiceWith(page, ['c', 'd', 'e']);
  const nb = (await notes(page).nth(1).locator('.vf-notehead').boundingBox())!;
  await page.mouse.click(nb.x + nb.width / 2, nb.y + nb.height / 2);
  await expect(page.locator('[data-testid="score"] [data-selected]')).not.toHaveCount(0);
  await expect(notes(page)).toHaveCount(3);
  await page.keyboard.press('Delete');
  await expect(notes(page)).toHaveCount(3);
  // 楽譜の右下の空いた所（4小節目の休み）
  const box = (await page.locator('[data-testid="score"] svg').boundingBox())!;
  await page.mouse.click(box.x + box.width - 30, box.y + 10);
  await expect(page.locator('[data-testid="score"] [data-selected]')).toHaveCount(0);
});

test('再生：練習タブで鳴らし、鳴らしたままBPMを変えられる。編集タブへ切り替えると止まる', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音源の再生が動かない。iPadのE5で確かめる');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await practiceWith(page, ['c', 'd', 'e', 'f']);
  await page.getByTestId('practice-loop-all').click();
  const play = page.getByTestId('play');
  await play.click();
  await expect(play).toHaveText('■ 停止');
  await expect(page.getByTestId('playhead')).toBeVisible({ timeout: 15_000 });
  // 鳴らしたまま変える（次の小節の頭から）
  await page.getByTestId('practice-bpm-up5').click();
  await page.getByTestId('practice-swing-67').click();
  await page.getByTestId('practice-metronome-off').click();
  await page.getByTestId('practice-loop-range').click();
  await expect(play).toHaveText('■ 停止');
  // ループなので、1回分（4小節・BPM 125で約8秒）待たずに確かめる：まだ鳴っている
  await page.waitForTimeout(500);
  await expect(play).toHaveText('■ 停止');
  // タブを切り替えると止まる（AT-22）
  await page.getByTestId('tab-edit').click();
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await expect(page.getByTestId('play')).toHaveText('▶ 再生');
  await expect(page.getByTestId('playhead')).toBeHidden();
  // 編集タブの再生ボタンも同じ部品：押すと鳴り、もう一度で止まる
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveText('■ 停止');
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveText('▶ 再生');
  expect(errors).toEqual([]);
});
