// Phase 5 M2：練習の記録（設計§4.2、practice/log.ts）。
// 練習タブで鳴らすと端末のDBの表 practice_events に1行足し、習熟度の下に「今のキー：最後に練習した日・回数」を出す。
// 5秒より短い再生・編集タブの再生は記録しない。12キーはキーごとに1行。
// 音を鳴らす所はChromiumだけ（WebKitはLinuxで音源の再生が動かない。iPadの確認はE7）。
import { expect, test, type Page } from '@playwright/test';
import { newPhrase, USER_DB } from './helpers';

const shot = (page: Page, name: string, project: string) => page.screenshot({ path: `test-results/screens/m2-${name}-${project}.png`, fullPage: true });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** C4 D4 E4 F4 を入れて、練習タブへ */
async function practiceWithNotes(page: Page) {
  await newPhrase(page);
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await page.getByTestId('tab-practice').click();
  await expect(page.getByTestId('practice-mastery')).toBeVisible();
}

/** 端末のDBの練習の記録（全部） */
async function rows(page: Page) {
  return page.evaluate(
    (name) =>
      new Promise<Record<string, unknown>[]>((ok, ng) => {
        const req = indexedDB.open(name);
        req.onerror = () => ng(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('practice_events').objectStore('practice_events').getAll();
          get.onsuccess = () => {
            ok(get.result as Record<string, unknown>[]);
            db.close();
          };
          get.onerror = () => ng(get.error);
        };
      }),
    USER_DB,
  );
}

/** 日本時間の今日（「12月11日」） */
const today = () => new Date().toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'long', day: 'numeric' });

test('記録がないときは「まだ練習の記録がありません」。一時移調すると、見ているキーの1行になる', async ({ page }, info) => {
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  const last = page.getByTestId('mastery-last');
  await expect(last).toHaveText('C：まだ練習の記録がありません');
  await page.getByTestId('transpose-key').selectOption({ label: 'B♭' });
  await expect(last).toHaveText('B♭：まだ練習の記録がありません');
  await expect(last).toHaveAttribute('data-pc', '10');
  await shot(page, 'empty', info.project.name);
  expect(errors).toEqual([]);
});

test('練習タブで5秒以上鳴らすと1行。5秒より短い再生・編集タブの再生は記録しない', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音源の再生が動かない。iPadのE7で確かめる');
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  await page.getByTestId('practice-bpm').fill('100');
  await page.getByTestId('practice-bpm').press('Enter');
  await page.getByTestId('practice-countin-0').click();
  const play = page.getByTestId('play');
  const last = page.getByTestId('mastery-last');

  // 6秒鳴らして止める
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(6000);
  await play.click();
  await expect(last).toHaveText(`C：最後に練習 ${today()}・計1回`);
  await shot(page, 'one', info.project.name);

  // 1秒だけ鳴らして止める（押し間違い）
  await play.click();
  await page.waitForTimeout(1000);
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'false');

  // 編集タブで6秒鳴らす
  await page.getByTestId('tab-edit').click();
  await page.getByTestId('play').click();
  await page.waitForTimeout(6000);
  await page.getByTestId('play').click();
  await page.getByTestId('tab-practice').click();
  await expect(last).toHaveText(`C：最後に練習 ${today()}・計1回`);

  const all = await rows(page);
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ kind: 'play', key: 0, bpm: 100, completed: false, plays: 1 });
  expect(typeof all[0]!.device).toBe('string');
  expect(all[0]!.seconds as number).toBeGreaterThanOrEqual(5);
  expect(all[0]!.seconds as number).toBeLessThan(10);
  expect(errors).toEqual([]);
});

test('12キー練習はキーごとに1行。鳴っている間は今のキーの1行を出す。短いキーの行は捨てる', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音源の再生が動かない');
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  await practiceWithNotes(page);
  // 1キー＝1小節＝6秒（BPM 40）、カウントインなし、各キー1回、半音上がる順
  await page.getByTestId('practice-bpm').fill('40');
  await page.getByTestId('practice-bpm').press('Enter');
  await page.getByTestId('practice-countin-0').click();
  await page.getByTestId('practice-loop-range').click();
  await page.getByTestId('practice-loop-from').selectOption({ value: '0' });
  await page.getByTestId('practice-loop-to').selectOption({ value: '0' });
  const tw = page.getByTestId('practice-twelve');
  await tw.getByTestId('twelve-on').click();
  await tw.getByTestId('twelve-order-up').click();
  await tw.getByTestId('twelve-repeat-down').click(); // 2→1回
  const last = page.getByTestId('mastery-last');

  await page.getByTestId('play').click();
  await expect(tw.getByTestId('twelve-now')).toHaveText('1/12 C', { timeout: 10000 });
  await expect(tw.getByTestId('twelve-now')).toHaveText('2/12 D♭', { timeout: 10000 });
  // 鳴っている間は今のキー（D♭）の1行。Cの行は書き終わっている
  await expect(last).toHaveText('D♭：まだ練習の記録がありません');
  await expect.poll(async () => (await rows(page)).length).toBe(1);
  await shot(page, 'twelve', info.project.name);
  // D♭に入ってすぐ止める（D♭の行は5秒より短いので捨てる）
  await page.getByTestId('play').click();
  await expect(last).toHaveText(`C：最後に練習 ${today()}・計1回`);

  const all = await rows(page);
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ kind: 'twelve', key: 0, bpm: 40, plays: 1, completed: true });
  expect(all[0]!.seconds as number).toBeGreaterThanOrEqual(5);
  expect(errors).toEqual([]);
});
