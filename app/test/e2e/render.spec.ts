// B1 描画の本番化：POC-02の検証ケース（R01〜R15）を新しい描画部品で確かめる。
// 検証ページ（test/e2e/render/harness.html）を、このテストの中で起こしたVite（開発用サーバー）で開く。
// 描画の結果は画面の幅に左右されないので、PC幅の1つでだけ回す。
import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import type { HitMap, RenderOptions } from '../../src/render/types';

let server: ViteDevServer;
let base = '';

test.beforeAll(async () => {
  server = await createServer({ server: { port: 4191, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  base = server.resolvedUrls!.local[0]!;
});
test.afterAll(async () => {
  await server?.close();
});
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'pc', '描画の検証はPC幅だけで回す');
});

type Opts = Partial<RenderOptions> & { portWidth?: number };
interface Shown {
  ms: number;
  width: number;
  height: number;
  rows: number;
  hits: HitMap;
}
interface Check {
  id: string;
  found: string | null;
  soundId: string | null;
  at: number | null;
}

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}test/e2e/render/harness.html`);
  await page.waitForFunction(() => (window as unknown as { JPL?: unknown }).JPL);
  return errors;
}
const show = (page: Page, name: string, o: Opts = {}) =>
  page.evaluate(([n, o]) => (window as any).JPL.show(n, o) as Shown, [name, o] as const);
const verify = (page: Page) => page.evaluate(() => (window as any).JPL.verifyHits() as Check[]);
const count = (page: Page, sel: string) => page.evaluate((s) => (window as any).JPL.count(s) as number, sel);

const ALL = [
  'R01', 'R01bass', 'R02', 'R03', 'R04', 'R04after', 'R05', 'R06',
  'R07a', 'R07b', 'R07c', 'R07d', 'R07e', 'R07f', 'R07g', 'R07h', 'R07i', 'R07j',
  'R08before', 'R08', 'R09', 'R10', 'R10F', 'R11x1', 'R11x4', 'R11x8', 'R11x16', 'R12',
  'X01', 'X02', 'X03', 'X04', 'X05', 'B1tie', 'B1beam', 'B1trip',
];

test('座標照合：全ケース×2つの表示×2つの幅×3つの倍率で、符頭の中心から同じ音符が返る', async ({ page }) => {
  const errors = await open(page);
  let points = 0;
  const bad: string[] = [];
  for (const layout of ['wrap', 'line'] as const)
    for (const width of [960, 640])
      for (const zoom of [0.75, 1, 1.5])
        for (const name of ALL) {
          await show(page, name, { layout, width, zoom });
          for (const c of await verify(page)) {
            points++;
            if (c.found !== c.id) bad.push(`${name} ${layout} ${width} ${zoom}: ${c.id} → ${c.found}`);
          }
        }
  expect(bad).toEqual([]);
  // POC-02の119点より多い（前打音・X01〜X05・一段表示を足した）
  expect(points).toBeGreaterThan(119 * 12);
  console.log(`座標照合 ${points}点`);
  expect(errors).toEqual([]);
});

test('R01 音部記号：符頭の高さから音の位置（線か間）を読み戻せる', async ({ page }) => {
  await open(page);
  for (const [name, want] of [
    ['R01', ['C4', 'E4', 'A5', 'C6']],
    ['R01bass', ['C4', 'A3', 'E2', 'C2']],
  ] as const) {
    for (const zoom of [0.75, 1.5]) {
      const s = await show(page, name, { zoom });
      const clef = name === 'R01' ? 'treble' : 'bass';
      const got = await page.evaluate(
        ([hits, clef]) => {
          const J = (window as any).JPL;
          return hits.notes.map((n: any) => {
            const p = J.pitchAt(hits.rows[n.row], n.y + n.h / 2, clef);
            return `${p.step}${p.octave}`;
          });
        },
        [s.hits, clef] as const,
      );
      expect(got).toEqual(want);
    }
  }
});

test('R02 音価・休符：12小節で音符63・休符63、全休符は小節全体の休み', async ({ page }) => {
  await open(page);
  const s = await show(page, 'R02');
  expect(s.hits.notes.filter((n) => !n.rest)).toHaveLength(63);
  expect(s.hits.notes.filter((n) => n.rest)).toHaveLength(63);
});

test('R03 三連符：「3」が1つ、付点が2つ、終端3840', async ({ page }) => {
  await open(page);
  const s = await show(page, 'R03');
  expect(await count(page, '.vf-jpl-tuplet')).toBe(1);
  expect(s.hits.notes.map((n) => n.at)).toEqual([0, 320, 640, 960, 1680, 1920, 3360]);
  expect(s.hits.columns.at(-1)!.at).toBe(3840);
});

test('R04 異名同音：D♯とE♭、綴り替え後の連続E♭は別の音符', async ({ page }) => {
  await open(page);
  const a = await show(page, 'R04');
  expect(await count(page, '[data-acc]')).toBe(2);
  const b = await show(page, 'R04after');
  const heads = b.hits.notes.filter((n) => !n.rest);
  expect(heads.map((n) => [n.id, n.at])).toEqual([
    ['n0', 0],
    ['n1', 120],
    ['n4', 960],
  ]);
  expect(await count(page, '.vf-jpl-tie')).toBe(0);
  expect(a.hits.notes.length).toBe(b.hits.notes.length);
});

test('R05 小節をまたぐタイと拍の途中のコード：タイ1本、両片は同じ音（n1）、C△7は2つの符頭の真ん中', async ({ page }) => {
  await open(page);
  const s = await show(page, 'R05');
  expect(await count(page, '.vf-jpl-tie')).toBe(1);
  const heads = s.hits.notes.filter((n) => !n.rest);
  expect(heads.map((n) => [n.soundId, n.at])).toEqual([
    ['n1', 2880],
    ['n1', 3840],
    ['n2', 4800],
  ]);
  const chords = await page.evaluate(() =>
    [...document.querySelectorAll('.chord')].map((t) => [t.getAttribute('data-text'), (t as SVGGraphicsElement).getBBox().x]),
  );
  expect(chords.map((c) => c[0])).toEqual(['G7', 'C△7']);
  const mid = (heads[1]!.x + heads[2]!.x) / 2;
  expect(Math.abs((chords[1]![1] as number) - mid)).toBeLessThanOrEqual(2);
  expect(s.hits.chords.map((c) => c.at)).toEqual([0, 4320]);
});

test('R06 前打音・奏法・スラー：小音符4つは主音を指し、奏法3つ、スラー1本（C→E）', async ({ page }) => {
  await open(page);
  const s = await show(page, 'R06');
  const graces = s.hits.notes.filter((n) => n.graceOf);
  expect(graces.map((g) => g.graceOf)).toEqual(['n1', 'n2', 'n2', 'n2']);
  const main = s.hits.notes.filter((n) => !n.graceOf);
  expect(main.map((n) => n.at)).toEqual([0, 960, 1920, 2880]);
  // 小音符は主音より小さく、主音より左に、左から順に並ぶ
  for (const g of graces) {
    const m = main.find((n) => n.id === g.graceOf)!;
    expect(g.w).toBeLessThan(m.w);
    expect(g.x + g.w).toBeLessThan(m.x);
  }
  const three = graces.slice(1);
  expect(three[0]!.x).toBeLessThan(three[1]!.x);
  expect(three[1]!.x).toBeLessThan(three[2]!.x);
  expect(await count(page, '[data-artic]')).toBe(3);
  expect(await count(page, '.vf-jpl-slur')).toBe(1);
  expect(await page.locator('.vf-jpl-slur').getAttribute('data-slur-from')).toBe('n0');
  expect(await page.locator('.vf-jpl-slur').getAttribute('data-slur-to')).toBe('n2');
  // 臨時記号：前打音の C♯・F♯・F♮・D♯ の4つ
  expect(await count(page, '[data-acc]')).toBe(4);
});

test('R07 拍子10種類：拍子記号が1つ、音の数、小節の終わりのTick', async ({ page }) => {
  await open(page);
  const want: Record<string, [number, number]> = {
    R07a: [2, 3840], R07b: [2, 1920], R07c: [3, 2880], R07d: [4, 3840], R07e: [5, 4800],
    R07f: [7, 6720], R07g: [6, 2880], R07h: [7, 3360], R07i: [9, 4320], R07j: [12, 5760],
  };
  for (const [name, [n, end]] of Object.entries(want)) {
    const s = await show(page, name);
    expect(await count(page, '.vf-timesignature')).toBe(1);
    expect(s.hits.notes).toHaveLength(n);
    expect(s.hits.columns.at(-1)!.at).toBe(end);
  }
});

/** 連桁ごとに、その下にある符頭の数（小節ごと） */
async function beamSizes(page: Page, hits: HitMap) {
  const boxes = await page.evaluate(() => {
    const svg = document.querySelector('#sheet svg')!.getBoundingClientRect();
    return [...document.querySelectorAll('.vf-beam')].map((b) => {
      const r = b.getBoundingClientRect();
      return [r.left - svg.left, r.right - svg.left] as const;
    });
  });
  return boxes.map(([l, r]) => {
    const ns = hits.notes.filter((n) => !n.rest && n.x + n.w / 2 > l - 8 && n.x + n.w / 2 < r + 8);
    return { measure: ns[0]!.measure, size: ns.length };
  });
}

test('R08 7/8の連桁：既定は2＋2＋3、小節ごとの設定で3＋2＋2', async ({ page }) => {
  await open(page);
  let s = await show(page, 'R08before');
  expect((await beamSizes(page, s.hits)).map((b) => b.size)).toEqual([2, 2, 3, 2, 2, 3]);
  s = await show(page, 'R08');
  expect((await beamSizes(page, s.hits)).map((b) => b.size)).toEqual([2, 2, 3, 3, 2, 2]);
  expect(s.hits.notes.map((n) => n.at)).toEqual(Array.from({ length: 14 }, (_, i) => i * 480));
});

test('連桁：4/4の16分は1拍ずつ、8分は2拍ずつつなぐ', async ({ page }) => {
  await open(page);
  const s = await show(page, 'B1beam');
  expect((await beamSizes(page, s.hits)).map((b) => b.size)).toEqual([4, 4, 4]);
});

test('連桁：連符を含む半小節は1拍ごとに切る（8分2つ｜3連符）。連符のない半小節は8分4つのまま', async ({ page }) => {
  await open(page);
  const s = await show(page, 'B1trip');
  expect((await beamSizes(page, s.hits)).map((b) => b.size)).toEqual([2, 3, 4, 4, 3, 2]);
});

test('R09 途中の拍子変更：拍子記号3つ、Dは小節線でタイ、鳴る音は4つのまま、終端13440', async ({ page }) => {
  await open(page);
  const s = await show(page, 'R09');
  expect(await count(page, '.vf-timesignature')).toBe(3);
  expect(s.hits.columns.at(-1)!.at).toBe(13440);
  // 分け直しの規則で、Dは小節線で・EとFは7/8の拍のまとまり（2＋2＋3）の境目で分かれる。
  // 片がいくつに分かれても、鳴る音は元の4つで、タイの数＝片の数−鳴る音の数
  const heads = s.hits.notes.filter((n) => !n.rest);
  const sounds = [...new Set(heads.map((n) => n.soundId))];
  expect(sounds).toEqual(['n0', 'n1', 'n2', 'n3']);
  expect(await count(page, '.vf-jpl-tie')).toBe(heads.length - sounds.length);
  expect(heads.filter((n) => n.soundId === 'n1').map((n) => n.at)).toEqual([3840, 6720]);
});

test('R10 途中の調号変更：2小節目の頭に♯1つ。F♮は2・3小節目にナチュラル', async ({ page }) => {
  await open(page);
  await show(page, 'R10');
  expect(await count(page, '.vf-keysignature')).toBe(2);
  expect(await count(page, '[data-acc]')).toBe(0);
  await show(page, 'R10F');
  expect(await count(page, '[data-acc]')).toBe(2);
});

test('R11 折り返し：16小節は狭い幅で複数段、広げると段が減る。小節の順は変わらない', async ({ page }) => {
  await open(page);
  const wide = await show(page, 'R11x16', { width: 960 });
  const narrow = await show(page, 'R11x16', { width: 640 });
  expect(narrow.rows).toBeGreaterThan(wide.rows);
  for (const s of [wide, narrow]) {
    expect(s.hits.rows.flatMap((r) => r.measures)).toEqual(Array.from({ length: 16 }, (_, i) => i));
    expect(s.hits.notes.filter((n) => !n.rest)).toHaveLength(80);
    expect(s.hits.rows.at(-1)!.to).toBe(61440);
    // 段の帯は縦に重ならず並ぶ
    s.hits.rows.forEach((r, i) => i && expect(r.y0).toBe(s.hits.rows[i - 1]!.y1));
  }
  expect(await count(page, '.vf-jpl-tuplet')).toBe(16);
});

test('R12 弱起＋16小節：最初の小節線は480、65符頭、最後のF4は60960でアクセント、G7あり', async ({ page }) => {
  await open(page);
  const s = await show(page, 'R12');
  const heads = s.hits.notes.filter((n) => !n.rest);
  expect(heads).toHaveLength(65);
  expect(heads[1]!.at).toBe(480);
  expect(heads.at(-1)!.at).toBe(60960);
  expect(s.hits.rows.at(-1)!.to).toBe(61920);
  expect(s.hits.chords.map((c) => c.at)).toEqual([58080]);
  expect(await count(page, '[data-artic]')).toBe(1);
});

test('R13 一段表示と倍率：1段に全部並び、倍率に比例して横に伸びる。スクロールしても最後まで選べる', async ({ page }) => {
  await open(page);
  const widths: number[] = [];
  for (const zoom of [0.75, 1, 1.5]) {
    const s = await show(page, 'R11x16', { layout: 'line', width: 640, zoom });
    expect(s.rows).toBe(1);
    expect(s.width).toBeGreaterThan(640);
    widths.push(s.width);
    // 左端・真ん中（9小節目の頭）・最後の符頭までスクロールして選ぶ
    const checks = await verify(page);
    expect(checks.every((c) => c.found === c.id)).toBe(true);
  }
  expect(widths[1]! / widths[0]!).toBeCloseTo(1 / 0.75, 1);
  expect(widths[2]! / widths[1]!).toBeCloseTo(1.5, 1);
  // 倍率は75〜150%に収める
  const big = await show(page, 'R11x16', { layout: 'line', width: 640, zoom: 3 });
  expect(big.width).toBeCloseTo(widths[2]!, 0);
});

test('R14 段をまたぐタイ：前の段の終わりと次の段の頭の2つの弧、両片は同じ音。段の頭の弧は長め', async ({ page }) => {
  await open(page);
  for (const zoom of [0.75, 1, 1.5]) {
    const s = await show(page, 'R05', { width: 300 * zoom, zoom });
    expect(s.rows).toBe(2);
    expect(await count(page, '.vf-jpl-tie')).toBe(2);
    const parts = await page.evaluate(() =>
      [...document.querySelectorAll('.vf-jpl-tie')].map((t) => [t.getAttribute('data-part'), t.getBoundingClientRect().width]),
    );
    expect(parts.map((p) => p[0])).toEqual(['end', 'start']);
    // 段の頭の弧：POCでは約10pxで見落としやすかった。20px（倍率1のとき）以上にする
    expect(parts[1]![1] as number).toBeGreaterThanOrEqual(20 * zoom);
    const b3 = s.hits.notes.filter((n) => n.soundId === 'n1');
    expect(b3.map((n) => [n.row, n.at])).toEqual([
      [0, 2880],
      [1, 3840],
    ]);
  }
});

test('対応表の道具：段・時間の列・音高の読み戻し', async ({ page }) => {
  await open(page);
  const s = await show(page, 'R11x16', { width: 640 });
  const out = await page.evaluate((hits) => {
    const J = (window as any).JPL;
    const r1 = hits.rows[1]!;
    const first = hits.notes.find((n: any) => n.row === 1)!;
    return {
      row: J.rowAt(hits, r1.topLineY + 5),
      above: J.rowAt(hits, -50),
      time: J.timeAt(hits, first.x, 1),
      locate: J.locate(hits, first.at).row,
      none: J.noteAt(hits, 1, 1) ?? null,
    };
  }, s.hits);
  expect(out.row).toBe(1);
  expect(out.above).toBe(0);
  expect(out.time).toBe(s.hits.rows[1]!.from);
  expect(out.locate).toBe(1);
  expect(out.none).toBeNull();
});

test('ダークでも加線・コードが明るい色で描かれる', async ({ page }) => {
  await open(page);
  await show(page, 'X04', { theme: 'dark' });
  const fills = await page.evaluate(() => [...document.querySelectorAll('.chord')].map((t) => t.getAttribute('fill')));
  expect(new Set(fills)).toEqual(new Set(['#f1ece2']));
  const ledger = await page.evaluate(() =>
    [...document.querySelectorAll('.vf-stavenote')].every((p) => p.getAttribute('fill') === '#f1ece2'),
  );
  expect(ledger).toBe(true);
});

test('R15 描画時間：16小節を折り返し・一段で各30回、すべて1秒以内', async ({ page }) => {
  await open(page);
  for (const layout of ['wrap', 'line'] as const) {
    for (let i = 0; i < 3; i++) await show(page, 'R11x16', { layout });
    const times: number[] = [];
    for (let i = 0; i < 30; i++) times.push((await show(page, 'R11x16', { layout })).ms);
    times.sort((a, b) => a - b);
    console.log(`${layout}: 中央値 ${times[15]!.toFixed(1)} ms、最大 ${times[29]!.toFixed(1)} ms`);
    expect(times[29]!).toBeLessThan(1000);
  }
});
