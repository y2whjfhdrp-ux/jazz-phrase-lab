// POC-06 stages B and C in Chromium (spec §9 step 2). Serves the repository root (the page loads ../poc-02 and ../poc-04).
// Usage: cd poc-06 && node test/run-browser.mjs [--long]   (writes evidence/results-browser.json)
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const poc = join(here, '..'), repo = join(poc, '..');
const long = process.argv.includes('--long');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.mp3': 'audio/mpeg' };
const server = createServer(async (req, res) => {
  try { const p = join(repo, decodeURIComponent(new URL(req.url, 'http://x').pathname)); const b = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(`http://localhost:${server.address().port}/poc-06/index.html${process.argv.includes('--recorder') ? '?detector=recorder' : ''}`);
await page.waitForFunction(() => !document.querySelector('#play').disabled, null, { timeout: 60000 });
const t = Date.now();
const r = await page.evaluate(async long => {
  const r = await POC06.runSuite({ long });
  // highlight check: play Q01 with piano at 120 and read the highlight log
  await POC06.choose('Q01');
  document.querySelector('#countIn').value = '0';
  POC06.state.hlLog.length = 0;
  await POC06.play();
  await new Promise(ok => setTimeout(ok, 6500));
  r.highlight = POC06.summarizeHL();
  r.start = POC06.state.startLog.slice();
  return r;
}, long);
r.wallSeconds = Math.round((Date.now() - t) / 1000);
r.errors = errors;
await mkdir(join(poc, 'evidence'), { recursive: true });
await writeFile(join(poc, 'evidence', (long ? 'results-browser-long' : 'results-browser') + (process.argv.includes('--recorder') ? '-recorder' : '') + '.json'), JSON.stringify(r, null, 1));
const sum = x => `${x.id}: p95 ${x.intervalP95Ms} max ${x.intervalMaxMs} miss ${x.missing} extra ${x.extra}${x.late !== undefined ? ' late ' + x.late : ''}`;
for (const x of [...r.offline, ...r.realtime]) console.log(x.intervalP95Ms !== undefined ? sum(x) : x.id + ' ' + JSON.stringify(x).slice(0, 300));
console.log('highlight', JSON.stringify(r.highlight), 'start', JSON.stringify(r.start), 'errors', errors);
await browser.close(); server.close();
