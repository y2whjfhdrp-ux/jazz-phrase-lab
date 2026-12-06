// E2：Phase 1の受入。ほかのテストで画面から通していなかった受入項目を、画面から一通り確かめる。
//   NFR-P04 … 音を入れてから画面に出るまで100ms以内（?perf の計測を読む）
//   AT-27   … 10種類の拍子で、入力 → 描画 → 再生 → 保存（再読み込みで同じ）
//   AT-03   … 4/4の4拍目に2分音符 → 2つの4分音符にタイで分かれ、鳴るのは1回
// 受入表（docs/phase1-acceptance.md）から、このファイルの各テストを指している。
import { expect, test, type Page } from '@playwright/test';
import { parseScore } from '../../src/core/model/check';
import type { Score } from '../../src/core/model/score';
import { METERS } from '../../src/core/model/tick';
import { buildTimeline } from '../../src/core/timeline/timeline';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

/** 一覧から新しいフレーズを作って編集画面へ。url に ?perf を付けると速さを測る */
async function create(page: Page, { url = './', time = '4/4', measures = '4' } = {}) {
  await page.goto(url);
  await page.getByTestId('library-new').click();
  await page.getByTestId('new-time').selectOption(time);
  await page.getByTestId('new-measures').selectOption(measures);
  await page.getByTestId('new-create').click();
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み');
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
}

/** 保存データを直接読む（IndexedDB） */
async function savedScore(page: Page): Promise<Score> {
  await expect(page.getByTestId('save-status')).toHaveText('● 保存済み', { timeout: 5000 });
  const raw = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, ng) => {
      const r = indexedDB.open('jpl-user-00000000-0000-4000-8000-00000000000a');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    const all = await new Promise<{ score: unknown }[]>((ok, ng) => {
      const r = db.transaction('phrases').objectStore('phrases').getAll();
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    db.close();
    return all[0]!.score;
  });
  // 保存データの検査（読み込むときと同じもの）も通ること
  const parsed = parseScore(raw);
  expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
  return raw as Score;
}

const heads = (page: Page) => page.locator('[data-testid="score"] [data-note-id]:not([data-rest])');

test('NFR-P04：16小節のフレーズに音を48個入れて、どれも100ms以内に画面に出る', async ({ page, browserName }) => {
  // 速さの基準はChromium（PC）と実機のiPadで測る。GitHubの仮想マシン上のWebKitは実機より遅く、基準にならない
  test.skip(browserName === 'webkit', 'WebKit（GitHubの仮想マシン）の速さはiPadの速さの目安にならない');
  const errors = watchErrors(page);
  await create(page, { url: './?perf', measures: '16' });
  await expect(page.getByTestId('perf-meter')).toBeVisible();
  await page.getByTestId('perf-reset').click();
  // 8分音符で C D E F G A B C を6回（＝6小節分）。1音ずつ、画面に出るのを待ってから次へ
  await page.keyboard.press('4');
  const keys = 'cdefgabc'.split('');
  for (let i = 0; i < 48; i++) {
    await page.keyboard.press(keys[i % 8]!);
    await expect.poll(() => page.evaluate(() => (window as any).__jplPerf.input.length)).toBe(i + 1);
  }
  const { input, render } = await page.evaluate(() => (window as any).__jplPerf as { input: number[]; render: number[] });
  const sorted = [...input].sort((a, b) => a - b);
  console.log(`入力→表示：中央値 ${sorted[24]!.toFixed(1)} ms、最大 ${sorted[47]!.toFixed(1)} ms／描画の最大 ${Math.max(...render).toFixed(1)} ms`);
  expect(sorted[47]!).toBeLessThan(100);
  await expect(heads(page)).toHaveCount(48);
  expect(errors).toEqual([]);
});

test('?perf を付けないときは、速さの表示は出ない', async ({ page }) => {
  await create(page);
  await expect(page.getByTestId('perf-meter')).toHaveCount(0);
});

for (const time of METERS) {
  test(`AT-27：${time} で入力 → 描画 → 再生 → 保存 → 再読み込みで同じ`, async ({ page, browserName }) => {
    const errors = watchErrors(page);
    await create(page, { time });
    // 拍子記号が1つ描かれる
    await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
    // 8分で C D E F G と入れる（どの拍子でも1小節目から入る長さ）
    await page.keyboard.press('4');
    for (const k of 'cdefg') await page.keyboard.press(k);
    await expect(heads(page)).toHaveCount(5);
    const before = await savedScore(page);
    expect(before.measures.every((m) => m.time === time)).toBe(true);
    expect(before.events.filter((e) => 'pitch' in e && e.pitch).map((e) => e.at)).toEqual([0, 480, 960, 1440, 1920]);

    // 再生：再生位置の線が出て、止められる。鳴る音は5つ
    const tl = buildTimeline(before, { bpm: 120 });
    expect(tl.notes.filter((n) => n.kind === 'note')).toHaveLength(5);
    // WebKit（Linuxの自動テスト）では音源の再生が動かないので、再生の確かめはChromiumと実機のiPadだけ
    if (browserName !== 'webkit') {
      await page.getByTestId('play').click();
      await expect(page.getByTestId('playhead')).toBeVisible({ timeout: 10000 });
      await page.getByTestId('play').click();
      await expect(page.getByTestId('play')).toHaveText('▶ 再生');
    }

    // 再読み込みしても同じ
    await page.reload();
    await expect(heads(page)).toHaveCount(5);
    expect(await savedScore(page)).toEqual(before);
    await expect(page.getByTestId('message')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('AT-03：4/4の4拍目に2分音符 → 4分2つにタイで分かれ、鳴るのは1回（再発音なし）', async ({ page }) => {
  const errors = watchErrors(page);
  await create(page);
  // 4分で C C C、2分で D（4拍目から）
  await page.keyboard.press('5');
  for (const k of 'ccc') await page.keyboard.press(k);
  await page.keyboard.press('6');
  await page.keyboard.press('d');
  const s = await savedScore(page);
  const ds = s.events.filter((e) => 'pitch' in e && e.pitch?.step === 'D');
  expect(ds.map((e) => [e.at, e.len])).toEqual([
    [2880, 960],
    [3840, 960],
  ]);
  // 1つ目から2つ目へタイ
  expect((ds[0] as { tie?: unknown }).tie).toEqual({ start: true, stop: false });
  expect((ds[1] as { tie?: unknown }).tie).toMatchObject({ stop: true });
  // 鳴らす予定：Dは1回だけ、長さは2拍分（120BPMで1秒）
  const tl = buildTimeline(s, { bpm: 120 });
  const dNotes = tl.notes.filter((n) => n.kind === 'note' && n.midi === 62);
  expect(dNotes).toHaveLength(1);
  expect(dNotes[0]!.dur).toBeCloseTo(1, 2);
  expect(dNotes[0]!.ids).toHaveLength(2);
  expect(errors).toEqual([]);
});
