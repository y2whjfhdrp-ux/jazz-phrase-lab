// Phase 4 V4：編集タブの見た目の決まり（app/docs/Design.md §5・§6）。
// 1) ボタンは押せる大きさ44px以上 2) 文字の代用（← ↶ ▲ ▸ × ＋ など）をやめてアイコンにした 3) アイコンだけのボタンには名前がある
// 4) PCで楽譜の外までマウスを動かして離しても、拡大鏡が残らない（Phase 1レビューの残り、V4⑤）
import { expect, test, type Locator, type Page } from '@playwright/test';
import { newPhrase } from './helpers';

/** 見えているボタンの、大きさ・文字・名前 */
async function buttons(scope: Locator) {
  return scope.locator('button:visible').evaluateAll((els) =>
    els.map((b) => {
      const r = b.getBoundingClientRect();
      return {
        id: b.getAttribute('data-testid') ?? b.textContent?.trim() ?? '',
        w: Math.round(r.width),
        h: Math.round(r.height),
        text: (b.textContent ?? '').trim(),
        label: b.getAttribute('aria-label') ?? '',
        title: b.getAttribute('title') ?? '',
        icon: !!b.querySelector('svg.icon'),
        key: b.classList.contains('key'),
        blackKey: b.classList.contains('black'),
      };
    }),
  );
}

/** 編集タブで、ふだん見えるところを全部開く：鍵盤・音を選んだパネル（シート）・情報・書き出し */
async function openAll(page: Page, touch: boolean) {
  await newPhrase(page);
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  const piano = page.getByTestId('piano');
  if (!(await piano.isVisible())) await page.getByTestId('piano-toggle').click();
  await expect(piano).toBeVisible();
  // 音を1つ入れて選ぶ（iPadは下のシートが出る）
  await page.keyboard.press('c');
  await page.keyboard.press('Shift+ArrowLeft');
  if (touch) await expect(page.getByTestId('bottom-sheet')).toBeVisible();
}

const GLYPHS = /[←→↶↷▲▼▸▾×＋−]/;

test('V4：編集タブのボタンは44px以上・文字の代用なし・アイコンだけのボタンには名前', async ({ page }, info) => {
  const touch = !!info.project.use.hasTouch;
  await openAll(page, touch);
  const all = [...(await buttons(page.getByTestId('edit-tab')))];
  // 情報パネル（タグを1つ入れて、外すボタンも出す）
  await page.getByTestId('info-open').first().click();
  await page.getByTestId('info-tags-input').fill('ii-V');
  await page.getByTestId('info-tags-input').press('Enter');
  await expect(page.getByTestId('chip-remove')).toBeVisible();
  await page.getByTestId('ref-add').click();
  all.push(...(await buttons(page.getByTestId('info-panel'))));
  await page.getByTestId('info-close').click();
  // 書き出しのメニュー
  await page.getByTestId('export').click();
  all.push(...(await buttons(page.getByTestId('export-menu'))));

  // 黒鍵は白鍵の6割の幅（本物の鍵盤の形。C2で白鍵を44px以上と決めた）なので、幅は数えない
  const small = all.filter((b) => b.h < 44 || (b.w < 44 && !b.blackKey));
  expect(small, '44px未満のボタン').toEqual([]);
  const glyph = all.filter((b) => GLYPHS.test(b.text));
  expect(glyph, '文字の代用が残っているボタン').toEqual([]);
  // 鍵盤の鍵は形で分かるので、読み上げの名前（音名）だけあればよい
  const nameless = all.filter((b) => b.text === '' && (!b.label || (!b.title && !b.key)));
  expect(nameless, '名前（aria-label と title）のないアイコンだけのボタン').toEqual([]);
  // アイコンに置きかえたボタン
  const ids = ['back', 'undo', 'redo', 'shift-up', 'shift-down', 'piano-toggle', 'piano-octave-down', 'piano-octave-up', 'save', 'info-open', 'export'];
  for (const id of ids) expect(all.find((b) => b.id === id)?.icon, `${id} にアイコン`).toBe(true);
});

test('V4⑤：楽譜の外でマウスを離しても拡大鏡が残らない', async ({ page }, info) => {
  test.skip(!!info.project.use.hasTouch, 'マウスの確認はPCの画面で回す');
  await newPhrase(page);
  const box = (await page.locator('[data-testid="score"] [data-measure="0"]').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await expect(page.getByTestId('touch-loupe')).toBeVisible();
  // 楽譜の外（上のバーのあたり）へ動かして離す
  await page.mouse.move(5, 5, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId('touch-loupe')).toBeHidden();
  // 調整モード中に離したので、指と同じく調整した所に音が入る（楽譜の外で離しても、調整の結果は五線の範囲に収まる）
  await expect(page.locator('[data-testid="score"] [data-note-id]:not([data-rest])')).toHaveCount(1);
});
