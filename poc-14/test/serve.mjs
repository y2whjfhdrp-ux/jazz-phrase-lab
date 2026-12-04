// Tiny static server for poc-14/app (used by the automatic tests). Usage: node test/serve.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const app = join(dirname(fileURLToPath(import.meta.url)), '..', 'app');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.mp3': 'audio/mpeg', '.ttf': 'font/ttf', '.mxl': 'application/vnd.recordare.musicxml', '.musicxml': 'application/xml' };
export function serve(port = 0) {
  return new Promise((ok) => {
    const s = createServer(async (req, res) => {
      try {
        const p = join(app, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
        if (!p.startsWith(app)) throw new Error('outside');
        const body = await readFile(p);
        res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(body);
      } catch { res.writeHead(404); res.end(); }
    }).listen(port, () => ok(s));
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const s = await serve(Number(process.argv[2] || 8014)); console.log('http://localhost:' + s.address().port + '/'); }
