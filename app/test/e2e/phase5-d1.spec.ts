// Phase 5 D1：PDF（楽譜のみ）。印刷用ページ（#/print）と、入口3か所（編集タブの書き出し・練習タブの移調・一覧で選ぶ）。
// 本物のPDF（Playwrightの page.pdf()、Chromiumだけ）で、POC-14の11譜面すべてについて
//   ページ数・各フレーズの頭が新しいページから始まること・楽譜の文字（コードネームなど）が欠けず重ならないことを確かめる（設計§6.2、AT-12・41）。
// 段の途中で切れていないことは、段ごとに別の絵にして break-inside: avoid を付けたこと（print.css）と、
// 「どの小節・音符・コードネームも、どれか1つの段にちょうど1回だけある」ことで確かめる。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { newPhrase } from './helpers';

const P14 = fileURLToPath(new URL('../../../poc-14/app/fixtures', import.meta.url));
const POC14 = ['TD23.mxl', 'TD24.mxl', 'TD25.mxl', 'TD26.mxl', 'TD30.mxl', 'X01.mxl', 'X02.mxl', 'X03.mxl', 'X04.mxl', 'X05.mxl', 'T01.musicxml'];

const watchErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};
const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace('#/phrase/', ''));

/** MusicXMLを読み込んで開き、フレーズのidを返す */
async function importFile(page: Page, file: string): Promise<string> {
  await page.goto('./');
  await page.getByTestId('library-import-file').setInputFiles({ name: file, mimeType: 'application/octet-stream', buffer: readFileSync(join(P14, file)) });
  const open = page.getByTestId('import-open');
  await expect(page.getByTestId('edit-tab').or(open)).toBeVisible();
  if (await open.isVisible()) await open.click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  return idOf(page);
}

/** 印刷用ページの楽譜が全部描けるまで待つ */
async function waitPrinted(page: Page, count: number) {
  await expect(page.getByTestId('print-page')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByTestId('print-phrase')).toHaveCount(count);
  await expect(page.locator('[data-testid="print-phrase"]:not([data-rows])')).toHaveCount(0);
}

/** 画面の中の印刷用の楽譜：フレーズごとに、段の小節・各部品が何回出てくるか */
function layoutOf(page: Page) {
  return page.$$eval('[data-testid="print-phrase"]', (secs) =>
    secs.map((s) => {
      const rows = [...s.querySelectorAll('svg[data-testid="print-row"]')];
      const countBy = (sel: string, attr: string) => {
        const m: Record<string, number> = {};
        for (const el of s.querySelectorAll(`svg[data-testid="print-row"] ${sel}`)) {
          const k = el.getAttribute(attr)!;
          m[k] = (m[k] ?? 0) + 1;
        }
        return m;
      };
      return {
        title: s.querySelector('[data-testid="print-title"]')!.textContent!,
        sub: s.querySelector('[data-testid="print-sub"]')!.textContent!,
        measureCount: Number(s.getAttribute('data-measure-count')),
        rowMeasures: rows.map((r) => r.getAttribute('data-measures')!.split(',').map(Number)),
        staves: countBy('[data-measure]', 'data-measure'),
        notes: countBy('[data-note-id]', 'data-note-id'),
        chords: countBy('[data-chord-id]', 'data-chord-id'),
        texts: [...s.querySelectorAll('svg[data-testid="print-row"] text')].map((t) => t.textContent!.trim()).filter(Boolean),
        renderError: s.querySelector('[data-testid="print-render-error"]')?.textContent ?? null,
      };
    }),
  );
}

async function pdfPages(page: Page): Promise<string[][]> {
  await page.emulateMedia({ media: 'print' });
  const bytes = await page.pdf({ preferCSSPageSize: true, printBackground: false });
  await page.emulateMedia({ media: 'screen' });
  const doc = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const pages: string[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    // A4縦（595×842ポイント）
    expect(Math.round(vp.width)).toBe(595);
    expect(Math.round(vp.height)).toBe(842);
    const tc = await p.getTextContent();
    pages.push(tc.items.map((it) => ('str' in it ? it.str.trim() : '')).filter(Boolean));
  }
  return pages;
}

const tally = (xs: string[]) => Object.fromEntries(Object.entries(xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})).sort());

test.describe('本物のPDF（Chromium・PC幅）', () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== 'pc', 'PDFの中身は画面の幅に左右されないので、PC幅のChromiumだけで回す（page.pdf はChromiumだけ）');
  });

  test('POC-14の11譜面：各段の小節・音符・コードネームがちょうど1回ずつ、PDFはA4縦でフレーズごとに新しいページ、文字が欠けず重ならない', async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    const ids: string[] = [];
    for (const f of POC14) ids.push(await importFile(page, f));

    await page.goto(`./#/print?ids=${encodeURIComponent(ids.map(encodeURIComponent).join(','))}`);
    await waitPrinted(page, POC14.length);
    const layout = await layoutOf(page);
    for (const ph of layout) {
      expect(ph.renderError, ph.title).toBeNull();
      // 段は1〜4小節で、つなげると全部の小節がちょうど1回ずつ順に並ぶ
      expect(ph.rowMeasures.flat(), ph.title).toEqual(Array.from({ length: ph.measureCount }, (_, i) => i));
      for (const r of ph.rowMeasures) expect(r.length, ph.title).toBeLessThanOrEqual(4);
      // 五線（小節）・音符・コードネームは、どれも1つの段にだけある（2回印刷されない・欠けない）
      expect(Object.keys(ph.staves).length, ph.title).toBe(ph.measureCount);
      expect(Object.values(ph.staves).every((n) => n === 1), ph.title).toBe(true);
      expect(Object.values(ph.notes).every((n) => n === 1), ph.title).toBe(true);
      expect(Object.values(ph.chords).every((n) => n === 1), ph.title).toBe(true);
      expect(Object.keys(ph.notes).length, ph.title).toBeGreaterThan(0);
    }
    // ふつうの4/4の譜面（X01）は1段にちょうど4小節
    const x01 = layout.find((p) => p.title === 'X01')!;
    expect(x01.rowMeasures[0]).toHaveLength(4);

    const pages = await pdfPages(page);
    // 各フレーズのタイトルは、そのフレーズの最初のページの1行目。順番どおりで、ページは増えていく
    // 各フレーズのタイトルは、そのフレーズの最初のページの頭。順番どおりで、ページは増えていく（同じ名前があっても前から順に探す）
    // ChromiumのPDFは日本語の一部を別の文字コード（部首の文字など）で書き、ハイフンなどの記号は私用の文字（U+E000〜）になることがある（POC-12で分かったことと、D1で見たこと）。
    // そこで NFKC でそろえ、空白・句読点・ハイフン（\p{P}）・私用の文字（\p{Co}）を除いて比べる
    const clean = (s: string) => s.normalize('NFKC').replace(/[\s\p{P}\p{Co}]/gu, '');
    const flatText = (xs: string[]) => clean(xs.join(''));
    const starts: number[] = [];
    for (const ph of layout) {
      const from = (starts[starts.length - 1] ?? -1) + 1;
      const k = pages.slice(from).findIndex((p) => flatText(p).startsWith(flatText([ph.title])));
      starts.push(k < 0 ? -1 : from + k);
    }
    expect(starts[0]).toBe(0);
    for (let i = 1; i < starts.length; i++) expect(starts[i]!, layout[i]!.title).toBeGreaterThan(starts[i - 1]!);
    expect(pages.length).toBeGreaterThanOrEqual(POC14.length);
    // 文字（見出しと、楽譜の中のコードネーム・連符の数字など）は、画面と同じものが同じ回数だけPDFにある（欠けない・重ならない）。
    const chars = (s: string) => tally([...clean(s)]);
    for (let i = 0; i < layout.length; i++) {
      const own = pages.slice(starts[i], starts[i + 1] ?? pages.length).flat().join('');
      const ph = layout[i]!;
      expect(chars(own), ph.title).toEqual(chars(ph.title + ph.sub + ph.texts.join('')));
    }
    // 案内・ボタンは印刷されない
    expect(pages.flat().join('')).not.toContain('PDFに保存');
    expect(errors).toEqual([]);
  });
});

test('編集タブの「書き出し」→「PDFにする」：保存してから印刷用ページを開き、「戻る」で編集タブへ', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => void ((window as unknown as { printed: number }).printed += 1);
  });
  await newPhrase(page);
  const id = idOf(page);
  // 打ったばかり（自動保存の2秒の前）でも印刷に入る
  await page.keyboard.press('KeyC');
  await page.getByTestId('export').click();
  await page.getByTestId('export-pdf').click();
  await waitPrinted(page, 1);
  await expect(page.getByTestId('print-title')).toHaveText('無題のフレーズ');
  await expect(page.getByTestId('print-sub')).toHaveText('キー：C');
  expect(await page.title()).toBe('無題のフレーズ');
  const notes = await page.locator('[data-testid="print-score"] [data-note-id]:not([data-rest])').count();
  expect(notes).toBe(1);
  // 押すまで印刷の画面は開かない（iPadのSafariで止められないように）
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(0);
  await page.getByTestId('print-run').click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await page.getByTestId('back').click();
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  expect(idOf(page)).toBe(id);
  expect(errors).toEqual([]);
});

test('一覧の「選ぶ」→「PDFにする」：押した順に並べて印刷用ページを開く。「やめる」で元の一覧に戻る', async ({ page }) => {
  const errors = watchErrors(page);
  for (const title of ['いち', 'に', 'さん']) {
    await page.goto('./');
    await page.getByTestId('library-new').click();
    await page.getByTestId('new-title').fill(title);
    await page.getByTestId('new-create').click();
    await expect(page.getByTestId('edit-tab')).toBeVisible();
  }
  await page.goto('./');
  const row = (t: string) => page.getByTestId('phrase-row').filter({ hasText: t });
  await expect(page.getByTestId('phrase-row')).toHaveCount(3);
  await page.getByTestId('library-pick').click();
  await expect(page.getByTestId('pick-pdf')).toBeDisabled();
  // 選んでいるあいだは、押しても開かない・複製とゴミ箱は出さない
  await expect(page.getByTestId('phrase-duplicate')).toHaveCount(0);
  await row('いち').getByTestId('phrase-open').click();
  await row('さん').getByTestId('phrase-open').click();
  await expect(page.getByTestId('library')).toBeVisible();
  await expect(row('さん').getByTestId('phrase-open')).toHaveAttribute('aria-pressed', 'true');
  await expect(row('に').getByTestId('phrase-open')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('pick-count')).toContainText('2件');
  // もう一度押すと外れる・やめると元の一覧
  await row('さん').getByTestId('phrase-open').click();
  await expect(page.getByTestId('pick-count')).toContainText('1件');
  await row('に').getByTestId('phrase-open').click();
  await page.getByTestId('pick-pdf').click();
  await waitPrinted(page, 2);
  await expect(page.getByTestId('print-title')).toHaveText(['いち', 'に']);
  expect(await page.title()).toBe('Jazz Phrase Lab 2件');
  await page.getByTestId('back').click();
  await expect(page.getByTestId('library')).toBeVisible();
  await page.getByTestId('library-pick').click();
  await page.getByTestId('pick-cancel').click();
  await expect(page.getByTestId('pick-bar')).toHaveCount(0);
  await expect(page.getByTestId('phrase-duplicate')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('練習タブで移調しているとき「移調した楽譜でPDF」：移調した楽譜とキーで出し、「戻る」で練習タブへ。ダークでも紙は白地に黒', async ({ page }) => {
  const errors = watchErrors(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await newPhrase(page);
  const id = idOf(page);
  await page.keyboard.press('KeyC');
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('transpose-pdf')).toBeDisabled();
  await page.getByTestId('semi-up').click();
  await page.getByTestId('semi-up').click();
  await page.getByTestId('transpose-pdf').click();
  await waitPrinted(page, 1);
  await expect(page.getByTestId('print-sub')).toHaveText('キー：D（移調）');
  await expect(page.getByTestId('print-problem')).toHaveCount(0);
  // 移調した音（C→D）。印刷の楽譜の音符の読み上げの名前で確かめる
  await expect(page.locator('[data-testid="print-score"] [data-note-id]:not([data-rest])').first()).toHaveAttribute('aria-label', /D/);
  // 紙はライトの紙の色、文字はライトのインク
  const colors = await page.getByTestId('print-phrase').evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, fg: s.color, body: getComputedStyle(document.body).backgroundColor };
  });
  expect(colors.bg).toBe('rgb(255, 253, 248)');
  expect(colors.fg).toBe('rgb(35, 32, 27)');
  expect(colors.body).not.toBe(colors.bg);
  await page.getByTestId('back').click();
  await expect(page.getByTestId('practice-panel')).toBeVisible();
  expect(new URL(page.url()).hash).toBe(`#/phrase/${id}/practice`);
  expect(errors).toEqual([]);
});

test('ページを読み直して移調の状態がなくなったら、元の楽譜で出してそう書く', async ({ page }) => {
  await newPhrase(page);
  const id = idOf(page);
  await page.goto(`./#/print?ids=${id}&view=practice`);
  await page.reload();
  await waitPrinted(page, 1);
  await expect(page.getByTestId('print-sub')).toHaveText('キー：C');
  await expect(page.getByTestId('print-problem')).toContainText('移調の状態が残っていない');
});
