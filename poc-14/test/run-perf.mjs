// POC-14 startup and size (spec §5.3 S1, S2) in Chromium. Cold (empty cache) and warm (second open),
// on the local network and with a throttled line close to a phone tether (10 Mbps down, 100 ms round trip).
// Usage: node poc-14/test/run-perf.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await serve(0);
const url = `http://localhost:${server.address().port}/index.html?offline`;
const browser = await chromium.launch();
const LINES = { local: null, tether: { offline: false, latency: 100, downloadThroughput: 10e6 / 8, uploadThroughput: 5e6 / 8 } };
const out = [];
for (const [line, cond] of Object.entries(LINES)) {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  if (cond) await cdp.send('Network.emulateNetworkConditions', cond);
  for (const visit of ['cold', 'warm']) {
    await page.goto(url);
    await page.waitForFunction(() => window.__ready);
    const m = await page.evaluate(() => {
      const res = performance.getEntriesByType('resource');
      const p = window.__poc14.perf;
      const early = res.filter((r) => r.startTime <= p.startup);
      const big = res.slice().sort((a, b) => b.decodedBodySize - a.decodedBodySize).slice(0, 6).map((r) => `${r.name.split('/').pop()} ${(r.decodedBodySize / 1024).toFixed(0)} KB`);
      return { startupMs: Math.round(p.startup), firstDrawMs: Math.round(p.firstDraw), earlyKB: Math.round(early.reduce((a, r) => a + r.decodedBodySize, 0) / 1024),
        transferKB: Math.round(early.reduce((a, r) => a + r.transferSize, 0) / 1024), files: early.length, biggest: big };
    });
    out.push({ line, visit, ...m });
    console.log(line, visit, JSON.stringify(m));
  }
  // what the lazily loaded parts weigh (PDF, sound)
  if (line === 'local') {
    const lazy = await page.evaluate(async () => {
      const t0 = performance.now();
      const before = performance.getEntriesByType('resource').length;
      document.getElementById('b-pdf'); // load the PDF parts the same way the button does
      for (const s of ['lib/pdf-music.js', 'lib/font-tables.js', 'lib/pdf-variants.js', 'lib/pdf-render.js', 'lib/jspdf.umd.min.js', 'lib/svg2pdf.umd.min.js', 'lib/pdf-methods.js']) await new Promise((ok) => { const e = document.createElement('script'); e.src = s; e.onload = ok; document.head.appendChild(e); });
      const fonts = await Promise.all(['vendor/fonts/NotoSansJP-Regular.ttf', 'vendor/fonts/NotoMusic-Regular.ttf'].map((u) => fetch(u).then((r) => r.arrayBuffer())));
      const samples = await Promise.all(Array.from({ length: 22 }, (_, i) => fetch(`samples/${['A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6', 'Ds6', 'Fs6', 'A6', 'C7'][i]}.mp3`).then((r) => r.arrayBuffer())));
      const tone = await fetch('lib/Tone.js').then((r) => r.arrayBuffer());
      const res = performance.getEntriesByType('resource').slice(before);
      return { pdfCodeKB: Math.round(res.filter((r) => /pdf|font-tables|jspdf|svg2pdf/.test(r.name) && r.name.endsWith('.js')).reduce((a, r) => a + r.decodedBodySize, 0) / 1024),
        fontsKB: Math.round(fonts.reduce((a, b) => a + b.byteLength, 0) / 1024), samplesKB: Math.round(samples.reduce((a, b) => a + b.byteLength, 0) / 1024), toneKB: Math.round(tone.byteLength / 1024), ms: Math.round(performance.now() - t0) };
    });
    out.push({ line, visit: 'lazy-parts', ...lazy });
    console.log('lazy parts', JSON.stringify(lazy));
  }
  await ctx.close();
}
fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(root, 'evidence', 'results-perf.json'), JSON.stringify({ at: new Date().toISOString(), browser: browser.version(), runs: out }, null, 1));
await browser.close(); server.close();
