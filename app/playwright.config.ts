import { defineConfig, devices } from '@playwright/test';

// 画面の自動確認。PC幅・iPad横・iPad縦の3つで同じテストを回す。
// iPadの大きさは守谷さんのiPad Air 13インチ（M2）の画面（CSSピクセル）に合わせる。
// WebKit（Safariのエンジン）：PW_WEBKIT=1 のときだけ、iPad横の大きさで全部のテストを回す（Phase 2設計§1）。
//   GitHubの自動テストでは毎回回す。Claudeの作業場所にはWebKitを入れられないので、ここでは回さない。
const webkit = process.env.PW_WEBKIT === '1';
export default defineConfig({
  testDir: 'test/e2e',
  outputDir: 'test-results',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  // F1から：一度もログインしていない端末はログイン画面から始まるので、ふだんのテストは「前にログインした人がいる端末」で始める
  // （ログインの記録はないので通信はしない。端末のDBは jpl-user-<その人>）。同期のテストは test/e2e/fake-cloud.ts でログインした状態を作る
  use: { baseURL: 'http://localhost:4173', trace: 'off', storageState: 'test/e2e/signed-in.json' },
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'pc', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    {
      name: 'ipad-landscape',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 1024 }, hasTouch: true, isMobile: false },
    },
    {
      name: 'ipad-portrait',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 1366 }, hasTouch: true, isMobile: false },
    },
    ...(webkit
      ? [
          {
            name: 'webkit-ipad-landscape',
            // 指の操作のまね（CDP）はChromiumにしかない。タッチの検証はChromiumのiPad横・縦と実機で行う
            testIgnore: ['**/touch.spec.ts', '**/touch-at01.spec.ts'],
            use: { ...devices['Desktop Safari'], viewport: { width: 1366, height: 1024 }, hasTouch: true, isMobile: false },
          },
        ]
      : []),
  ],
});
