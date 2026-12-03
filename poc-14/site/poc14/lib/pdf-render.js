// POC-12 page layout and drawing shared by both methods (spec §2, §3).
// build(fixture, variantId) -> { pages: [<svg> 210x297 mm], texts: [...expected text], plan, meta }
// Every text is drawn by addText() so the checker knows what must appear where (page, baseline y in mm).
(function (root) {
  const V = Vex.Flow, M = root.PocMusic, { VARIANTS } = root.PocFixtures;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const PAGE = { w: 210, h: 297, margin: 15, left: 15, right: 195, top: 15, bottom: 282 };
  const W = 850, K = 180 / W;           // system drawing units; K = mm per unit (staff space 10 units = 2.1 mm)
  const FONT = 'NotoSansJP', MUSICFONT = 'NotoMusic';
  const TEXT = { title: 6, info: 3.3, code: 2.6, memoHead: 4.5, memo: 3.5, pageno: 3 };   // mm
  const U = { chord: 15, measure: 9, deg: 11, marker: 12 };                              // system units
  const LINE = 5.6, PARA_GAP = 2, HANG = 6;

  // --- text measuring (canvas) and font runs -------------------------------------------------------------
  const cv = document.createElement('canvas').getContext('2d');
  const isMusic = ch => { const c = ch.codePointAt(0); return c >= 0x1D100 && c <= 0x1D1FF; };
  function runs(str) {
    const out = [];
    for (const ch of Array.from(str)) {
      const f = isMusic(ch) ? MUSICFONT : FONT;
      if (out.length && out.at(-1).font === f) out.at(-1).s += ch; else out.push({ font: f, s: ch });
    }
    return out;
  }
  // characters outside the BMP (𝄪 𝄫) are drawn as outlines from Noto Music: jsPDF cannot encode them as text
  const SHAPES = root.PocFontTables.MUSIC_PATHS;
  const textOnly = s => Array.from(s).filter(ch => !SHAPES[ch]).join('');
  function width(str, size) {   // in the same unit as size
    let w = 0;
    for (const r of runs(str)) for (const part of r.font === MUSICFONT ? Array.from(r.s) : [r.s]) {
      if (SHAPES[part]) { w += SHAPES[part].adv * size / SHAPES[part].upm; continue; }
      cv.font = `100px ${r.font}`; w += cv.measureText(part).width * size / 100;
    }
    return w;
  }

  // --- one page under construction ------------------------------------------------------------------------
  function newPage(no) {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('xmlns', SVGNS); svg.setAttribute('width', '210mm'); svg.setAttribute('height', '297mm');
    svg.setAttribute('viewBox', '0 0 210 297'); svg.dataset.page = no;
    return { no, svg, texts: [] };
  }
  // draw text into group g; frame {ox, oy, s} maps local units to page mm. anchor: start|middle|end
  function addText(page, g, frame, str, x, y, size, kind, anchor = 'start', fill = '#000') {
    if (!str) return;
    const w = width(str, size); let left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    for (const r of runs(str)) {
      if (r.font === MUSICFONT && Array.from(r.s).every(ch => SHAPES[ch])) {
        for (const ch of Array.from(r.s)) {
          const sh = SHAPES[ch], k = size / sh.upm, path = document.createElementNS(SVGNS, 'path');
          path.setAttribute('d', sh.d); path.setAttribute('fill', fill); path.setAttribute('stroke', 'none'); path.setAttribute('data-kind', kind + '-shape');
          path.setAttribute('transform', `translate(${left.toFixed(3)} ${y.toFixed(3)}) scale(${k} ${-k})`); g.appendChild(path); left += sh.adv * k;
        }
        continue;
      }
      const t = document.createElementNS(SVGNS, 'text');
      t.setAttribute('x', left.toFixed(3)); t.setAttribute('y', y.toFixed(3));
      t.setAttribute('font-family', r.font); t.setAttribute('font-size', size); t.setAttribute('fill', fill); t.setAttribute('stroke', 'none');
      t.setAttribute('data-kind', kind); t.textContent = r.s; g.appendChild(t);
      left += width(r.s, size);
    }
    if (!textOnly(str)) return;
    page.texts.push({ page: page.no, kind, str: textOnly(str), x: frame.ox + (anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x) * frame.s, y: frame.oy + y * frame.s, size: size * frame.s, w: w * frame.s });
  }

  // --- music helpers ----------------------------------------------------------------------------------------
  const DUR_OF = new Map([[3840, ['w', 0]], [2880, ['h', 1]], [1920, ['h', 0]], [1440, ['q', 1]], [960, ['q', 0]], [720, ['8', 1]], [480, ['8', 0]], [320, ['8', 0]], [240, ['16', 0]], [120, ['32', 0]]]);
  const ACC = { 2: '##', 1: '#', 0: 'n', '-1': 'b', '-2': 'bb' };
  function barsOf(fx) {
    return fx.meters.map((m, i) => {
      const start = fx.barStarts[i], end = i + 1 < fx.meters.length ? fx.barStarts[i + 1] : fx.end;
      const parts = fx.notes.filter(n => n.at < end && n.at + n.len > start)
        .map(n => ({ note: n, id: n.id, pitch: n.pitch, at: Math.max(n.at, start), end: Math.min(n.at + n.len, end), head: n.at >= start }));
      return { i, m, key: fx.keys[i], start, end, parts };
    });
  }
  const measureNo = (fx, i) => fx.pickup ? i : i + 1;
  function systemsOf(fx) {
    const n = fx.meters.length, out = []; let i = 0;
    if (fx.pickup) { out.push([0, 1, 2, 3, 4].filter(x => x < n)); i = 5; }
    for (; i < n; i += 4) out.push(Array.from({ length: Math.min(4, n - i) }, (_, k) => i + k));
    return out;
  }
  const BEAM_GROUPS = { '4/4': [[2, 8]], '3/4': [[2, 8]], '2/4': [[2, 8]], '2/2': [[2, 8]], '6/8': [[3, 8]], '9/8': [[3, 8]], '12/8': [[3, 8]], '7/8': [[2, 8], [2, 8], [3, 8]] };

  // memo markers: numbered by position
  function memoItems(fx) {
    const tick = ([bar, beat]) => { const [, b] = fx.meters[bar].split('/').map(Number); return fx.barStarts[bar] + (beat - 1) * 3840 / b; };
    const items = [
      ...fx.memos.notes.map(m => ({ type: 'note', at: tick(m.at), pos: m.at, text: m.text })),
      ...fx.memos.ranges.map(m => ({ type: 'range', at: tick(m.from), to: tick(m.to), pos: m.from, toPos: m.to, text: m.text })),
    ].sort((a, b) => a.at - b.at || (a.type === 'note' ? -1 : 1));
    items.forEach((m, k) => {
      m.mark = String.fromCodePoint(0x2460 + k);
      const nt = fx.notes.find(n => n.at === m.at); if (!nt) throw new Error(`${fx.id}: no note starts at memo ${m.pos}`);
      m.noteId = nt.id;
      if (m.type === 'range') { const e = fx.notes.find(n => n.at === m.to); if (!e) throw new Error(`${fx.id}: no note at range end ${m.toPos}`); m.endId = e.id; }
      const beat = p => { const b = p[1]; return Number.isInteger(b) ? `${b}拍目` : `${Math.floor(b)}拍裏`; };
      m.label = m.type === 'note' ? `m.${measureNo(fx, m.pos[0])} ${beat(m.pos)}` : `m.${measureNo(fx, m.pos[0])}–${measureNo(fx, m.toPos[0])}`;
    });
    return items;
  }

  // --- draw one system with VexFlow into a <g>; returns height in units ----------------------------------------
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-20000px;top:0;width:900px;visibility:hidden';
  function sysHeight(variant, hasMarks) {
    const m = hasMarks ? 16 : 0, S = m + 10;   // S = VexFlow stave y; staff lines at S+40..S+80
    return { m, S, h: variant.rows.length ? S + 124 + variant.rows.length * 16 : S + 118, rowsY: variant.rows.map((r, k) => S + 132 + k * 16) };
  }
  function drawSystem(fx, variant, bars, barIdx, sysIndex, page, frame, memos, geo) {
    if (!host.isConnected) document.body.appendChild(host);
    host.replaceChildren();
    const renderer = new V.Renderer(host, V.Renderer.Backends.SVG); renderer.resize(W, geo.h + 10);
    const ctx = renderer.getContext(); const vsvg = host.querySelector('svg');
    const sysBars = barIdx.map(i => bars[i]);
    // widths
    const weight = sysBars.map((b, j) => 30 + 24 * b.parts.length + (j === 0 ? 70 : 0) + (b.i > 0 && b.m !== bars[b.i - 1].m && j > 0 ? 25 : 0) + (j > 0 && b.key !== bars[b.i - 1].key ? 30 : 0));
    const total = weight.reduce((a, b) => a + b, 0);
    let x = 1; const recs = [];
    sysBars.forEach((b, j) => {
      const w = (W - 2) * weight[j] / total; const stave = new V.Stave(x, geo.S, w);
      const prev = bars[b.i - 1];
      if (j === 0) { stave.addClef('treble'); if (b.key !== 'C') stave.addKeySignature(b.key); }
      else if (prev && b.key !== prev.key) stave.addKeySignature(b.key, prev.key);
      if (b.i === 0 || b.m !== prev.m) stave.addTimeSignature(b.m);
      if (b.i === bars.length - 1) stave.setEndBarType(V.Barline.type.END);
      stave.setContext(ctx).draw();
      // accidentals from key signature and bar state
      const km = M.keyMap(b.key), state = {}; const notes = [];
      for (const p of b.parts) {
        const rest = p.pitch === 'R', len = p.end - p.at, d = DUR_OF.get(len);
        if (!d) throw new Error(`${fx.id}: unsupported part length ${len} in bar ${b.i}`);
        let key = 'b/4', acc = null;
        if (!rest) {
          const pp = M.parsePitch(p.pitch), slot = pp.step + pp.oct, cur = slot in state ? state[slot] : (km[pp.step] || 0);
          key = pp.step.toLowerCase() + '/' + pp.oct;
          if (p.head && pp.alter !== cur) acc = ACC[pp.alter];
          state[slot] = pp.alter;
        }
        const n = new V.StaveNote({ clef: 'treble', keys: [key], duration: d[0] + (rest ? 'r' : ''), dots: d[1], auto_stem: true });
        if (acc) n.addModifier(new V.Accidental(acc), 0);
        if (d[1]) V.Dot.buildAndAttach([n], { all: true });
        notes.push(n); recs.push({ ...p, n, bar: b.i, stave, len });
      }
      const tuplets = []; for (let k = 0; k < b.parts.length; k++) if (b.parts[k].end - b.parts[k].at === 320) { tuplets.push(new V.Tuplet(notes.slice(k, k + 3), { num_notes: 3, notes_occupied: 2 })); k += 2; }
      const groups = (fx.beamGroups?.[b.m] ? fx.beamGroups[b.m].map(g => [g, 8]) : BEAM_GROUPS[b.m] || [[2, 8]]).map(([a, c]) => new V.Fraction(a, c));
      const beams = V.Beam.generateBeams(notes, { groups });
      const voice = new V.Voice().setMode(V.Voice.Mode.SOFT).addTickables(notes);
      new V.Formatter().joinVoices([voice]).formatToStave([voice], stave);
      voice.draw(ctx, stave); beams.forEach(bm => bm.setContext(ctx).draw()); tuplets.forEach(t => t.setContext(ctx).draw());
      x += w;
    });
    // ties within the system and across system breaks
    for (let k = 0; k < recs.length; k++) {
      const a = recs[k], b = recs[k + 1];
      if (b && a.id === b.id && a.pitch !== 'R') new V.StaveTie({ first_note: a.n, last_note: b.n, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
      if (!b && a.end < a.note.at + a.note.len && a.pitch !== 'R') new V.StaveTie({ first_note: a.n, last_note: null, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
    }
    const first = recs[0]; if (first && !first.head && first.pitch !== 'R') new V.StaveTie({ first_note: null, last_note: first.n, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();

    // move VexFlow output into the page group
    const g = document.createElementNS(SVGNS, 'g');
    g.setAttribute('transform', `translate(${frame.ox} ${frame.oy}) scale(${K})`);
    g.dataset.system = sysIndex;
    // VexFlow keeps default paint (stroke/fill) on its root <svg>; carry it over or stems and ties lose their stroke
    for (const at of Array.from(vsvg.attributes)) if (!['width', 'height', 'viewBox', 'xmlns', 'style', 'version'].includes(at.name) && !at.name.startsWith('xmlns')) g.setAttribute(at.name, at.value);
    while (vsvg.firstChild) g.appendChild(vsvg.firstChild);
    page.svg.appendChild(g);

    const cx = r => (r.n.getNoteHeadBeginX() + r.n.getNoteHeadEndX()) / 2;
    const xAt = at => {
      const r = recs.find(r => r.at <= at && at < r.end); if (!r) return null;
      const nx = recs.find(q => q.at === r.end); const x2 = nx ? cx(nx) : r.stave.getNoteEndX();
      return cx(r) + (x2 - cx(r)) * (at - r.at) / (r.end - r.at);
    };
    // measure number and chord symbols
    addText(page, g, frame, String(measureNo(fx, barIdx[0])), 2, geo.S + 34, U.measure, 'measure');
    const sysStart = sysBars[0].start, sysEnd = sysBars.at(-1).end;
    for (const c of fx.chords.filter(c => c.at >= sysStart && c.at < sysEnd)) {
      addText(page, g, frame, c.label, xAt(c.at), geo.m + 16, U.chord, 'chord');
    }
    if (!variant.analysis) return;
    // analysis rows
    variant.rows.forEach((row, k) => {
      const y = geo.rowsY[k];
      if (row === 'roman') { for (const c of fx.chords.filter(c => c.at >= sysStart && c.at < sysEnd)) addText(page, g, frame, c.roman, xAt(c.at), y, U.deg, 'roman'); return; }
      for (const r of recs.filter(r => r.head && r.pitch !== 'R')) addText(page, g, frame, row === 'chord' ? (r.note.chordDeg || '–') : r.note.keyDeg, cx(r), y, U.deg, row === 'chord' ? 'deg-chord' : 'deg-key', 'middle');
    });
    // memo markers and range lines
    const line = (x1, x2) => { const l = document.createElementNS(SVGNS, 'line'); l.setAttribute('x1', x1); l.setAttribute('x2', x2); l.setAttribute('y1', 8); l.setAttribute('y2', 8); l.setAttribute('stroke', '#000'); l.setAttribute('stroke-width', 1); g.appendChild(l); };
    for (const m of memos) {
      const startRec = recs.find(r => r.id === m.noteId && r.head);
      if (m.type === 'note') { if (startRec) addText(page, g, frame, m.mark, cx(startRec), 12, U.marker, 'marker', 'middle'); continue; }
      const endNote = fx.notes.find(n => n.id === m.endId), endTick = endNote.at + endNote.len;
      if (m.at >= sysEnd || endTick <= sysStart) continue;
      const lastRec = recs.filter(r => r.at < endTick).at(-1);
      const xEnd = endTick >= sysEnd ? W - 2 : lastRec.n.getNoteHeadEndX() + 2;
      if (startRec) { addText(page, g, frame, m.mark, cx(startRec) - 6, 12, U.marker, 'marker'); line(cx(startRec) + 8, xEnd); }
      else line(recs[0].stave.getNoteStartX(), xEnd);
    }
  }

  // --- memo text wrapping ------------------------------------------------------------------------------------
  const NO_START = '、。，．）」』・ー！？：；';
  function wrap(text, maxW, size) {
    const lines = []; let cur = '';
    for (const ch of Array.from(text)) {
      if (width(cur + ch, size) <= maxW) { cur += ch; continue; }
      let carry = '';
      const sp = cur.lastIndexOf(' ');
      if (/[A-Za-z0-9-]/.test(ch) && sp > 0 && /^[\x21-\x7e]+$/.test(cur.slice(sp + 1))) { carry = cur.slice(sp + 1); cur = cur.slice(0, sp + 1); }
      else if (NO_START.includes(ch)) { const a = Array.from(cur); carry = a.pop(); cur = a.join(''); }
      lines.push(cur); cur = carry + ch;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  const KEYNAME = k => { const minor = /m$/.test(k); const r = k.replace(/m$/, '').replace('b', '♭').replace('#', '♯'); return r + (minor ? 'マイナー' : 'メジャー'); };
  const ROWNAME = { chord: 'コード基準度数', key: 'キー基準度数', roman: 'ディグリー' };

  // --- build all pages --------------------------------------------------------------------------------------
  function build(fx, variantId, opts = {}) {
    const variant = VARIANTS[variantId]; if (!variant) throw new Error('bad variant ' + variantId);
    const bars = barsOf(fx), systems = systemsOf(fx), memos = variant.analysis ? memoItems(fx) : [];
    const pages = []; let page = null, y = 0;
    const start = () => { page = newPage(pages.length + 1); pages.push(page); y = PAGE.top; };
    const fits = h => y + h <= PAGE.bottom;
    const pageFrame = { ox: 0, oy: 0, s: 1 };
    start();
    // header
    addText(page, page.svg, pageFrame, fx.title, PAGE.left, y + 6, TEXT.title, 'title');
    const info = `キー：${KEYNAME((fx.analysisKeys || fx.keys)[0])}　拍子：${fx.meters[0]}　テンポ：${fx.tempo}` + (variant.analysis ? `　分析：${variant.rows.map(r => ROWNAME[r]).join('／')}` : '');
    addText(page, page.svg, pageFrame, info, PAGE.left, y + 13, TEXT.info, 'info');
    const code = `[${fx.id}·${variant.label}]`;
    addText(page, page.svg, pageFrame, code, PAGE.right, y + 13, TEXT.code, 'code', 'end', '#555');
    y += 19;
    const plan = { systems: [], memoLines: [] };
    systems.forEach((barIdx, si) => {
      const s0 = bars[barIdx[0]].start, s1 = bars[barIdx.at(-1)].end;
      const hasMarks = memos.some(m => (m.at >= s0 && m.at < s1) || (m.type === 'range' && m.at < s1 && fx.notes.find(n => n.id === m.endId).at + 1 > s0));
      const geo = sysHeight(variant, hasMarks), hmm = geo.h * K + 3;
      if (!fits(hmm)) start();
      drawSystem(fx, variant, bars, barIdx, si, page, { ox: PAGE.left, oy: y, s: K }, memos, geo);
      plan.systems.push({ index: si, page: page.no, y, h: geo.h * K, bars: barIdx.map(i => measureNo(fx, i)) });
      y += hmm;
    });
    if (variant.analysis && (fx.memos.whole || memos.length)) {
      y += 4;
      const lineOut = (str, x, kind, ref) => { if (!fits(LINE)) start(); addText(page, page.svg, pageFrame, str, x, y + TEXT.memo, TEXT.memo, kind); plan.memoLines.push({ page: page.no, y, kind, str, ref }); y += LINE; };
      if (!fits(8 + LINE)) start();
      addText(page, page.svg, pageFrame, 'メモ', PAGE.left, y + TEXT.memoHead, TEXT.memoHead, 'memo-head'); y += 8;
      fx.memos.whole.split('\n').filter(Boolean).forEach((para, k) => {
        for (const l of wrap(para, PAGE.right - PAGE.left, TEXT.memo)) lineOut(l, PAGE.left, 'memo', 'whole' + k);
        y += PARA_GAP;
      });
      for (const m of memos) {
        const head = `${m.mark} ${m.label}：`;
        // first line uses full width; re-wrap remainder with hanging indent
        const firstLines = wrap(head + m.text, PAGE.right - PAGE.left, TEXT.memo);
        const first = firstLines[0], rest = (head + m.text).slice(first.length);
        lineOut(first, PAGE.left, 'memo', m.mark);
        for (const l of rest ? wrap(rest, PAGE.right - PAGE.left - HANG, TEXT.memo) : []) lineOut(l, PAGE.left + HANG, 'memo', m.mark);
        y += 1;
      }
    }
    // page numbers
    for (const p of pages) addText(p, p.svg, pageFrame, `${p.no} / ${pages.length}`, 105, 290, TEXT.pageno, 'pageno', 'middle');
    const heads = fx.notes.filter(n => n.pitch !== 'R').length;
    return {
      fixture: fx.id, variant: variantId, variantLabel: variant.label, code,
      pages: pages.map(p => p.svg), texts: pages.flatMap(p => p.texts), plan,
      meta: {
        notes: heads, chords: fx.chords.length, rows: variant.rows, memos: memos.length,
        memoSource: variant.analysis ? textOnly([fx.memos.whole.replace(/\n/g, ''), ...memos.map(m => `${m.mark} ${m.label}：${m.text}`)].join('')) : '',
        shapes: pages.reduce((n, p) => n + p.svg.querySelectorAll('path[data-kind$="-shape"]').length, 0),
      },
    };
  }

  root.PocRender = { build, PAGE, K, W, FONT, MUSICFONT, width, runs, wrap };
})(window);
