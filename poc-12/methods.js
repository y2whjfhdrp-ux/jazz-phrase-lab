// POC-12 the two ways to make the PDF (spec §2).
// A: browser print with print CSS (pages are the same SVGs, placed one per A4 sheet).
// B: jsPDF 4.2.1 + svg2pdf.js 2.9.0 with Noto Sans JP / Noto Music embedded.
(function (root) {
  const R = root.PocRender;
  const fontCache = {};
  async function fontBase64(url) {
    if (fontCache[url]) return fontCache[url];
    const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return (fontCache[url] = { b64: btoa(s), bytes: buf.length });
  }
  const FONTS = [['vendor/fonts/NotoSansJP-Regular.ttf', 'NotoSansJP.ttf', R.FONT], ['vendor/fonts/NotoMusic-Regular.ttf', 'NotoMusic.ttf', R.MUSICFONT]];

  // B: returns {bytes, ms: {fonts, pdf}}
  async function makePdfB(built, opts = {}) {
    const t0 = performance.now();
    const fonts = await Promise.all(FONTS.map(([url]) => fontBase64(url)));
    const t1 = performance.now();
    const doc = new root.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    FONTS.forEach(([, file, family], i) => { doc.addFileToVFS(file, fonts[i].b64); doc.addFont(file, family, 'normal'); });
    const stage = document.createElement('div'); stage.style.cssText = 'position:absolute;left:-30000px;top:0;visibility:hidden';
    document.body.appendChild(stage);
    try {
      for (let i = 0; i < built.pages.length; i++) {
        if (i) doc.addPage('a4', 'portrait');
        const svg = (opts.mutate ? opts.mutate(built.pages[i].cloneNode(true), i) : built.pages[i].cloneNode(true));
        stage.replaceChildren(svg);
        await doc.svg(svg, { x: 0, y: 0, width: 210, height: 297 });
      }
    } finally { stage.remove(); }
    doc.setProperties({ title: `${built.fixture} ${built.variantLabel}（方式B）` });
    const bytes = new Uint8Array(doc.output('arraybuffer'));
    return { bytes, ms: { fonts: t1 - t0, pdf: performance.now() - t1 }, fontBytes: fonts.reduce((a, f) => a + f.bytes, 0) };
  }

  // A: put the pages into #printRoot; caller then calls window.print() (or Playwright page.pdf()).
  function preparePrint(built) {
    const rootEl = document.getElementById('printRoot');
    rootEl.replaceChildren(...built.pages.map(svg => { const d = document.createElement('div'); d.className = 'sheet'; d.appendChild(svg.cloneNode(true)); return d; }));
    document.title = `${built.fixture}_${built.variant}_A`;
  }

  root.PocMethods = { makePdfB, preparePrint, fontBase64 };
})(window);
