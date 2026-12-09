// Phase 3の受入＝MVPの受入（E5、受入表 docs/phase3-acceptance.md）。
// 作業ごとのテスト（phase3-*.spec.ts）でばらばらに確かめたことを、ふだんの使い方の順に通す。
//   通し   … 作る→同期→練習の設定→一時移調→鳴らす→別名保存→書き出し→もう1台に届く→バックアップを戻す（AT-06・07・12の一部・15の一部）
//   AT-17 … 一時移調した楽譜でも、再生位置の●が鳴っている音の所にある
//   AT-29 … 途中で調号が変わるフレーズ（X02）を移調すると、音・調号が同じ音程で動き、鳴らせる
//   速さ  … ?perf の数字で移調0.5秒・再生開始0.3秒（NFR-P06・P07）
// 2台（PC役・iPad役、同じ人）は偽のクラウド（手元のPostgreSQLの本番のSQL）につなぐ。Phase 2の受入と同じ道具。
// 音を鳴らす所はChromiumだけ（WebKitはLinuxで音源の再生が動かない。耳で聴く確認はiPadのE5）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Download, type Page } from '@playwright/test';
import { fakeCloud, signIn, U, type FakeCloud } from './fake-cloud';
import { ABORTED_BY_RELOAD, newPhrase } from './helpers';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const P4 = join(repo, 'poc-04/fixtures/musescore');

const notes = (page: Page) => page.locator('[data-testid="practice-score"] [data-note-id]:not([data-rest])');
const idOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.replace(/^#\/phrase\//, '').replace(/\/practice$/, ''));
const synced = (page: Page) => expect(page.getByTestId('sync-status')).toHaveText('✓ 同期済み', { timeout: 15_000 });
const rows = (page: Page) => page.getByTestId('phrase-row');
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screens/e5-${name}-${test.info().project.name}.png` });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    // 通信を切った・読み込み直しで打ち切った通信（WebKitだけがエラーとして出す、PR #61）は、アプリの誤りではない
    if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text()) && !ABORTED_BY_RELOAD.test(m.text())) errors.push(m.text());
  });
  return errors;
}

/** n番目の音をタップして、綴り直しの欄に出る音名を読む（T2と同じ読み方）。
 *  開いた直後・同期の直後は楽譜を描き直すことがあるので、読めるまでやり直す */
async function pitchOf(page: Page, n: number): Promise<string> {
  let name = '';
  await expect(async () => {
    name = await tapPitch(page, n);
  }).toPass({ timeout: 10_000 });
  return name;
}
async function tapPitch(page: Page, n: number) {
  const head = notes(page).nth(n).locator('.vf-notehead').first();
  await head.scrollIntoViewIfNeeded({ timeout: 2000 });
  const box = (await head.boundingBox({ timeout: 2000 }))!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  const label = page.getByTestId('respell').locator('span').first();
  await expect(label).toContainText('の綴り直し', { timeout: 2000 });
  return (await label.textContent())!.replace(/ の綴り直し.*$/, '').trim();
}

async function textOf(d: Download): Promise<string> {
  return readFileSync((await d.path())!, 'utf8');
}

/** 編集タブの「書き出し」から非圧縮のMusicXMLを書き出して、中の文字を返す */
async function exportXml(page: Page): Promise<string> {
  await page.getByTestId('tab-edit').click();
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await page.getByTestId('export').click();
  const wait = page.waitForEvent('download');
  await page.getByTestId('export-musicxml').click();
  return textOf(await wait);
}

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const num = (s: string | undefined) => (s ? Number(s) : 0);
/** MusicXMLの中身を、比べやすい形にする：調号の列・音の高さ（MIDIの番号）の列・コードの根音（0〜11）の列 */
function readXml(xml: string) {
  const fifths = [...xml.matchAll(/<fifths>(-?\d+)<\/fifths>/g)].map((m) => Number(m[1]));
  const pitches = [...xml.matchAll(/<pitch>([\s\S]*?)<\/pitch>/g)].map((m) => {
    const b = m[1]!;
    const step = /<step>([A-G])<\/step>/.exec(b)![1]!;
    return (num(/<octave>(\d+)<\/octave>/.exec(b)?.[1]) + 1) * 12 + STEP[step]! + num(/<alter>(-?\d+)<\/alter>/.exec(b)?.[1]);
  });
  const roots = [...xml.matchAll(/<root>([\s\S]*?)<\/root>/g)].map((m) => {
    const b = m[1]!;
    return (((STEP[/<root-step>([A-G])<\/root-step>/.exec(b)![1]!]! + num(/<root-alter>(-?\d+)<\/root-alter>/.exec(b)?.[1])) % 12) + 12) % 12;
  });
  const steps = [...xml.matchAll(/<pitch>[\s\S]*?<step>([A-G])<\/step>/g)].map((m) => m[1]!);
  return { fifths, pitches, roots, steps };
}

async function importFile(page: Page, name: string, buffer: Buffer) {
  await page.goto('./');
  await page.getByTestId('library-import-file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  await expect(page.getByTestId('import-open').or(page.getByTestId('edit-tab')).first()).toBeVisible();
  if (await page.getByTestId('import-open').isVisible()) await page.getByTestId('import-open').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
}

test.describe('2台で（偽のクラウド）', () => {
  let cloud: FakeCloud;
  const contexts: BrowserContext[] = [];
  test.beforeAll(async ({}, info) => {
    cloud = await fakeCloud(`acc3_${info.project.name}_${info.workerIndex}`);
  });
  test.afterAll(async () => {
    await cloud?.close();
  });
  test.afterEach(async () => {
    await Promise.all(contexts.splice(0).map((c) => c.close()));
  });
  async function device(browser: Browser) {
    const context = await browser.newContext({ ...test.info().project.use, baseURL: 'http://localhost:4173', storageState: undefined });
    contexts.push(context);
    await cloud.attach(context);
    await signIn(context, U.O);
    const page = await context.newPage();
    return { page, errors: watchErrors(page) };
  }

  test('通し：作る→同期→練習の設定→一時移調→鳴らす→別名保存→書き出し→もう1台に届く→バックアップを戻す', async ({ browser, browserName }) => {
    test.setTimeout(150_000);
    const pc = await device(browser);
    const ipad = await device(browser);

    // 1. 作る：「E5通し」に C D E F
    await pc.page.goto('./');
    await pc.page.getByTestId('library-new').click();
    await pc.page.getByTestId('new-title').fill('E5通し');
    await pc.page.getByTestId('new-create').click();
    await expect(pc.page.locator('[data-testid="score"] svg')).toBeVisible();
    for (const k of ['c', 'd', 'e', 'f']) await pc.page.keyboard.press(k);
    await expect(pc.page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
    const srcId = idOf(pc.page);
    await synced(pc.page);

    // 2. 練習タブ：BPM 140・Swing 62・カウントインなし・全体ループ（AT-07の設定）
    await pc.page.getByTestId('tab-practice').click();
    await expect(pc.page.getByTestId('practice-play')).toBeVisible();
    await pc.page.getByTestId('practice-bpm').fill('140');
    await pc.page.getByTestId('practice-bpm').press('Enter');
    await pc.page.getByTestId('practice-swing-62').click();
    await pc.page.getByTestId('practice-countin-0').click();
    await pc.page.getByTestId('practice-loop-all').click();

    // 3. 一時移調：B♭（長2度下）。正本は変わらない（AT-06）
    await pc.page.getByTestId('transpose-key').selectOption({ label: 'B♭' });
    await expect(pc.page.getByTestId('semitones')).toHaveText('−2');
    expect(await pitchOf(pc.page, 0)).toBe('B♭3');
    expect(await pitchOf(pc.page, 3)).toBe('E♭4');

    // 4. 鳴らす（Chromiumだけ）：再生位置が出て、止めると消える
    if (browserName === 'chromium') {
      const play = pc.page.getByTestId('play');
      await play.click();
      await expect(play).toHaveText('■ 停止');
      await expect(pc.page.getByTestId('playhead')).toBeVisible({ timeout: 15_000 });
      await play.click();
      await expect(play).toHaveText('▶ 再生');
      await expect(pc.page.getByTestId('playhead')).toBeHidden();
    }

    // 5. 別名保存 →「E5通し（B♭）」（元のフレーズが C のままなのは 7. で見る）
    await pc.page.getByTestId('transpose-copy').click();
    await expect(pc.page.getByTestId('copy-title')).toHaveValue('E5通し（B♭）');
    await pc.page.getByTestId('confirm-yes').click();
    await expect(pc.page.getByTestId('transpose-note')).toContainText('「E5通し（B♭）」を作りました');
    await pc.page.getByTestId('open-copy').click();
    await expect(pc.page.getByTestId('practice-title')).toHaveText('E5通し（B♭）');
    const copyId = idOf(pc.page);
    expect(copyId).not.toBe(srcId);
    expect(await pitchOf(pc.page, 0)).toBe('B♭3');

    // 6. 書き出し：別名保存したフレーズのMusicXMLは調号 B♭（♭2つ）、最初の音は B♭3
    const xml = readXml(await exportXml(pc.page));
    expect(xml.fifths).toEqual([-2]);
    expect(xml.pitches.slice(0, 4)).toEqual([58, 60, 62, 63]);
    expect(xml.steps.slice(0, 4)).toEqual(['B', 'C', 'D', 'E']);
    await synced(pc.page);

    // 7. もう1台（iPad役）に2件とも届く。練習の設定は端末ごと（同期しない、判断点2）なので BPM は既定の120
    await ipad.page.goto('./');
    await expect(rows(ipad.page)).toHaveCount(2, { timeout: 15_000 });
    await ipad.page.locator(`[data-testid="phrase-row"][data-id="${copyId}"]`).getByTestId('phrase-open').click();
    await expect(ipad.page.locator('[data-testid="score"] svg')).toBeVisible();
    await ipad.page.getByTestId('tab-practice').click();
    await expect(ipad.page.getByTestId('practice-title')).toHaveText('E5通し（B♭）');
    expect(await pitchOf(ipad.page, 0)).toBe('B♭3');
    await expect(ipad.page.getByTestId('practice-bpm')).toHaveValue('120');
    await shot(ipad.page, 'copy-on-other-device');
    // 元のフレーズは C のまま（一時移調は保存も同期もされない）
    await ipad.page.goto(`./#/phrase/${encodeURIComponent(srcId)}/practice`);
    await expect(ipad.page.getByTestId('practice-title')).toHaveText('E5通し');
    await expect(notes(ipad.page)).toHaveCount(4);
    expect(await pitchOf(ipad.page, 0)).toBe('C4');
    await expect(ipad.page.getByTestId('semitones')).toHaveText('0');

    // 8. バックアップ：PC役で書き出し → iPad役で戻すと、同じ中身なので2件とも「飛ばす」（AT-12の一部）
    await pc.page.goto('./#/settings');
    const wait = pc.page.waitForEvent('download');
    await pc.page.getByTestId('backup-export').click();
    const file = await wait;
    const backup = await textOf(file);
    expect(JSON.parse(backup).phrases).toHaveLength(2);
    await ipad.page.goto('./#/settings');
    await ipad.page.getByTestId('backup-file').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer: Buffer.from(backup) });
    await expect(ipad.page.getByTestId('plan-skip')).toContainText('2件');
    await expect(ipad.page.getByTestId('backup-apply')).toBeDisabled();

    expect(pc.errors).toEqual([]);
    expect(ipad.errors).toEqual([]);
  });
});

test('AT-29：途中で調号が変わるフレーズ（X02）を半音2つ上げると、音・調号が同じ音程で動き、鳴らせる', async ({ page, browserName }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  await importFile(page, 'X02.musicxml', readFileSync(join(P4, 'X02.musicxml')));
  const before = readXml(await exportXml(page));
  expect(before.fifths.length).toBeGreaterThanOrEqual(3); // 途中で2回変わる

  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-transpose')).toBeVisible();
  await page.getByTestId('semi-up').click();
  await page.getByTestId('semi-up').click();
  await expect(page.getByTestId('semitones')).toHaveText('＋2');
  // 調号は区間ごとに描かれている
  await expect.poll(() => page.locator('[data-testid="practice-score"] .vf-keysignature').count()).toBeGreaterThanOrEqual(2);
  await shot(page, 'at29-transposed');

  if (browserName === 'chromium') {
    const play = page.getByTestId('play');
    await play.click();
    await expect(page.getByTestId('playhead')).toBeVisible({ timeout: 15_000 });
    await play.click();
    await expect(play).toHaveText('▶ 再生');
  }

  // 別名保存して書き出すと、元と同じ音程（長2度上）でそろって動いている
  await page.getByTestId('transpose-copy').click();
  await page.getByTestId('confirm-yes').click();
  await page.getByTestId('open-copy').click();
  await expect(page.getByTestId('semitones')).toHaveText('0');
  const after = readXml(await exportXml(page));
  expect(after.pitches).toEqual(before.pitches.map((p) => p + 2));
  // X02にコードはない（コードの移調は単体テスト transpose.test.ts の II–V–I 15キーで見る）
  expect(after.roots).toEqual(before.roots.map((r) => (r + 2) % 12));
  // 調号は♯2つぶん（長2度上）。8個以上になる区間は異名同音の調に直す（T1の規則）ので、±12も許す
  expect(after.fifths).toHaveLength(before.fifths.length);
  after.fifths.forEach((f, i) => expect([before.fifths[i]! + 2, before.fifths[i]! + 2 - 12]).toContain(f));
  // 音名の文字も長2度ぶん（C→D、F→G…）ずれている（同じ音程で綴った）
  const NEXT: Record<string, string> = { C: 'D', D: 'E', E: 'F', F: 'G', G: 'A', A: 'B', B: 'C' };
  const shifted = before.steps.map((s) => NEXT[s]);
  const same = after.steps.filter((s, i) => s === shifted[i]).length;
  // 異名同音に直した区間（あれば）を除いて、そろっている
  expect(same / after.steps.length).toBeGreaterThan(0.8);
  expect(errors).toEqual([]);
});

test('AT-17：一時移調した楽譜でも、再生位置の●は鳴っている音の所にある', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebKit（Linuxの自動テスト）では音源の再生が動かない。iPadのE5で確かめる');
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f', 'g', 'a', 'b', 'c']) await page.keyboard.press(k);
  await page.getByTestId('tab-practice').click();
  await expect(notes(page)).toHaveCount(8);
  await page.getByTestId('practice-bpm').fill('90');
  await page.getByTestId('practice-bpm').press('Enter');
  await page.getByTestId('practice-countin-0').click();
  await page.getByTestId('practice-metronome-off').click();
  await page.getByTestId('practice-loop-range').click();
  await page.getByTestId('practice-loop-from').selectOption({ value: '0' });
  await page.getByTestId('practice-loop-to').selectOption({ value: '1' });
  await page.getByTestId('transpose-key').selectOption({ label: 'E♭' });
  await expect(page.getByTestId('semitones')).toHaveText('＋3');
  await page.locator('[data-testid="practice-score"] [data-testid="score-svg"]').scrollIntoViewIfNeeded();

  // 音の頭の位置（横・縦の真ん中）。4分音符なので i 番目の音は 960×i Tick から
  const heads = await notes(page).evaluateAll((els) =>
    els.map((e) => {
      const r = e.querySelector('.vf-notehead')!.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }),
  );
  await page.getByTestId('play').click();
  await expect(page.getByTestId('playhead')).toBeVisible({ timeout: 15_000 });
  const samples: { at: number; x: number; y: number }[] = [];
  for (let k = 0; k < 25; k++) {
    const s = await page.evaluate(() => {
      const g = document.querySelector<HTMLElement>('[data-testid="practice-score"] [data-testid="playhead"]');
      if (!g || g.hidden || !g.dataset.at) return null;
      const r = g.getBoundingClientRect();
      return { at: Number(g.dataset.at), x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    if (s) samples.push(s);
    await page.waitForTimeout(120);
  }
  await page.getByTestId('play').click();
  expect(samples.length).toBeGreaterThan(15);
  const ats = new Set(samples.map((s) => s.at));
  expect(ats.size).toBeGreaterThan(5); // 動いている
  // ●の横の位置を「i 番目の音の頭＝0、次の音の頭＝1」の割合 p にし、鳴っている音の中の進み具合（f/960）と比べる。
  // ●の線は音の列の左の端に引くので、p は f/960 よりいつも同じだけ左（割合で約0.1〜0.3）にずれる。
  // ずれがいつも同じ（ばらつき0.15未満）で、左に0.35以内・右にはずれない（0.1未満）なら、表示は鳴っている音についてきている。
  // わざと●を半拍（480 Tick）先に描くと、右にずれて見抜ける（E5で確かめた）
  const gaps: number[] = [];
  for (const s of samples) {
    const i = Math.min(7, Math.floor(s.at / 960));
    const here = heads[i]!;
    const next = heads[i + 1];
    expect(Math.abs(s.y - here.y), `段 at=${s.at}`).toBeLessThan(80);
    if (!next || Math.abs(next.y - here.y) > 20) continue;
    gaps.push((s.x - here.x) / (next.x - here.x) - (s.at - i * 960) / 960);
  }
  expect(gaps.length).toBeGreaterThan(10);
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  expect(Math.max(...gaps) - Math.min(...gaps), `ずれ ${gaps.map((g) => g.toFixed(2)).join(' ')}`).toBeLessThan(0.15);
  expect(mean).toBeGreaterThan(-0.35);
  expect(mean).toBeLessThan(0.1);
  expect(errors).toEqual([]);
});

test('速さ（?perf）：移調0.5秒以内・再生開始0.3秒以内が、画面右下に出る（NFR-P06・P07）', async ({ page, browserName }) => {
  await page.goto('./?perf');
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-create').click();
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  for (const k of ['c', 'd', 'e', 'f', 'g', 'a', 'b', 'c']) await page.keyboard.press(k);
  await page.getByTestId('tab-practice').click();
  for (const label of ['B♭', 'E♭', 'F♯', 'D♭', 'A']) await page.getByTestId('transpose-key').selectOption({ label });
  await expect(page.getByTestId('perf-transpose')).toContainText('（5回）');
  const tr = await page.evaluate(() => (window as unknown as { __jplPerf: { transpose: number[] } }).__jplPerf.transpose);
  expect(Math.max(...tr)).toBeLessThan(500);
  console.log(`[速さ ${test.info().project.name}] 移調 最大 ${Math.round(Math.max(...tr))}ms（${tr.length}回）`);

  if (browserName === 'chromium') {
    // 1回目は音源の読み込みを含むので、準備ができた2回目で測る（基準は「音源の準備後」）
    const play = page.getByTestId('play');
    await play.click();
    await expect(page.getByTestId('perf-play')).toBeVisible({ timeout: 15_000 });
    await play.click();
    await expect(play).toHaveText('▶ 再生');
    await play.click();
    await expect(page.getByTestId('perf-play')).toContainText('（2回）', { timeout: 15_000 });
    await play.click();
    const ps = await page.evaluate(() => (window as unknown as { __jplPerf: { play: number[] } }).__jplPerf.play);
    expect(ps[ps.length - 1]!).toBeLessThan(300);
    console.log(`[速さ ${test.info().project.name}] 再生開始 1回目 ${Math.round(ps[0]!)}ms・2回目 ${Math.round(ps[ps.length - 1]!)}ms`);
  }
  await shot(page, 'perf');
});
