// POC-12 automatic checks C1-C7 on a finished PDF (spec §5). Runs in the browser with pdf.js 6.5.438,
// so the same checks work for PDFs made in Chromium, Chrome/Edge on Windows, and iPad Safari (user-saved PDFs too).
import * as pdfjs from './vendor/pdfjs/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const PT = 25.4 / 72;                  // mm per PDF point
const PX = 4;                          // raster px per mm for the ink checks
const Y_TOL = 1.2;                     // mm, baseline match
const CONTENT = { x0: 14.5, y0: 14.5, x1: 195.5, y1: 282.5 };
const PAGENO = { x0: 90, y0: 284, x1: 120, y1: 292.5 };
const MARGIN_TEXT_OK = new Set(['pageno']);
const norm = s => s.replace(/\s+/g, '');
// same glyph in Noto Sans JP -> same character (e.g. ⼦ U+2F26 and 子 U+5B50); see test/make-font-tables.py
const EQ = window.PocFontTables.GLYPH_EQUIV;
export const canon = s => Array.from(s).map(ch => EQ[ch] || ch).join('');

export async function loadPdf(bytes) { return pdfjs.getDocument({ data: bytes.slice(), disableFontFace: false, isEvalSupported: false }).promise; }

async function textItems(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent({ disableNormalization: true });
  return tc.items.filter(it => it.str && it.str.trim()).map(it => ({ str: it.str, x: it.transform[4] * PT, y: (vp.height - it.transform[5]) * PT, w: it.width * PT }));
}
function bandsOf(expected) {
  const bands = [];
  for (const t of [...expected].sort((a, b) => a.y - b.y)) {
    const b = bands.find(b => Math.abs(b.y - t.y) < 0.8);
    if (b) b.exp.push(t); else bands.push({ y: t.y, exp: [t], got: [] });
  }
  return bands;
}
async function rasterPdf(page) {
  const vp = page.getViewport({ scale: PX * PT });
  const c = document.createElement('canvas'); c.width = Math.round(210 * PX); c.height = Math.round(297 * PX);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
  return ctx.getImageData(0, 0, c.width, c.height);
}
async function rasterSvg(svg) {
  const clone = svg.cloneNode(true); clone.querySelectorAll('text').forEach(t => t.remove());   // text is checked by C2/C4-C6
  clone.setAttribute('width', 210 * PX); clone.setAttribute('height', 297 * PX);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'); c.width = 210 * PX; c.height = 297 * PX;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    return ctx.getImageData(0, 0, c.width, c.height);
  } finally { URL.revokeObjectURL(url); }
}
const dark = (d, i) => (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 < 160;
function inkCompare(ref, got) {
  const w = ref.width, h = ref.height, R = 2, T = 16;
  const g = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) g[i] = dark(got.data, i * 4) ? 1 : 0;
  // dilate got by R px (separable max)
  const tmp = new Uint8Array(w * h), dil = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let k = -R; k <= R && !v; k++) { const xx = x + k; if (xx >= 0 && xx < w) v = g[y * w + xx]; } tmp[y * w + x] = v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let k = -R; k <= R && !v; k++) { const yy = y + k; if (yy >= 0 && yy < h) v = tmp[yy * w + x]; } dil[y * w + x] = v; }
  const tw = Math.ceil(w / T), th = Math.ceil(h / T), refT = new Uint32Array(tw * th), missT = new Uint32Array(tw * th);
  let refAll = 0, missAll = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!dark(ref.data, (y * w + x) * 4)) continue;
    const t = Math.floor(y / T) * tw + Math.floor(x / T); refT[t]++; refAll++;
    if (!dil[y * w + x]) { missT[t]++; missAll++; }
  }
  const bad = [];
  for (let t = 0; t < tw * th; t++) if (missT[t] >= 8 && missT[t] / refT[t] >= 0.3) bad.push({ xmm: (t % tw) * T / PX, ymm: Math.floor(t / tw) * T / PX, missing: missT[t], ref: refT[t] });
  // ink outside the content box (C7)
  const out = { n: 0, x0: 1e9, y0: 1e9, x1: -1, y1: -1 };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!g[y * w + x]) continue;
    const xm = x / PX, ym = y / PX;
    const inside = xm >= CONTENT.x0 && xm <= CONTENT.x1 && ym >= CONTENT.y0 && ym <= CONTENT.y1;
    const pageNo = xm >= PAGENO.x0 && xm <= PAGENO.x1 && ym >= PAGENO.y0 && ym <= PAGENO.y1;
    if (inside || pageNo) continue;
    out.n++; out.x0 = Math.min(out.x0, xm); out.y0 = Math.min(out.y0, ym); out.x1 = Math.max(out.x1, xm); out.y1 = Math.max(out.y1, ym);
  }
  return { refInk: refAll, missingInk: missAll, badTiles: bad, outside: out };
}

// built: result of PocRender.build(); bytes: Uint8Array of the PDF
export async function checkPdf(bytes, built, { ink = true } = {}) {
  const doc = await loadPdf(bytes);
  const res = { pages: doc.numPages, expectedPages: built.pages.length, sizes: [], bands: [], extras: [], ink: [], checks: {} };
  const meta = await doc.getMetadata().catch(() => null); res.title = meta?.info?.Title || '';
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p); const vp = page.getViewport({ scale: 1 });
    res.sizes.push({ w: +(vp.width * PT).toFixed(2), h: +(vp.height * PT).toFixed(2) });
    const items = await textItems(page);
    const bands = bandsOf(built.texts.filter(t => t.page === p));
    for (const it of items) {
      let best = null; for (const b of bands) { const d = Math.abs(b.y - it.y); if (d <= Y_TOL && (!best || d < best.d)) best = { b, d }; }
      if (best) best.b.got.push(it); else res.extras.push({ page: p, ...it, inMargin: it.y < CONTENT.y0 || it.y > CONTENT.y1 + 1 || it.x < CONTENT.x0 || it.x > CONTENT.x1 });
    }
    for (const b of bands) {
      const exp = norm(b.exp.sort((a, c) => a.x - c.x).map(t => t.str).join('')), got = norm(b.got.sort((a, c) => a.x - c.x).map(t => t.str).join(''));
      const ok = canon(exp) === canon(got);
      res.bands.push({ page: p, y: +b.y.toFixed(2), kinds: [...new Set(b.exp.map(t => t.kind))], ok, exact: exp === got, exp, got: exp === got ? undefined : got });
    }
    if (ink && p <= built.pages.length) {
      const r = inkCompare(await rasterSvg(built.pages[p - 1]), await rasterPdf(page));
      res.ink.push({ page: p, ...r, badTiles: r.badTiles.slice(0, 10), badTileCount: r.badTiles.length });
    }
  }
  const bandsWith = kinds => res.bands.filter(b => b.kinds.some(k => kinds.includes(k)));
  const allOk = bs => bs.every(b => b.ok);
  const contentExtras = res.extras.filter(e => !e.inMargin), marginExtras = res.extras.filter(e => e.inMargin);
  const countKind = k => built.texts.filter(t => t.kind === k).length;
  const rows = built.meta.rows;
  const memoJoined = norm(built.texts.filter(t => t.kind === 'memo').map(t => t.str).join(''));
  res.checks = {
    C1: { ok: res.pages === res.expectedPages && res.sizes.every(s => Math.abs(s.w - 210) <= 1 && Math.abs(s.h - 297) <= 1) && allOk(bandsWith(['pageno', 'title', 'info', 'code'])), detail: `${res.pages}/${res.expectedPages}ページ, ${res.sizes.map(s => s.w + '×' + s.h).join(', ')}` },
    C2: { ok: allOk(bandsWith(['measure', 'chord'])) && contentExtras.length === 0, detail: `小節番号・コードの行 ${bandsWith(['measure', 'chord']).filter(b => b.ok).length}/${bandsWith(['measure', 'chord']).length}一致、余分な文字 ${contentExtras.length}件` },
    C3: ink ? { ok: res.ink.every(i => i.badTileCount === 0), detail: res.ink.map(i => `p${i.page}: 欠け領域${i.badTileCount}, 欠け画素${i.missingInk}/${i.refInk}`).join('; ') } : { ok: null, detail: 'skipped' },
    C4: built.variant === 'score'
      ? { ok: contentExtras.length === 0 && ['deg-chord', 'deg-key', 'roman', 'marker', 'memo', 'memo-head'].every(k => countKind(k) === 0), detail: `分析・メモの文字 期待0、余分な文字 ${contentExtras.length}件` }
      : { ok: null, detail: '分析付きのため対象外' },
    C5: built.variant === 'score' ? { ok: null, detail: '楽譜のみのため対象外' } : {
      ok: allOk(bandsWith(['deg-chord', 'deg-key', 'roman', 'marker'])) &&
        countKind('deg-chord') === (rows.includes('chord') ? built.meta.notes : 0) && countKind('deg-key') === (rows.includes('key') ? built.meta.notes : 0) && countKind('roman') === (rows.includes('roman') ? built.meta.chords : 0),
      detail: `度数(コード) ${countKind('deg-chord')}・度数(キー) ${countKind('deg-key')}／音符${built.meta.notes}、ディグリー ${countKind('roman')}／コード${built.meta.chords}、行一致 ${bandsWith(['deg-chord', 'deg-key', 'roman', 'marker']).filter(b => b.ok).length}/${bandsWith(['deg-chord', 'deg-key', 'roman', 'marker']).length}`,
    },
    C6: built.variant === 'score' ? { ok: null, detail: '楽譜のみのため対象外' } : { ok: allOk(bandsWith(['memo', 'memo-head'])) && memoJoined === norm(built.meta.memoSource), detail: `メモの行 ${bandsWith(['memo']).filter(b => b.ok).length}/${bandsWith(['memo']).length}一致、元の文章と${memoJoined === norm(built.meta.memoSource) ? '一致' : '不一致'}` },
    C7: ink ? { ok: res.ink.every(i => i.outside.n === 0) && marginExtras.length === 0, detail: res.ink.map(i => `p${i.page}: 余白の描画${i.outside.n}px`).join('; ') + (marginExtras.length ? `; 余白の文字: ${[...new Set(marginExtras.map(e => e.str))].slice(0, 5).join(' | ')}` : '') } : { ok: null, detail: 'skipped' },
  };
  // text that matches only by glyph: looks right, but copy/search in the PDF gives other code points (reported, not a failure)
  const inexact = res.bands.filter(b => b.ok && !b.exact);
  res.copyText = { lines: res.bands.length, differ: inexact.length, examples: [...new Set(inexact.flatMap(b => Array.from(b.exp).map((ch, i) => ch !== Array.from(b.got)[i] ? `${ch}→${Array.from(b.got)[i]}` : null).filter(Boolean)))].slice(0, 12) };
  res.ok = Object.values(res.checks).every(c => c.ok !== false);
  res.badBands = res.bands.filter(b => !b.ok).slice(0, 10);
  delete res.bands;
  res.extras = res.extras.slice(0, 20);
  return res;
}

// identify fixture/variant from a user-saved PDF: header code "[P03·分析付き（全行）]"
export async function detectCode(bytes) {
  const doc = await loadPdf(bytes); const page = await doc.getPage(1);
  const tc = await page.getTextContent({ disableNormalization: true });
  const all = canon(tc.items.map(i => i.str).join(''));
  const m = /\[(P0\d)·([^\]]+)\]/.exec(all); return m ? { fixture: m[1], label: m[2] } : null;
}
