// Builds poc-14/site/ for the Cloudflare Worker jpl-poc10 (Workers static assets).
// The upload replaces everything on the Worker, so POC-10's pages (/v1/, /v2/) are kept next to /poc14/.
// Same address as POC-10, so Supabase needs no new redirect URL.
// Usage: node poc-14/tools/build-site.mjs   -> upload the folder poc-14/site/ to the Worker jpl-poc10
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(root, '..');
const site = path.join(root, 'site');
execFileSync(process.execPath, [path.join(root, 'test', 'make-fixtures.mjs')], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(repo, 'poc-10', 'tools', 'build-site.mjs')], { stdio: 'inherit' });
fs.rmSync(site, { recursive: true, force: true });
fs.mkdirSync(site, { recursive: true });
for (const v of ['v1', 'v2']) fs.cpSync(path.join(repo, 'poc-10', 'site', v), path.join(site, v), { recursive: true });
fs.cpSync(path.join(root, 'app'), path.join(site, 'poc14'), { recursive: true });
// POC-10 keeps "never cache" (its update test needs it). POC-14 lets the browser keep files but ask every time
// whether they changed (no-cache = check with the server, reuse when unchanged), so the second start can be measured.
fs.writeFileSync(path.join(site, '_headers'), `/\n  Cache-Control: no-store\n/v1/*\n  Cache-Control: no-store\n/v2/*\n  Cache-Control: no-store\n/poc14/*\n  Cache-Control: no-cache\n`);
fs.writeFileSync(path.join(site, 'index.html'), `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jazz Phrase Lab 確認ページ</title>
<style>body{font:18px/1.7 -apple-system,"Hiragino Sans","Yu Gothic UI",sans-serif;max-width:640px;margin:40px auto;padding:0 16px}
a{display:block;padding:14px;margin:10px 0;border:1px solid #1a5fb4;border-radius:10px;color:#1a5fb4;text-decoration:none}</style></head>
<body><h1>Jazz Phrase Lab 確認ページ</h1>
<a href="poc14/">POC-14 統合検証 … いまはこちら</a>
<a href="v2/">POC-10 保存・同期（v2）</a>
<a href="v1/">POC-10 保存・同期（v1、更新前）</a>
</body></html>
`);
let files = 0, bytes = 0;
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else { files++; bytes += fs.statSync(p).size; } } })(site);
console.log(`site/ ready: ${files} files, ${(bytes / 1048576).toFixed(1)} MB`);
