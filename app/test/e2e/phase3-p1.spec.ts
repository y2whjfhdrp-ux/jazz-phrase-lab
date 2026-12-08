// Phase 3 P1：再生の本番化。音を出す所はChromiumで確かめる（WebKitはLinuxで音源の再生が動かない。耳で聴く確認はiPadのE5）。
//  - 速回しで音にして、発音の間隔の誤差が5 ms以内・抜けも余りも0（POC-06の基準。途中の変更・ループつき）
//  - 再生開始：ボタンを押してから最初の音まで0.3秒以内（NFR-P07。音源を読み込んだ2回目から）
//  - 実時間で出力を拾って測るのは手元で1回だけ（JPL_REALTIME=1 のとき。判断点2）
import { expect, test } from '@playwright/test';
import { newPhrase } from './helpers';

interface CheckResult {
  id: string;
  expected: number;
  detected: number;
  missing: number;
  extra: number;
  intervalP95Ms: number | null;
  intervalMaxMs: number | null;
}
type Check = { offline(): Promise<CheckResult[]>; realtime(): Promise<CheckResult> };

// 実時間の測定はボタンを押さずに音を鳴らすので、Chromiumの自動再生の制限を外す（手元で回すときだけ。WebKitはこの指定で起動できない）
if (process.env.JPL_REALTIME) test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test('速回し：予定どおりの時刻に音が出る（間隔の誤差5 ms以内、抜け・余り0）', async ({ page, browserName }, info) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音を作れない。iPadのE5で聴いて確かめる');
  test.skip(info.project.name !== 'pc', '画面の大きさに関係しないので、PC幅だけで回す');
  await page.goto('/?audiocheck');
  await page.waitForFunction(() => '__jplAudioCheck' in window);
  const results = await page.evaluate(() => (window as unknown as { __jplAudioCheck: Check }).__jplAudioCheck.offline());
  console.log(results.map((r) => `${r.id}: ${r.detected}/${r.expected} p95 ${r.intervalP95Ms} ms max ${r.intervalMaxMs} ms`).join('\n'));
  expect(results).toHaveLength(10);
  for (const r of results) {
    expect(r.expected, r.id).toBeGreaterThan(20);
    expect([r.missing, r.extra], r.id).toEqual([0, 0]);
    expect(r.intervalMaxMs!, r.id).toBeLessThanOrEqual(5);
  }
});

test('実時間：途中でBPMを変えても、間隔の誤差5 ms以内（手元で1回だけ）', async ({ page, browserName }, info) => {
  test.skip(!process.env.JPL_REALTIME, '自動テストのマシンでは音の時計が不安定なので、手元のPCで JPL_REALTIME=1 のときだけ回す');
  test.skip(browserName === 'webkit' || info.project.name !== 'pc');
  test.setTimeout(60_000);
  await page.goto('/?audiocheck');
  await page.waitForFunction(() => '__jplAudioCheck' in window);
  const r = await page.evaluate(() => (window as unknown as { __jplAudioCheck: Check }).__jplAudioCheck.realtime());
  console.log(JSON.stringify(r));
  expect([r.missing, r.extra]).toEqual([0, 0]);
  expect(r.intervalMaxMs!).toBeLessThanOrEqual(5);
});

test('再生開始：押してから最初の音まで0.3秒以内（NFR-P07）', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit（Linuxの自動テスト）では音源の再生が動かない。iPadのE5で確かめる');
  await newPhrase(page);
  await page.goto(page.url().replace('#', '?perf#'));
  await expect(page.getByTestId('edit-tab')).toBeVisible();
  // 編集タブは読み込み中にも出るので、楽譜が描かれる（＝キー入力を受け付け始めた）まで待つ（helpers.ts の newPhrase と同じ）
  await expect(page.locator('[data-testid="score"] svg')).toBeVisible();
  for (const k of ['c', 'd', 'e']) await page.keyboard.press(k);
  // 音が3つ入ったのを確かめてから鳴らす（休符だけだと音が出ず、測れない）
  await expect(page.locator('[data-testid="score"] [data-note-id]:not([data-rest])')).toHaveCount(3);
  // 1回目は音源を読み込む（約1 MB）。止めて、2回目を測る
  await page.getByTestId('play').click();
  await expect(page.getByTestId('playhead')).toBeVisible({ timeout: 10000 });
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveText('▶ 再生');
  await expect(page.getByTestId('playhead')).toBeHidden();
  await page.getByTestId('play').click();
  await expect(page.getByTestId('playhead')).toBeVisible();
  const read = () => page.evaluate(() => (window as unknown as { __jplPerf: { play: number[] } }).__jplPerf.play.slice());
  await expect.poll(async () => (await read()).length).toBe(2);
  const play = await read();
  console.log('再生開始(ms)', play);
  expect(play[1]!).toBeLessThanOrEqual(300);
  await page.getByTestId('play').click();
});
