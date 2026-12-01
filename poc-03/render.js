// POC-03 renderer: draws a JPLModel score with VexFlow 4.2.5 and builds the
// screen <-> music map used for touch input (x -> tick, y -> staff step).
(function () {
  const V = Vex.Flow, M = JPLModel;
  const GLYPHS = [[3840, 'w', 0], [2880, 'h', 1], [1920, 'h', 0], [1440, 'q', 1], [960, 'q', 0], [720, '8', 1], [480, '8', 0], [240, '16', 0], [120, '32', 0]];
  const ROW = 170, TOP = 46; // internal units per row, stave y inside a row
  const STEP_MIN = -7, STEP_MAX = 15; // three ledger lines above/below plus the next space

  // Split a fragment into drawable values, largest first (tied inside the bar).
  function decompose(len) {
    const out = []; let left = len;
    while (left > 0) { const g = GLYPHS.find(x => x[0] <= left); if (!g) throw Error('length ' + len); out.push(g); left -= g[0]; }
    return out;
  }
  function vexKey(p) { const m = /^([A-G])([#bn]?)(\d)$/.exec(p); return [m[1].toLowerCase() + '/' + m[3], m[2], m[1] + m[3]]; }

  function draw(host, score, { width = 960, scale = 1, mode = 'wrap' } = {}) {
    host.replaceChildren();
    const bars = M.bars(score), inner = width / scale;
    // Bar fragments: an event crossing a barline becomes several glyphs sharing its id.
    for (const b of bars) {
      b.parts = [];
      for (const n of score.notes) {
        const s = Math.max(n.at, b.start), e = Math.min(n.at + n.len, b.end);
        if (s >= e) continue;
        let at = s;
        for (const [len, d, dots] of decompose(e - s)) { b.parts.push({ id: n.id, pitch: n.pitch, at, len, d, dots, first: at === n.at }); at += len; }
      }
      b.min = Math.max(230, 110 + b.parts.length * 26) + (b.i === 0 ? 50 : 0);
    }
    const rows = [[]]; let used = 0;
    for (const b of bars) { if (mode === 'wrap' && used && used + b.min > inner) { rows.push([]); used = 0; } rows.at(-1).push(b); used += b.min; }
    const wide = Math.max(inner, ...rows.map(r => r.reduce((x, b) => x + b.min, 0)) );
    const renderer = new V.Renderer(host, V.Renderer.Backends.SVG);
    renderer.resize(wide * scale, (rows.length * ROW + 20) * scale);
    const ctx = renderer.getContext(); ctx.scale(scale, scale);
    const svg = host.querySelector('svg'); svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    host.style.width = wide * scale + 'px';
    const glyphs = [], tieQueue = [];
    rows.forEach((row, ri) => {
      let x = 4; const sum = row.reduce((v, b) => v + b.min, 0);
      const fill = mode === 'wrap' && ri < rows.length - 1 ? (wide - 8) / sum : Math.max(1, (wide - 8) / sum);
      row.forEach((b, j) => {
        const w = b.min * (mode === 'wrap' && ri === rows.length - 1 ? Math.min(fill, 1.6) : fill);
        const stave = new V.Stave(x, ri * ROW + TOP, w);
        if (!j) stave.addClef(score.clef);
        if (!b.i || b.meter !== bars[b.i - 1].meter) stave.addTimeSignature(b.meter);
        if (b.i === bars.length - 1) stave.setEndBarType(V.Barline.type.END);
        stave.setContext(ctx).draw();
        const notes = [], state = new Map(); // accidental state per letter+octave within the bar
        for (const p of b.parts) {
          const rest = p.pitch === 'R';
          let keys = [p.d === 'w' ? 'd/5' : 'b/4'], acc = '';
          if (!rest) {
            const [k, a, slot] = vexKey(p.pitch); keys = [k];
            const shown = state.get(slot) ?? '';
            const want = a === 'n' ? '' : a;
            if (p.first && want !== shown) acc = want || 'n';
            state.set(slot, want);
          }
          const n = new V.StaveNote({ clef: score.clef, keys, duration: p.d + (rest ? 'r' : ''), dots: p.dots, auto_stem: true });
          if (acc) n.addModifier(new V.Accidental(acc), 0);
          if (p.dots) V.Dot.buildAndAttach([n], { all: true });
          notes.push(n); glyphs.push({ ...p, bar: b.i, row: ri, n, rest });
        }
        const beams = V.Beam.generateBeams(notes, { groups: V.Beam.getDefaultBeamGroups(b.meter) });
        const voice = new V.Voice().setMode(V.Voice.Mode.SOFT).addTickables(notes);
        new V.Formatter().joinVoices([voice]).formatToStave([voice], stave);
        voice.draw(ctx, stave); beams.forEach(bm => bm.setContext(ctx).draw());
        b.stave = stave; b.row = ri; x += w;
      });
    });
    for (let i = 1; i < glyphs.length; i++) {
      const a = glyphs[i - 1], c = glyphs[i];
      if (a.id !== c.id || a.rest) continue;
      const tie = (f, l) => new V.StaveTie({ first_note: f, last_note: l, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
      if (a.row === c.row) tie(a.n, c.n); else { tie(a.n, null); tie(null, c.n); }
    }
    // Hit map: notehead centres (internal units) and per-bar tick->x anchors.
    for (const g of glyphs) {
      const head = g.n.getSVGElement()?.querySelector('.vf-notehead > path') || g.n.getSVGElement();
      const box = head.getBBox(); g.head = head; g.cx = box.x + box.width / 2; g.cy = box.y + box.height / 2; g.box = box;
      head.dataset.id = g.id;
    }
    for (const b of bars) {
      const own = glyphs.filter(g => g.bar === b.i);
      b.anchors = own.map(g => [g.at, g.cx]);
      if (!b.anchors.length || b.anchors[0][0] > b.start) b.anchors.unshift([b.start, b.stave.getNoteStartX() + 8]);
      b.anchors.push([b.end, b.stave.getNoteEndX()]);
      b.top = b.stave.getYForLine(0); b.half = b.stave.getSpacingBetweenLines() / 2;
    }
    const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'g'); overlay.setAttribute('class', 'overlay');
    // The context group is scaled by ctx.scale via viewBox, so overlay uses internal units too.
    svg.appendChild(overlay);
    return new Layout(score, svg, bars, glyphs, rows.length, scale, overlay);
  }

  class Layout {
    constructor(score, svg, bars, glyphs, rows, scale, overlay) { Object.assign(this, { score, svg, bars, glyphs, rows, scale, overlay }); }
    toInternal(cx, cy) { const p = new DOMPoint(cx, cy).matrixTransform(this.svg.getScreenCTM().inverse()); return { x: p.x, y: p.y }; }
    toClient(x, y) { const p = new DOMPoint(x, y).matrixTransform(this.svg.getScreenCTM()); return { x: p.x, y: p.y }; }
    xForTick(bar, tick) {
      const a = bar.anchors;
      for (let i = 1; i < a.length; i++) if (tick <= a[i][0]) {
        const [t0, x0] = a[i - 1], [t1, x1] = a[i];
        return t1 === t0 ? x0 : x0 + (x1 - x0) * (tick - t0) / (t1 - t0);
      }
      return a.at(-1)[1];
    }
    yForStep(bar, step) { return bar.top + step * bar.half; }
    barForTick(tick) { return this.bars.find(b => b.start <= tick && tick < b.end) || this.bars.at(-1); }
    // Pick the bar under an internal point. Rows accept the whole band between rows.
    barAt(x, y) {
      const row = Math.max(0, Math.min(this.rows - 1, Math.floor((y - 6) / ROW)));
      const inRow = this.bars.filter(b => b.row === row);
      return inRow.find(b => x < b.stave.getX() + b.stave.getWidth()) || inRow.at(-1);
    }
    // Map a touch to {bar, step, tick}. `candidates(bar)` lists allowed ticks for the current tool.
    locate(cx, cy, candidates) {
      const { x, y } = this.toInternal(cx, cy), bar = this.barAt(x, y);
      const step = Math.round((y - bar.top) / bar.half);
      if (step < STEP_MIN || step > STEP_MAX) return { bar, step, outside: true, x, y };
      let best = null;
      for (const t of candidates(bar)) { const d = Math.abs(this.xForTick(bar, t) - x); if (!best || d < best.d) best = { t, d }; }
      return best ? { bar, step, tick: best.t, x, y, dx: best.d } : { bar, step, outside: true, x, y };
    }
    nearestGlyph(cx, cy, maxCss = 30) {
      const { x, y } = this.toInternal(cx, cy); let best = null;
      for (const g of this.glyphs) { const d = Math.hypot(g.cx - x, g.cy - y); if (!best || d < best.d) best = { g, d }; }
      return best && best.d * this.scale <= maxCss ? best.g : null;
    }
    clearOverlay(cls) { this.overlay.querySelectorAll(cls ? '.' + cls : '*').forEach(e => e.remove()); }
    el(tag, attrs, cls) {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const k in attrs) e.setAttribute(k, attrs[k]); if (cls) e.setAttribute('class', cls);
      this.overlay.appendChild(e); return e;
    }
    // A notehead-sized ellipse plus the ledger lines it needs.
    marker(bar, tick, step, cls, label) {
      const x = this.xForTick(bar, tick), y = this.yForStep(bar, step), h = bar.half;
      for (let s = -2; s >= step; s -= 2) this.el('line', { x1: x - 11, x2: x + 11, y1: this.yForStep(bar, s), y2: this.yForStep(bar, s) }, cls);
      for (let s = 10; s <= step; s += 2) this.el('line', { x1: x - 11, x2: x + 11, y1: this.yForStep(bar, s), y2: this.yForStep(bar, s) }, cls);
      this.el('ellipse', { cx: x, cy: y, rx: h * 1.35, ry: h * 0.95 }, cls);
      if (label) { const t = this.el('text', { x: x, y: Math.min(bar.top - 34, y - 26), 'text-anchor': 'middle' }, cls); t.textContent = label; }
      return { x, y };
    }
    cursor(tick) {
      this.clearOverlay('cursor'); const bar = this.barForTick(Math.min(tick, M.total(this.score) - 1));
      const x = tick >= M.total(this.score) ? bar.stave.getNoteEndX() - 4 : this.xForTick(bar, tick) - bar.half * 1.6;
      this.el('rect', { x: x - 1.5, y: bar.top - 16, width: 3, height: bar.half * 8 + 32 }, 'cursor');
    }
    highlight(id) { for (const g of this.glyphs) g.head.closest('.vf-stavenote')?.classList.toggle('selected', g.id === id); }
    shadeBar(i, cls) { const b = this.bars[i]; this.el('rect', { x: b.stave.getX(), y: b.top - 40, width: b.stave.getWidth(), height: b.half * 8 + 80 }, cls); }
  }

  window.JPLRender = { draw, decompose, STEP_MIN, STEP_MAX };
})();
