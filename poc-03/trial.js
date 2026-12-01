// POC-03 measurement: 100 placement tasks, a 20-swipe scroll test, a manual
// checklist, and the results JSON.
(function () {
  const app = window.JPL, M = JPLModel, $ = s => document.querySelector(s);
  const port = $('#port');
  const params = new URLSearchParams(location.search);

  // Blocks follow the spec (section 4). Bars are 1-based in the text, 0-based here.
  const BLOCKS = [
    { name: 'A', zoom: 1, layout: 'wrap', count: 40, bars: [0, 15] },
    { name: 'B', zoom: 1.5, layout: 'wrap', count: 20, bars: [0, 15] },
    { name: 'C', zoom: 1.5, layout: 'wrap', count: 20, bars: [0, 15] },
    { name: 'D', zoom: 1, layout: 'line', count: 20, bars: [5, 15], scroll: true },
  ];
  const LENS = [[960, 35], [480, 35], [240, 20], [1920, 10]];
  const CHECKS = [
    'F01 上書き：4分音符の上に8分音符を入れると、残りが休符になる',
    'F02 挿入：音符の頭に挿入すると後続が右へずれ、小節線をまたぐ音がタイで結ばれる',
    'F03 小節境界：3拍目裏から2分音符を入れると、次の小節へ分割されタイで結ばれる',
    'F04 選択：選択モードで音符をタップすると青くなり、▲▼で音高が半音ずつ変わる（C→C♯→D）',
    'F05 音価変更：選択した音符の音価・付点を変えると、上書き／挿入の規則どおりに後続が変わる',
    'F06 削除：上書きでは休符に、挿入では後続が詰まる',
    'F07 戻す／やり直す：上の操作を順に戻し、やり直せる',
    'F08 小節＋／小節−：16小節を超えて追加できず、削除で後続が詰まる',
    'F09 画面鍵盤：カーソル位置に入力され、カーソルが次へ進む。黒鍵の♯／♭表記を切り替えられる',
    'F10 臨時記号：♯・♭・♮を付けて入力でき、同じ小節の後続には必要なときだけ臨時記号が付く',
    'F11 倍率75/150%と一段表示：スクロールした後もタップした位置に入る',
    'F12 2本指の拡大や長押しで、意図しない入力・選択が起きない',
    'F13 長押ししてなぞる：0.25秒置くとオレンジに変わり、上下になぞると1段ずつ音高、左右になぞると入力位置が変わり、指の横の拡大鏡で確かめて離すと確定する。その間スクロールしない',
  ];

  // Deterministic PRNG so every device gets the same task list.
  function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function makeTasks(seed = 3) {
    const rnd = mulberry32(seed), pick = list => { let x = rnd() * list.reduce((s, [, w]) => s + w, 0); for (const [v, w] of list) if ((x -= w) < 0) return v; return list.at(-1)[0]; };
    const tasks = [];
    for (const blk of BLOCKS) for (let i = 0; i < blk.count; i++) {
      const bar = blk.bars[0] + Math.floor(rnd() * (blk.bars[1] - blk.bars[0] + 1));
      const len = pick(LENS), slots = 3840 / len;
      const slot = Math.floor(rnd() * slots);
      // 60% inside the staff (steps 0..8), 40% on ledger lines/spaces (-6..-1, 9..14).
      const ledger = rnd() < 0.4;
      const step = ledger ? (rnd() < 0.5 ? -1 - Math.floor(rnd() * 6) : 9 + Math.floor(rnd() * 6)) : Math.floor(rnd() * 9);
      tasks.push({ n: tasks.length + 1, block: blk.name, bar, at: bar * 3840 + slot * len, len, step, pitch: M.pitchForStep('treble', step) });
    }
    return tasks;
  }

  const state = {
    seed: +(params.get('seed') || 3), tasks: [], results: [], index: -1, block: null, taskStartedAt: 0, cancelsInTask: 0, outsideInTask: 0,
    scroll: null, scrollRuns: [], checks: CHECKS.map(text => ({ text, result: '' })), startedAt: null,
  };
  app.trial = state;

  // ---------- task mode ----------
  function blockOf(t) { return BLOCKS.find(b => b.name === t.block); }
  function prepareBlock(blk) {
    app.ui.zoom = blk.zoom; app.ui.layout = blk.layout; $('#zoomSel').value = String(blk.zoom * 100); $('#layoutSel').value = blk.layout;
    app.load(M.create({ meters: Array(16).fill('4/4') }));
  }
  function showTask() {
    const t = state.tasks[state.index];
    if (!t) return finishTasks();
    const blk = blockOf(t);
    if (state.block !== blk.name) { state.block = blk.name; prepareBlock(blk); }
    Object.assign(app.ui, { tool: 'input', edit: 'overwrite', len: t.len, dot: false, rest: false, acc: '' });
    if (blk.scroll) { port.scrollLeft = 0; }
    app.redraw();
    state.taskStartedAt = performance.now(); state.cancelsInTask = 0; state.outsideInTask = 0;
    const lenName = { 3840: '全音符', 1920: '2分音符', 960: '4分音符', 480: '8分音符', 240: '16分音符' }[t.len];
    $('#taskText').innerHTML = `課題 ${t.n}/${state.tasks.length}（${blk.name}：倍率${blk.zoom * 100}%・${blk.layout === 'wrap' ? '折返し' : '一段'}）　<b>${t.bar + 1}小節 ${app.describe(t.at).split(' ')[1]}</b> に <b>${app.pitchJa(t.pitch)}</b> の${lenName}` + (blk.scroll ? '　→ 横にスクロールしてから入力' : '') + '　<small>（オレンジの枠。上の表示で音名を確かめ、違えば長押しで直してから離す）</small>';
  }
  function drawTarget() {
    const t = state.tasks[state.index]; if (!t || !app.layout) return;
    const L = app.layout; L.clearOverlay('target'); L.clearOverlay('targetBar');
    const bar = L.bars[t.bar]; L.shadeBar(t.bar, 'targetBar'); L.marker(bar, t.at, t.step, 'target');
  }
  // Client coordinates of the current target (used by the automated emulation run).
  state.targetPoint = () => {
    const t = state.tasks[state.index]; if (!t) return null; const L = app.layout, bar = L.bars[t.bar];
    return L.toClient(L.xForTick(bar, t.at), L.yForStep(bar, t.step));
  };
  // Half the distance to the nearest neighbouring candidate (CSS px) and half a staff step.
  state.targetTolerance = () => {
    const t = state.tasks[state.index], L = app.layout, bar = L.bars[t.bar], x = L.xForTick(bar, t.at);
    const gaps = app.candidates(bar).filter(c => c !== t.at).map(c => Math.abs(L.xForTick(bar, c) - x));
    return { x: Math.min(...gaps) / 2 * app.ui.zoom, y: bar.half / 2 * app.ui.zoom };
  };
  function record(result) {
    const t = state.tasks[state.index];
    state.results.push({ ...t, ...result, cancelled: state.cancelsInTask, outsideTaps: state.outsideInTask, zoom: app.ui.zoom, layout: app.ui.layout, scrollLeft: port.scrollLeft, scrollTop: port.scrollTop, elapsedMs: +(performance.now() - state.taskStartedAt).toFixed(0) });
    state.index++; showTask(); summarize();
  }
  app.listeners.add((type, entry, extra) => {
    if (type === 'draw') { drawTarget(); return; }
    if (state.scroll) return scrollEvent(type, entry, extra);
    if (state.index < 0 || state.index >= state.tasks.length) return;
    if (type === 'cancel') state.cancelsInTask++;
    if (type === 'outside') state.outsideInTask++;
    if (type === 'edit' && entry.source === 'tap') {
      const t = state.tasks[state.index];
      const got = { at: entry.at, len: entry.len, pitch: entry.pitch };
      record({ got, ok: got.at === t.at && got.len === t.len && got.pitch === t.pitch, pitchOk: got.pitch === t.pitch, timeOk: got.at === t.at, ms: entry.ms, drawMs: entry.drawMs, tap: entry.tap, stepError: entry.tap.step - t.step, tickError: got.at - t.at });
    }
  });
  function startTasks() {
    state.tasks = makeTasks(state.seed); state.results = []; state.index = 0; state.block = null; state.startedAt = new Date().toISOString();
    $('#task').hidden = false; $('#panel').open = false; showTask();
  }
  function finishTasks() {
    $('#taskText').textContent = '入力課題が終わりました。「検証」を開いて結果JSONを保存してください。';
    state.index = state.tasks.length; summarize();
    setTimeout(() => { if (!state.scroll && state.index >= state.tasks.length) { $('#task').hidden = true; $('#panel').open = true; } }, 1500);
  }
  $('#taskStart').onclick = startTasks;
  $('#taskSkip').onclick = () => record({ got: null, ok: false, skipped: true });
  $('#taskStop').onclick = () => { state.index = state.tasks.length; $('#task').hidden = true; summarize(); };

  // ---------- scroll test: swipes on the staff must never enter notes ----------
  function startScroll() {
    app.ui.zoom = 1.5; app.ui.layout = 'line'; $('#zoomSel').value = '150'; $('#layoutSel').value = 'line';
    app.load(M.create({ meters: Array(16).fill('4/4') }));
    Object.assign(app.ui, { tool: 'input', edit: 'overwrite', len: 480 });
    state.scroll = { startedAt: new Date().toISOString(), swipes: 0, unintended: 0, cancels: {}, distance: 0, phase: 'line' };
    $('#task').hidden = false; $('#panel').open = false; scrollText();
  }
  function scrollText() {
    const s = state.scroll;
    $('#taskText').innerHTML = s.phase === 'line'
      ? `スクロール試験 ${s.swipes}/10：五線の上に指を置いて<b>左右</b>に払い、譜面を動かしてください（入力されなければ合格）`
      : `スクロール試験 ${s.swipes}/20：五線の上に指を置いて<b>上下</b>に払ってください（入力されなければ合格）`;
  }
  let lastScroll = [0, 0];
  port.addEventListener('scroll', () => {
    if (!state.scroll) return; const d = Math.hypot(port.scrollLeft - lastScroll[0], port.scrollTop - lastScroll[1]);
    state.scroll.distance += d; lastScroll = [port.scrollLeft, port.scrollTop];
  }, { passive: true });
  function scrollEvent(type, entry) {
    const s = state.scroll;
    if (type === 'cancel') {
      s.cancels[entry] = (s.cancels[entry] || 0) + 1;
      if (entry === 'moved' || entry === 'pointercancel' || entry === 'scroll' || entry === 'scrolled') countSwipe();
    }
    if (type === 'edit' || type === 'select') { s.unintended++; s.events = [...(s.events || []), entry]; countSwipe(); }
  }
  // Each touch gesture ends in at most one cancel or one edit, so count those.
  function countSwipe() {
    const s = state.scroll; s.swipes++;
    if (s.swipes === 10 && s.phase === 'line') {
      s.phase = 'wrap'; app.ui.layout = 'wrap'; $('#layoutSel').value = 'wrap'; app.redraw();
    }
    if (s.swipes >= 20) { state.scrollRuns.push({ ...s, endedAt: new Date().toISOString() }); state.scroll = null; $('#taskText').textContent = 'スクロール試験が終わりました。'; setTimeout(() => { if (!state.scroll && !(state.index >= 0 && state.index < state.tasks.length)) { $('#task').hidden = true; $('#panel').open = true; } }, 1200); summarize(); return; }
    scrollText();
  }
  $('#scrollStart').onclick = startScroll;

  // ---------- manual checklist ----------
  function buildChecks() {
    const ol = $('#checks'); ol.replaceChildren();
    state.checks.forEach((c, i) => {
      const li = document.createElement('li'); li.textContent = c.text + '　';
      const sel = document.createElement('select'); for (const [v, t] of [['', '未確認'], ['pass', '合格'], ['fail', '不合格']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); }
      sel.value = c.result; sel.onchange = () => { c.result = sel.value; summarize(); };
      const note = document.createElement('input'); note.placeholder = 'メモ'; note.size = 24; note.oninput = () => { c.note = note.value; };
      li.append(sel, ' ', note); ol.append(li);
    });
  }

  // ---------- summary & save ----------
  function stats(values) {
    if (!values.length) return null; const v = [...values].sort((a, b) => a - b), q = p => v[Math.min(v.length - 1, Math.floor(p * v.length))];
    return { n: v.length, median: q(0.5), p95: q(0.95), max: v.at(-1) };
  }
  function summary() {
    const done = state.results.filter(r => !r.skipped), by = {};
    for (const r of state.results) (by[r.block] ||= []).push(r);
    const blocks = Object.fromEntries(Object.entries(by).map(([k, rs]) => [k, { n: rs.length, ok: rs.filter(r => r.ok).length, pitchErrors: rs.filter(r => r.got && !r.pitchOk).length, timeErrors: rs.filter(r => r.got && !r.timeOk).length, skipped: rs.filter(r => r.skipped).length }]));
    const byLen = {}; for (const r of state.results) { const b = (byLen[r.len] ||= { n: 0, ok: 0 }); b.n++; if (r.ok) b.ok++; }
    const ledger = state.results.filter(r => r.step < 0 || r.step > 8);
    const ops = app.log.filter(e => e.ms !== undefined);
    return {
      tasks: { planned: state.tasks.length, done: state.results.length, ok: state.results.filter(r => r.ok).length, rate: state.results.length ? +(state.results.filter(r => r.ok).length / state.results.length * 100).toFixed(1) : null, blocks, byLength: byLen, ledger: { n: ledger.length, ok: ledger.filter(r => r.ok).length } },
      adjusted: { n: state.results.filter(r => r.tap?.adjusted).length, ok: state.results.filter(r => r.tap?.adjusted && r.ok).length, firstGuessOk: state.results.filter(r => r.tap && r.tap.firstStep === r.step).length },
      tapLatency: stats(done.filter(r => r.ms !== undefined).map(r => r.ms)),
      allOpsLatency: stats(ops.map(e => e.ms)), over100ms: ops.filter(e => e.ms > 100).length,
      scroll: state.scrollRuns.map(s => ({ swipes: s.swipes, unintended: s.unintended, cancels: s.cancels })),
      checks: { pass: state.checks.filter(c => c.result === 'pass').length, fail: state.checks.filter(c => c.result === 'fail').length, total: state.checks.length },
      pointer: app.pointerStats,
    };
  }
  function summarize() { $('#summary').textContent = JSON.stringify(summary(), null, 1); }
  function resultJson() {
    return {
      poc: 'POC-03', version: 1, savedAt: new Date().toISOString(), seed: state.seed, deviceNote: $('#deviceNote').value,
      browser: navigator.userAgent, viewport: [innerWidth, innerHeight], port: [port.clientWidth, port.clientHeight], dpr: devicePixelRatio, maxTouchPoints: navigator.maxTouchPoints, vexflow: Vex.Flow.BUILD,
      summary: summary(), tasks: state.results, scrollRuns: state.scrollRuns, checks: state.checks, log: app.log,
    };
  }
  state.resultJson = resultJson; state.makeTasks = makeTasks; state.BLOCKS = BLOCKS;
  $('#save').onclick = () => {
    const blob = new Blob([JSON.stringify(resultJson(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'POC-03-results-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '') + '.json';
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  buildChecks(); summarize();
})();
