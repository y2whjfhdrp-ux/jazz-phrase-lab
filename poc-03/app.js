// POC-03 editor UI: tools, pointer handling, on-screen keyboard, PC keys, undo/redo.
(function () {
  const M = JPLModel, R = JPLRender, $ = s => document.querySelector(s);
  const port = $('#port'), sheet = $('#sheet'), statusBox = $('#status');
  const MOVE_LIMIT = 10; // CSS px; more than this between down and up is a scroll, not a tap
  const HOLD_MS = 250;   // finger kept still this long -> slide up/down to adjust the pitch
  const SLIDE_PX = 15;   // CSS px of vertical slide per staff step while adjusting
  const SLIDE_X_PX = 30; // CSS px of horizontal slide per input position while adjusting

  const examples = {
    '空の16小節': () => M.create({ meters: Array(16).fill('4/4') }),
    '空の4小節': () => M.create({ meters: Array(4).fill('4/4') }),
    'ii-V-Iの例（2小節）': () => M.create({ meters: ['4/4', '4/4'], notes: [['D4', 480], ['F4', 480], ['A4', 480], ['C5', 480], ['B4', 480], ['G4', 480], ['F4', 480], ['D4', 480], ['E4', 1920], ['R', 1920]] }),
    '変拍子（3/4・7/8・5/4）': () => M.create({ meters: ['3/4', '7/8', '5/4'] }),
  };

  const ui = {
    tool: 'input', edit: 'overwrite', len: 960, dot: false, rest: false, acc: '', layout: 'wrap', zoom: 1, octave: 4, flats: false,
    selected: null, cursor: 0,
  };
  const app = {
    ui, score: examples['空の16小節'](), undo: [], redo: [], layout: null, log: [], listeners: new Set(),
    pointerStats: { taps: 0, commits: 0, cancelled: 0, outside: 0 },
  };
  window.JPL = app;

  // ---------- helpers ----------
  const lenNow = () => ui.dot ? ui.len * 1.5 : ui.len;
  const frame = () => new Promise(r => requestAnimationFrame(r));
  function setStatus(text, error) { statusBox.textContent = text; statusBox.classList.toggle('error', !!error); }
  const BEAT_NAMES = t => { const q = Math.floor(t / 960) + 1, r = t % 960; return q + '拍' + (r ? ({ 240: '1/4', 480: '裏', 720: '3/4' }[r] || '+' + r) : ''); };
  function describe(tick) { const b = M.bars(app.score).find(x => x.start <= tick && tick < x.end); return b ? (b.i + 1) + '小節 ' + BEAT_NAMES(tick - b.start) : '終端'; }
  app.describe = describe;
  const PITCH_JA = p => p === 'R' ? '休符' : p.replace('#', '♯').replace(/b(\d)/, '♭$1').replace('n', '♮');
  app.pitchJa = PITCH_JA;

  function redraw() {
    const t = performance.now();
    const width = port.clientWidth - 2;
    app.layout = R.draw(sheet, app.score, { width, scale: ui.zoom, mode: ui.layout });
    if (ui.selected && !app.score.notes.some(n => n.id === ui.selected)) ui.selected = null;
    app.layout.highlight(ui.selected); app.layout.cursor(Math.min(ui.cursor, M.total(app.score)));
    app.drawMs = performance.now() - t;
    app.listeners.forEach(f => f('draw'));
    updateButtons();
    return app.layout;
  }
  app.redraw = redraw;

  function updateButtons() {
    document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === ui.tool));
    document.querySelectorAll('[data-edit]').forEach(b => b.classList.toggle('on', b.dataset.edit === ui.edit));
    document.querySelectorAll('[data-len]').forEach(b => b.classList.toggle('on', +b.dataset.len === ui.len));
    document.querySelectorAll('[data-acc]').forEach(b => b.classList.toggle('on', b.dataset.acc === ui.acc));
    $('#dot').classList.toggle('on', ui.dot); $('#restBtn').classList.toggle('on', ui.rest);
    $('#undo').disabled = !app.undo.length; $('#redo').disabled = !app.redo.length;
    const sel = ui.selected && app.score.notes.find(n => n.id === ui.selected);
    $('#up').disabled = $('#down').disabled = !sel || sel.pitch === 'R'; $('#del').disabled = !sel;
    $('#octLabel').textContent = 'C' + ui.octave + '〜B' + (ui.octave + 2);
    $('#flatSpell').textContent = '黒鍵：' + (ui.flats ? '♭' : '♯');
  }

  // Run an edit, measure from the triggering event to the frame after the redraw.
  async function apply(kind, fn, startedAt = performance.now(), extra = {}) {
    let r;
    try { r = fn(app.score); } catch (e) {
      if (!(e instanceof M.EditError)) throw e;
      setStatus('入力できません：' + e.message, true); app.log.push({ kind, refused: e.code, ...extra }); return null;
    }
    const errors = M.validate(r.score);
    if (errors.length) { setStatus('内部エラー：' + errors.join('; '), true); app.log.push({ kind, invalid: errors }); return null; }
    app.undo.push(app.score); app.redo = []; app.score = r.score;
    if (r.id) ui.selected = ui.tool === 'select' ? r.id : null;
    if (extra.cursorAfter !== undefined) ui.cursor = extra.cursorAfter;
    redraw(); await frame(); await frame();
    const ms = performance.now() - startedAt;
    const entry = { kind, ms: +ms.toFixed(1), drawMs: +app.drawMs.toFixed(1), id: r.id, ...extra };
    app.log.push(entry);
    const n = r.id && app.score.notes.find(x => x.id === r.id);
    setStatus((n ? PITCH_JA(n.pitch) + '（' + describe(n.at) + '）' : kind) + ' ／ 応答 ' + ms.toFixed(0) + ' ms');
    app.listeners.forEach(f => f('edit', entry, r));
    return entry;
  }
  app.apply = apply;

  // Ticks the current tool may target inside one bar.
  function candidates(bar) {
    const own = app.score.notes.filter(n => n.at >= bar.start && n.at < bar.end).map(n => n.at);
    if (ui.edit === 'insert') {
      const t = [...own]; if (bar.i === M.bars(app.score).length - 1) t.push(bar.end); return t;
    }
    const len = lenNow(), grid = Math.min(ui.dot ? ui.len / 2 : ui.len, 960);
    const set = new Set(own);
    for (let t = bar.start; t < bar.end; t += grid) set.add(t);
    return [...set];
  }
  app.candidates = candidates;

  function enter(at, pitch, startedAt, extra = {}) {
    const len = lenNow();
    const fn = ui.edit === 'insert' ? s => M.insert(s, at, len, pitch) : s => M.overwrite(s, at, len, pitch);
    return apply(ui.edit === 'insert' ? 'insert' : 'overwrite', fn, startedAt, { at, len, pitch, cursorAfter: at + len, ...extra });
  }
  app.enter = enter;

  // ---------- pointer input on the score ----------
  let active = null;
  const ghostLabel = $('#ghostLabel');
  function hideGhost() { app.layout?.clearOverlay('ghost'); ghostLabel.hidden = true; }
  const pitchOf = step => ui.rest ? 'R' : M.pitchForStep(app.score.clef, step, ui.acc);
  // Ghost note in the staff plus a large label well above the finger (the finger hides the staff).
  // Ghost note in the staff plus a magnifier beside the finger (the finger hides the staff).
  const MAG_W = 230, MAG_H = 250, MAG_SCALE = 2.2; // CSS px; magnification relative to 100%
  function showGhost(a) {
    const L = app.layout, h = a.hit; L.clearOverlay('ghost');
    const step = ui.rest ? 4 : h.step;
    L.marker(h.bar, h.tick, step, 'ghost' + (a.adjust ? ' adjusting' : ''));
    ghostLabel.querySelector('.name').textContent = PITCH_JA(pitchOf(h.step));
    ghostLabel.querySelector('.where').textContent = describe(h.tick) + (a.adjust ? '　↕↔' : '');
    ghostLabel.classList.toggle('adjusting', !!a.adjust);
    // Zoomed copy of the staff around the ghost note.
    const x = L.xForTick(h.bar, h.tick), y = L.yForStep(h.bar, step), mid = h.bar.top + h.bar.half * 4;
    const vw = (MAG_W - 4) / MAG_SCALE, vh = (MAG_H - 64) / MAG_SCALE, cy = Math.max(Math.min((mid + y) / 2, y + vh / 2 - 14), y - vh / 2 + 14);
    const clone = L.svg.cloneNode(true);
    clone.removeAttribute('style'); clone.setAttribute('width', MAG_W - 4); clone.setAttribute('height', MAG_H - 64);
    clone.setAttribute('viewBox', `${x - vw / 2} ${cy - vh / 2} ${vw} ${vh}`);
    ghostLabel.querySelector('.lens').replaceChildren(clone);
    // Beside the finger (right if there is room, else left), a little above it, inside the window.
    const left = a.x + 60 + MAG_W < innerWidth - 8 ? a.x + 60 : a.x - 60 - MAG_W;
    const top = Math.max(8, Math.min(innerHeight - MAG_H - 8, a.y - MAG_H + 40));
    ghostLabel.style.left = Math.max(8, left) + 'px'; ghostLabel.style.top = top + 'px'; ghostLabel.hidden = false;
  }
  function cancel(reason) { if (!active) return; clearTimeout(active.timer); app.pointerStats.cancelled++; app.log.push({ kind: 'cancel', reason }); app.listeners.forEach(f => f('cancel', reason, active)); active = null; hideGhost(); }
  function scrollPos() { return [port.scrollLeft, port.scrollTop, window.scrollX, window.scrollY]; }

  port.addEventListener('pointerdown', e => {
    if (active) { cancel('multi'); return; }
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    app.pointerStats.taps++;
    if (performance.now() - lastScrollAt < SCROLL_QUIET_MS) { app.pointerStats.cancelled++; app.log.push({ kind: 'cancel', reason: 'scroll-stop' }); app.listeners.forEach(f => f('cancel', 'scroll-stop', null)); return; }
    const L = app.layout;
    const hit = ui.tool === 'input' ? L.locate(e.clientX, e.clientY, candidates) : null;
    const glyph = ui.tool === 'select' ? L.nearestGlyph(e.clientX, e.clientY) : null;
    const a = active = { id: e.pointerId, x: e.clientX, y: e.clientY, down: e.timeStamp, scroll: scrollPos(), hit, glyph };
    if (hit && !hit.outside) {
      a.firstStep = hit.step; a.firstTick = hit.tick; showGhost(a);
      // Hold still -> adjust mode: vertical slides change the pitch instead of scrolling.
      if (!ui.rest) a.timer = setTimeout(() => { if (active !== a) return; a.adjust = true; a.baseY = a.lastY ?? a.y; a.baseX = a.lastX ?? a.x; a.baseStep = hit.step;
        a.ticks = candidates(hit.bar).sort((p, q) => p - q); a.baseIndex = a.ticks.indexOf(hit.tick); showGhost(a); }, HOLD_MS);
    }
  });
  port.addEventListener('pointermove', e => {
    if (!active || e.pointerId !== active.id) return;
    const a = active; a.lastY = e.clientY; a.lastX = e.clientX;
    if (a.adjust) {
      // Vertical: one staff step per SLIDE_PX. Horizontal: one input position per SLIDE_X_PX, within the bar.
      const step = Math.max(R.STEP_MIN, Math.min(R.STEP_MAX, a.baseStep + Math.round((e.clientY - a.baseY) / SLIDE_PX)));
      const i = Math.max(0, Math.min(a.ticks.length - 1, a.baseIndex + Math.round((e.clientX - a.baseX) / SLIDE_X_PX)));
      const tick = a.ticks[i];
      if (step !== a.hit.step || tick !== a.hit.tick) { a.hit = { ...a.hit, step, tick }; a.movedTime = a.movedTime || tick !== a.firstTick; showGhost(a); }
      return;
    }
    if (Math.hypot(e.clientX - a.x, e.clientY - a.y) > MOVE_LIMIT) cancel('moved');
  });
  // While adjusting, keep Safari from scrolling (needs a non-passive touchmove listener).
  port.addEventListener('touchmove', e => { if (active?.adjust) e.preventDefault(); }, { passive: false });
  port.addEventListener('pointercancel', e => { if (active && e.pointerId === active.id) cancel('pointercancel'); });
  // A tap that lands while (or just after) the score is still moving only stops the scroll on iOS; never enter a note from it.
  const SCROLL_QUIET_MS = 300;
  let lastScrollAt = -1e9;
  port.addEventListener('scroll', () => { lastScrollAt = performance.now(); if (active) cancel('scroll'); }, { passive: true });
  port.addEventListener('pointerup', e => {
    if (!active || e.pointerId !== active.id) return;
    const a = active; active = null; clearTimeout(a.timer); hideGhost();
    if (!a.adjust && scrollPos().some((v, i) => Math.abs(v - a.scroll[i]) > 1)) { app.pointerStats.cancelled++; app.log.push({ kind: 'cancel', reason: 'scrolled' }); app.listeners.forEach(f => f('cancel', 'scrolled', a)); return; }
    const startedAt = e.timeStamp || performance.now();
    const tap = { x: a.x, y: a.y, holdMs: +(e.timeStamp - a.down).toFixed(0), pointerType: e.pointerType };
    if (ui.tool === 'input') {
      if (!a.hit || a.hit.outside) { app.pointerStats.outside++; setStatus('五線の範囲外です（加線3本まで）'); app.listeners.forEach(f => f('outside', tap)); return; }
      app.pointerStats.commits++;
      const pitch = ui.rest ? 'R' : M.pitchForStep(app.score.clef, a.hit.step, ui.acc);
      enter(a.hit.tick, pitch, startedAt, { source: 'tap', tap: { ...tap, step: a.hit.step, firstStep: a.firstStep, firstTick: a.firstTick, adjusted: !!a.adjust, dx: +(a.hit.dx * ui.zoom).toFixed(1) } });
    } else {
      const g = a.glyph;
      ui.selected = g ? g.id : null;
      if (g) ui.cursor = app.score.notes.find(n => n.id === g.id).at;
      app.layout.highlight(ui.selected); app.layout.cursor(ui.cursor); updateButtons();
      const n = g && app.score.notes.find(x => x.id === g.id);
      frame().then(frame).then(() => {
        const ms = performance.now() - startedAt;
        app.log.push({ kind: 'select', id: ui.selected, ms: +ms.toFixed(1), source: 'tap', tap });
        setStatus(n ? '選択：' + PITCH_JA(n.pitch) + '（' + describe(n.at) + '）／ 応答 ' + ms.toFixed(0) + ' ms' : '選択なし');
        app.listeners.forEach(f => f('select', n, tap));
      });
    }
  });

  // ---------- toolbar ----------
  document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { ui.tool = b.dataset.tool; if (ui.tool === 'input') ui.selected = null; app.layout.highlight(ui.selected); updateButtons(); });
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { ui.edit = b.dataset.edit; updateButtons(); });
  document.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => { ui.acc = b.dataset.acc; updateButtons(); });
  document.querySelectorAll('[data-len]').forEach(b => b.onclick = e => setLen(+b.dataset.len, e.timeStamp));
  $('#dot').onclick = e => { ui.dot = !ui.dot; lengthOfSelection(e.timeStamp); };
  $('#restBtn').onclick = () => { ui.rest = !ui.rest; updateButtons(); };
  function setLen(len, t) { ui.len = len; lengthOfSelection(t); }
  function lengthOfSelection(t) {
    updateButtons();
    if (ui.tool !== 'select' || !ui.selected) return;
    const id = ui.selected;
    apply('length', s => M.setLength(s, id, lenNow(), ui.edit), t, { len: lenNow(), source: 'button' });
  }
  function movePitch(dir, t) {
    const n = app.score.notes.find(x => x.id === ui.selected); if (!n || n.pitch === 'R') return;
    const next = M.semitone(n.pitch, dir), step = M.stepForPitch(app.score.clef, next);
    if (step < R.STEP_MIN || step > R.STEP_MAX) return;
    apply('pitch', s => M.setPitch(s, n.id, next), t, { source: 'button', pitch: next });
  }
  $('#up').onclick = e => movePitch(1, e.timeStamp); $('#down').onclick = e => movePitch(-1, e.timeStamp);
  function del(t) {
    const id = ui.selected; if (!id) return;
    const n = app.score.notes.find(x => x.id === id);
    apply('delete', s => M.remove(s, id, ui.edit), t, { source: 'button', cursorAfter: n.at });
    ui.selected = null;
  }
  $('#del').onclick = e => del(e.timeStamp);
  function history(from, to, t) {
    if (!from.length) return; to.push(app.score); app.score = from.pop();
    redraw(); frame().then(frame).then(() => { const ms = performance.now() - t; app.log.push({ kind: from === app.undo ? 'undo' : 'redo', ms: +ms.toFixed(1) }); setStatus((from === app.undo ? '戻す' : 'やり直す') + ' ／ 応答 ' + ms.toFixed(0) + ' ms'); });
  }
  $('#undo').onclick = e => history(app.undo, app.redo, e.timeStamp);
  $('#redo').onclick = e => history(app.redo, app.undo, e.timeStamp);
  $('#barAdd').onclick = e => apply('addBar', s => M.addBar(s), e.timeStamp, { source: 'button' });
  $('#barDel').onclick = e => {
    const bar = M.bars(app.score).find(b => b.start <= ui.cursor && ui.cursor < b.end) || M.bars(app.score).at(-1);
    apply('deleteBar', s => M.deleteBar(s, bar.i), e.timeStamp, { source: 'button', bar: bar.i, cursorAfter: bar.start });
  };
  $('#layoutSel').onchange = e => { ui.layout = e.target.value; redraw(); };
  $('#zoomSel').onchange = e => { ui.zoom = +e.target.value / 100; redraw(); };
  $('#clefSel').onchange = e => { app.score = { ...app.score, clef: e.target.value }; ui.octave = e.target.value === 'bass' ? 2 : 4; buildKeys(); redraw(); };
  for (const name of Object.keys(examples)) { const o = document.createElement('option'); o.textContent = name; $('#exampleSel').append(o); }
  $('#exampleSel').onchange = e => { app.load(examples[e.target.value]()); };
  app.load = score => { app.score = score; app.undo = []; app.redo = []; ui.selected = null; ui.cursor = 0; $('#clefSel').value = score.clef; redraw(); };
  app.examples = examples;

  // ---------- on-screen keyboard ----------
  const WHITE = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], BLACK = { C: ['C#', 'Db'], D: ['D#', 'Eb'], F: ['F#', 'Gb'], G: ['G#', 'Ab'], A: ['A#', 'Bb'] };
  function buildKeys() {
    const box = $('#keys'); box.replaceChildren();
    const whites = []; for (let o = 0; o < 3; o++) for (const w of WHITE) whites.push([w, ui.octave + o]);
    whites.push(['C', ui.octave + 3]);
    whites.forEach(([w, o], i) => {
      const b = document.createElement('button'); b.className = 'white'; b.textContent = w === 'C' ? 'C' + o : ''; b.dataset.pitch = w + o; box.append(b);
      if (BLACK[w] && i < whites.length - 1) {
        const k = document.createElement('button'); k.className = 'black'; k.dataset.black = JSON.stringify(BLACK[w].map(x => x[0] + x.slice(1) + o));
        k.style.left = `calc(${(i + 1) * 100 / whites.length}% - ${100 / whites.length / 3}%)`; k.style.width = `${100 / whites.length * 0.62}%`; box.append(k);
      }
    });
    updateButtons();
  }
  $('#keys').addEventListener('pointerdown', e => {
    const k = e.target.closest('button'); if (!k) return;
    e.preventDefault();
    const pitch = k.dataset.pitch || JSON.parse(k.dataset.black)[ui.flats ? 1 : 0];
    const named = !k.dataset.black && ui.acc ? pitch[0] + ui.acc + pitch.slice(1) : pitch;
    k.classList.add('down'); setTimeout(() => k.classList.remove('down'), 120);
    keyEnter(ui.rest ? 'R' : named, e.timeStamp, 'keyboard');
  });
  function keyEnter(pitch, t, source) {
    const total = M.total(app.score);
    if (ui.edit === 'overwrite' && ui.cursor >= total) { /* append: overwrite extends the phrase */ }
    return enter(ui.cursor, pitch, t, { source });
  }
  $('#octDown').onclick = () => { ui.octave = Math.max(1, ui.octave - 1); buildKeys(); };
  $('#octUp').onclick = () => { ui.octave = Math.min(6, ui.octave + 1); buildKeys(); };
  $('#flatSpell').onclick = () => { ui.flats = !ui.flats; updateButtons(); };

  // ---------- PC keyboard (MuseScore-like keys) ----------
  let lastPitch = 'C5';
  app.listeners.add((type, entry) => { if (type === 'edit' && entry.pitch && entry.pitch !== 'R') lastPitch = entry.pitch; });
  document.addEventListener('keydown', e => {
    if (e.target.matches('input, textarea, select')) return;
    const k = e.key, mod = e.ctrlKey || e.metaKey;
    if (mod && k.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? $('#redo').click() : $('#undo').click(); }
    if (mod && k.toLowerCase() === 'y') { e.preventDefault(); return $('#redo').click(); }
    if (/^[a-g]$/i.test(k) && !mod) {
      // Choose the octave closest to the previous note.
      const letter = k.toUpperCase(), base = M.diatonic(lastPitch);
      let best = null; for (let o = 1; o <= 7; o++) { const d = M.diatonic(letter + o); if (best === null || Math.abs(d - base) < Math.abs(best - base)) best = d; }
      return keyEnter(M.fromDiatonic(best, ui.acc), e.timeStamp, 'pc');
    }
    const lens = { 1: 120, 3: 240, 4: 480, 5: 960, 6: 1920, 7: 3840, 2: 120 };
    if (lens[k] && !mod) return setLen(lens[k], e.timeStamp);
    if (k === '.') { ui.dot = !ui.dot; return lengthOfSelection(e.timeStamp); }
    if (k === '0') return keyEnter('R', e.timeStamp, 'pc');
    if (k === 'ArrowUp') { e.preventDefault(); return movePitch(1, e.timeStamp); }
    if (k === 'ArrowDown') { e.preventDefault(); return movePitch(-1, e.timeStamp); }
    if (k === 'ArrowRight' || k === 'ArrowLeft') {
      e.preventDefault(); const ns = app.score.notes, i = ns.findIndex(n => n.at >= ui.cursor);
      const j = k === 'ArrowRight' ? Math.min(ns.length - 1, (i < 0 ? ns.length : i) + (ns[i]?.at === ui.cursor ? 1 : 0)) : Math.max(0, (i < 0 ? ns.length : i) - 1);
      ui.cursor = ns[j].at; ui.selected = ui.tool === 'select' ? ns[j].id : ui.selected; redraw(); return;
    }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); return del(e.timeStamp); }
    if (k === 'i' && !mod) { ui.edit = ui.edit === 'insert' ? 'overwrite' : 'insert'; updateButtons(); }
  });

  let resizeTimer; window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(redraw, 150); });
  buildKeys();
  document.fonts.ready.then(() => { redraw(); setStatus('準備完了：五線をタップすると選んだ音価で入力します'); app.listeners.forEach(f => f('ready')); app.ready = true; });
})();
