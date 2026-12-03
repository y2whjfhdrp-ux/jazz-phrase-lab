// POC-06 check page: play phrases with the settings, highlight the playing note, and run the measurements
// (spec §6 B/C, §8). window.POC06 is also driven by test/run-browser.mjs.
(function () {
  const $ = s => document.querySelector(s);
  const TL = PocTimeline, A = PocAudio, Q = PocPhrases;
  const SWINGS = [0.5, 0.6, 2 / 3, 0.75], BPMS = [40, 120, 180, 240, 320];
  const state = { score: null, byId: null, bank: null, player: null, results: { tests: [] }, hl: [], hlLog: [], startLog: [] };

  // ---------- phrases ----------
  const list = ['Q01', 'Q02', 'Q03', 'Q04', 'Q05', 'Q06', 'Q07', 'Q08', 'Q09', 'Q10'].map(id => [id, Q[id].title]);
  for (const x of ['X01', 'X02', 'X03', 'X04', 'X05']) list.push([x, `${x}（MuseScore 4.7.4の検証譜）`]);
  for (const [v, t] of list) $('#phrase').add(new Option(t, v));

  async function loadX(id) {
    const res = await fetch(`../poc-04/fixtures/musescore/${id}.musicxml`);
    return PocMusicXML.readFile(`${id}.musicxml`, new Uint8Array(await res.arrayBuffer())).score;
  }
  async function choose(id) {
    state.score = id.startsWith('X') ? await loadX(id) : Q[id];
    showScore();
  }
  function showScore() {
    const s = state.score;
    state.byId = PocRender.render(s, $('#score'), { width: Math.max(600, Math.min(1200, $('#score').clientWidth - 4)) });
    for (const sel of ['#from', '#to']) { $(sel).replaceChildren(); s.measures.forEach((m, i) => $(sel).add(new Option(m.number, i))); }
    $('#to').value = s.measures.length - 1;
    updateHints();
  }
  $('#phrase').onchange = e => choose(e.target.value);
  $('#file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { state.score = PocMusicXML.readFile(f.name, new Uint8Array(await f.arrayBuffer())).score; showScore(); }
    catch (err) { alertBox('読み込めません：' + err.message); }
  };
  const alertBox = m => { $('#out').textContent = m; };

  // ---------- settings ----------
  function swingValue() { return Number($('#swingFine').value) / 100; }
  $('#swing').onchange = () => { $('#swingFine').value = (Number($('#swing').value) * 100).toFixed(1); $('#swingVal').textContent = $('#swingFine').value; restartIfPlaying(); };
  $('#swingFine').oninput = () => { $('#swingVal').textContent = $('#swingFine').value; };
  $('#swingFine').onchange = restartIfPlaying;
  $('#bpm').onchange = restartIfPlaying;
  $('#metro').onchange = () => { if (state.player) state.player.metronome = $('#metro').checked; };
  function settings() {
    const s = state.score;
    const loop = $('#loop').checked ? { from: s.measures[+$('#from').value].at, to: (m => m.at + m.len)(s.measures[Math.max(+$('#from').value, +$('#to').value)]) } : null;
    return { bpm: Math.min(320, Math.max(40, Number($('#bpm').value) || 120)), swing: swingValue(), countIn: Number($('#countIn').value), loop };
  }
  function updateHints() {
    const tl = TL.build(state.score, { ...settings(), swing: 0.5 });
    const unit = { 2: '𝅗𝅥（二分）', 1.5: '♩.（付点四分）', 0.5: '♪（8分）', 1: '♩（四分）' }[tl.unitQ];
    $('#unit').textContent = `拍の単位：${unit}`;
    const meters = [...new Set(tl.meters)];
    const off = meters.filter(m => !TL.swingable({ beats: +m.split('/')[0], beatType: +m.split('/')[1] }));
    $('#note').textContent = off.length ? `${off.join('・')}の小節はSwingしません（Evenで再生）` : '';
  }

  // ---------- audio ----------
  async function prepare() {
    const t0 = performance.now();
    // Give Tone.js a plain AudioContext (not its compatibility wrapper) so that the ScriptProcessor fallback of the
    // detector and the native nodes work the same on every browser.
    Tone.setContext(new Tone.Context({ context: new (self.AudioContext || self.webkitAudioContext)({ latencyHint: 'interactive' }) }));
    state.bank = await A.loadSamples('samples/', (d, n) => { $('#status').textContent = `音源を準備中… ${d}/${n}`; });
    state.bank.clicks = A.makeClicks(Tone.getContext().rawContext);
    state.player = new A.Player(state.bank);
    try { await state.player.attachDetector('onset-worklet.js', { force: new URLSearchParams(location.search).get('detector') }); } catch (e) { state.detectorError = String(e); }
    state.player.onstop = why => { $('#playInfo').textContent = why === 'end' ? '終了' : '停止'; clearHL(); };
    state.results.samples = { count: state.bank.count, bytes: state.bank.bytes, loadMs: Math.round(state.bank.ms), trimsMs: state.bank.trims };
    $('#status').textContent = `準備完了（音源${state.bank.count}音、${(state.bank.bytes / 1048576).toFixed(2)} MB、${Math.round(performance.now() - t0)} ms）`;
    $('#play').disabled = false; $('#suite').disabled = false;
  }
  // iOS Safari: audio may only start inside a tap (spec §3.8)
  async function unlock() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { }
    if (Tone.getContext().state !== 'running') await Tone.start();
  }
  async function play(ev) {
    const tap = ev?.timeStamp ?? performance.now();
    const firstUnlock = Tone.getContext().state !== 'running';
    await unlock();
    const tl = TL.build(state.score, settings());
    const raw = Tone.getContext().rawContext;
    const t0 = state.player.start(tl, { sound: $('#sound').value, loop: $('#loop').checked, metronome: $('#metro').checked });
    const sched = performance.now();
    // tap -> first sound as heard (count-in excluded: the first scheduled event is the reference)
    const firstAt = t0 + (tl.countIn.length ? 0 : tl.musicStart);
    const rec = { firstUnlock, tapToScheduleMs: +(sched - tap).toFixed(1), tapToSoundMs: +(soundAt(firstAt, raw) - tap).toFixed(1),
      leadMs: +((t0 - raw.currentTime) * 1000).toFixed(1), outputLatencyMs: raw.outputLatency ? +(raw.outputLatency * 1000).toFixed(1) : null };
    state.startLog.push(rec);
    $('#playInfo').textContent = `再生中（タップ→音 ${rec.tapToSoundMs} ms${firstUnlock ? '・初回' : ''}）`;
    startHL();
  }
  // heard time of a context time in performance.now() ms. Right after the first unlock the output timestamp is still
  // stale, so fall back to "now + time until it is played + output latency" when the mapping is not plausible.
  function soundAt(ctxTime, raw) {
    const viaTs = state.player.perfOf(ctxTime);
    const direct = performance.now() + (ctxTime - raw.currentTime + (raw.outputLatency || raw.baseLatency || 0)) * 1000;
    return Math.abs(viaTs - direct) > 200 ? direct : viaTs;
  }
  function restartIfPlaying() { updateHints(); if (state.player?.playing) play(); }
  $('#play').onclick = play;
  $('#stop').onclick = () => state.player?.stop();
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.player?.playing) state.player.stop(); });
  document.addEventListener('keydown', e => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); state.player?.playing ? state.player.stop() : play(e); } });

  // ---------- highlight (spec §4) ----------
  let raf = 0, current = null;
  function clearHL() { if (current) PocRender.highlight(state.byId, current.ids, false); current = null; }
  function startHL() {
    cancelAnimationFrame(raf);
    const step = ts => {
      const p = state.player;
      if (!p.playing && !p.log.length) return;
      const now = p.audibleTime();
      // the latest attack that has been heard; graces highlight their main note
      let item = null;
      for (let i = p.log.length - 1; i >= 0; i--) { const l = p.log[i]; if ((l.kind === 'note' || l.kind === 'grace') && l.at <= now) { item = l; break; } }
      const ids = item ? (item.kind === 'grace' ? [p.log.find(x => x.kind === 'note' && x.at >= item.at)?.id] : item.ids) : null;
      const key = item ? item.at : null;
      if (key !== (current?.key ?? null)) {
        clearHL();
        if (item && now < item.at + Math.max(item.dur || 0, 0.05) + 0.02) {
          PocRender.highlight(state.byId, ids, true); current = { key, ids };
          // visible on the next paint: rAF timestamp of this frame + one frame is when it appears; we record the frame time
          state.hlLog.push({ diffMs: +(ts - p.perfOf(item.at)).toFixed(2) });
        }
      } else if (current && item && now > item.at + Math.max(item.dur || 0, 0.05) + 0.02) clearHL();
      if (p.playing || now < (p.log.at(-1)?.at ?? 0) + 2) raf = requestAnimationFrame(step); else clearHL();
    };
    raf = requestAnimationFrame(step);
  }

  // ---------- measurements ----------
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function env() {
    const raw = Tone.getContext().rawContext;
    return { ua: navigator.userAgent, sampleRate: raw.sampleRate, baseLatencyMs: raw.baseLatency ? raw.baseLatency * 1000 : null,
      outputLatencyMs: raw.outputLatency ? raw.outputLatency * 1000 : null, outputTimestamp: !!raw.getOutputTimestamp,
      audioSession: !!navigator.audioSession, screen: `${screen.width}x${screen.height}`, dpr: devicePixelRatio,
      orientation: screen.orientation?.type || null, secureContext: self.isSecureContext, detector: state.player?.detector || null, detectorError: state.detectorError || null };
  }
  // greedy matching of detected onset times to expected times (tolerance 20 ms)
  function match(actual, expected, tol = 0.02) {
    const pairs = [], used = new Set(); let j = 0;
    for (const e of expected) {
      while (j < actual.length && actual[j] < e - tol) j++;
      if (j < actual.length && Math.abs(actual[j] - e) <= tol && !used.has(j)) { pairs.push([actual[j], e]); used.add(j); j++; } else pairs.push([null, e]);
    }
    return { pairs, missing: pairs.filter(p => p[0] === null).length, extra: actual.length - used.size };
  }
  function stats(pairs) {
    const ok = pairs.filter(p => p[0] !== null);
    const iv = A.intervalErrors(ok.map(p => p[0]), ok.map(p => p[1]));
    const off = ok.map(p => (p[0] - p[1]) * 1000);
    return { n: ok.length, intervalP95Ms: +(A.pct(iv, 95) ?? 0).toFixed(3), intervalMaxMs: +Math.max(0, ...iv).toFixed(3),
      offsetMeanMs: +(off.reduce((s, x) => s + x, 0) / (off.length || 1)).toFixed(3), offsetSpreadMs: +(Math.max(...off) - Math.min(...off)).toFixed(3) };
  }
  const expectedTimes = (items) => items.filter(x => x.kind === 'note' || x.kind === 'grace').map(x => x.at ?? x.time);

  // B: offline rendering
  async function offlineSuite(log = () => { }) {
    const out = [];
    const shift = 0.1;
    for (const bpm of BPMS) for (const r of SWINGS) {
      const tl = TL.build(Q.Q01, { bpm, swing: r });
      const items = TL.flatten(tl, { start: shift });
      const { data, sampleRate } = await A.renderOffline(state.bank, items, { sound: 'test' });
      const on = A.detectOnsets(data, sampleRate);
      const m = match(on, expectedTimes(items), 0.005);
      out.push({ id: `B-Q01-${bpm}-${(r * 100).toFixed(1)}`, bpm, swing: r, missing: m.missing, extra: m.extra, ...stats(m.pairs) });
      log(`B Q01 ${bpm} ${(r * 100).toFixed(1)}`);
    }
    // seams and ties: Q08 L1/L2 three passes, Q04 (onset count = sounding notes)
    for (const [id, score, loop, passes] of [['Q08-L1', Q.Q08, Q.Q08loops.L1, 3], ['Q08-L2', Q.Q08, Q.Q08loops.L2, 3], ['Q04', Q.Q04, null, 1], ['Q05', Q.Q05, null, 1], ['Q03', Q.Q03, null, 1]]) {
      const tl = TL.build(score, { bpm: 120, swing: 2 / 3, loop });
      const items = TL.flatten(tl, { start: shift, passes });
      const { data, sampleRate } = await A.renderOffline(state.bank, items, { sound: 'test' });
      const on = A.detectOnsets(data, sampleRate);
      const m = match(on, expectedTimes(items), 0.005);
      out.push({ id: 'B-' + id, missing: m.missing, extra: m.extra, onsets: on.length, expected: expectedTimes(items).length, ...stats(m.pairs) });
    }
    // piano: each sample alone, attack delay after the head trim (§3.9)
    const delays = [];
    for (const name of A.SAMPLE_NAMES) {
      const m = { A: 9, C: 0, D: 2, F: 5 }[name[0]] + (name[1] === 's' ? 1 : 0), oct = Number(name.at(-1));
      const item = { kind: 'note', midi: 12 * (oct + 1) + m, time: 0.1, dur: 0.3, vel: 0.6 };
      const { data, sampleRate } = await A.renderOffline(state.bank, [item], { sound: 'piano', tail: 0.2 });
      const on = A.detectOnsets(data, sampleRate, { thr: 0.1, low: 0.01, relative: true });
      delays.push({ name, delayMs: on.length ? +((on[0] - 0.1) * 1000).toFixed(2) : null });
    }
    out.push({ id: 'B-piano-attack', delays, maxMs: Math.max(...delays.map(d => d.delayMs ?? 99)), minMs: Math.min(...delays.map(d => d.delayMs ?? -99)) });
    // MusicXML X01–X05: sounding-note count and an offline piano render without errors
    for (const x of ['X01', 'X02', 'X03', 'X04', 'X05']) {
      const score = await loadX(x);
      const tl = TL.build(score, { bpm: 160, swing: 2 / 3 });
      let expect = 0, prevTie = false;
      for (const ev of score.events) { if (!ev.rest && !(ev.tie?.stop && prevTie)) expect += 1 + (ev.graces?.length || 0); prevTie = !ev.rest && !!ev.tie?.start; }
      const items = TL.flatten(tl, { start: shift });
      const r = await A.renderOffline(state.bank, items, { sound: 'test' });
      const on = A.detectOnsets(r.data, r.sampleRate);
      const m = match(on, expectedTimes(items), 0.005);
      let err = null; try { await A.renderOffline(state.bank, items.slice(0, 40), { sound: 'piano' }); } catch (e) { err = String(e); }
      out.push({ id: 'B-' + x, sounding: tl.notes.length, expected: expect, missing: m.missing, extra: m.extra, pianoError: err, ...stats(m.pairs) });
    }
    return out;
  }

  // C: real time, the same signal as the speakers through the AudioWorklet detector
  async function playAndCollect(tl, opts) {
    const p = state.player, sr = Tone.getContext().rawContext.sampleRate;
    await p.flushDetector(); p.onsets = []; p.peaks = [];
    const recording = p.detector === 'recorder' ? p.startRecording() : null;
    if (recording) await sleep(300);
    const done = new Promise(res => { const prev = p.onstop; p.onstop = why => { p.onstop = prev; prev?.(why); res(why); }; });
    const t0 = p.start(tl, opts);
    let why = 'stop';
    if (opts.stopAfter) { await sleep(opts.stopAfter); p.stop(); await sleep(400); } else why = await done;
    await p.flushDetector();
    let on, peaks;
    if (recording) {
      const r = await recording.stop();
      on = A.detectOnsets(r.data, r.sampleRate).map(t => t + r.ctxStart);
      const blk = Math.round(r.sampleRate * 0.005); peaks = [];
      for (let i = 0; i < r.data.length; i += blk) { let m = 0; for (let j = i; j < Math.min(i + blk, r.data.length); j++) m = Math.max(m, Math.abs(r.data[j])); peaks.push([i / r.sampleRate + r.ctxStart, m]); }
    } else {
      on = p.onsets.map(f => f / sr);
      peaks = p.peaks.map(([f, m]) => [f / sr, m]);
    }
    // fixed offset of the detector: 0 for the worklet; the recording starts at an unknown point
    const exp = expectedTimes(p.log);
    let detOff = 0;
    if (recording && on.length && exp.length) {
      // try the first few detected onsets as the anchor of the first expected one; keep the anchor that fits best
      let off = 0, bestHits = -1;
      for (const cand of on.filter(t => t > t0 - 2).slice(0, 6)) {
        const o = cand - exp[0];
        const hits = exp.slice(0, 24).filter(e => on.some(t => Math.abs(t - o - e) < 0.002)).length;
        if (hits > bestHits) { bestHits = hits; off = o; }
      }
      const near = [];
      for (const e of exp.slice(0, 16)) { let best = null; for (const t of on) if (Math.abs(t - off - e) < 0.02 && (best === null || Math.abs(t - off - e) < Math.abs(best - off - e))) best = t; if (best !== null) near.push(best - e); }
      near.sort((a, b) => a - b);
      detOff = near.length ? near[Math.floor(near.length / 2)] : off;
    }
    on = on.map(t => t - detOff).filter(t => t >= t0 - 0.01);
    peaks = peaks.map(([t, m]) => [t - detOff, m]);
    return { t0, on, peaks, interrupted: !opts.stopAfter && why !== 'end', detOffMs: +(detOff * 1000).toFixed(2), log: p.log.slice(), stopAt: p.stopAt, late: p.log.filter(l => l.late).length };
  }
  async function realtimeSuite(log = () => { }, { long = false } = {}) {
    const out = [];
    for (const bpm of BPMS) for (const r of SWINGS) {
      const tl = TL.build(Q.Q01, { bpm, swing: r });
      const res = await playAndCollect(tl, { sound: 'test' });
      const m = match(res.on, expectedTimes(res.log));
      out.push({ id: `C-Q01-${bpm}-${(r * 100).toFixed(1)}`, bpm, swing: r, interrupted: res.interrupted, missing: m.missing, extra: m.extra, ...(m.missing ? { dbg: m.pairs.map(q => q[0] === null ? 'X' + (q[1] - res.t0).toFixed(3) : +((q[0] - q[1]) * 1000).toFixed(2)).join(' ') + ' | on ' + res.on.map(t => (t - res.t0).toFixed(3)).join(' ') } : {}), late: res.late, detOffMs: res.detOffMs, ...stats(m.pairs) });
      log(`C Q01 ${bpm} ${(r * 100).toFixed(1)}`);
    }
    // stop: 8 times at different moments. No onset after the stop; piano level gone within 100 ms
    const stops = [];
    for (let k = 0; k < 8; k++) {
      const sound = k % 2 ? 'piano' : 'test';
      const p = state.player; p.tap?.port.postMessage({ cmd: 'peaks', on: true });
      const tl = TL.build(Q.Q10, { bpm: 320, swing: 2 / 3, loop: { from: 0, to: 4 * 3840 } });
      const res = await playAndCollect(tl, { sound, loop: true, stopAfter: 700 + k * 137 });
      p.tap?.port.postMessage({ cmd: 'peaks', on: false });
      // the detector's fixed offset (0 for the worklet) from the onsets before the stop
      const before = match(res.on, expectedTimes(res.log.filter(l => l.at < res.stopAt - 0.05)));
      const offs = before.pairs.filter(q => q[0] !== null).map(q => q[0] - q[1]).sort((a, b) => a - b);
      const off = offs.length ? offs[Math.floor(offs.length / 2)] : 0;
      const after = res.on.filter(t => t - off > res.stopAt + 0.012).length;
      const tailPeak = Math.max(0, ...res.peaks.filter(([t]) => t - off > res.stopAt + 0.1).map(x => x[1]));
      stops.push({ sound, stopAfterMs: 700 + k * 137, detectorOffsetMs: +(off * 1000).toFixed(2), newOnsetsAfterStop: after, peakAfter100ms: +tailPeak.toFixed(5) });
    }
    out.push({ id: 'C-stop', stops, newOnsets: stops.reduce((s, x) => s + x.newOnsetsAfterStop, 0), maxPeakAfter100ms: Math.max(...stops.map(s => s.peakAfter100ms)) });
    log('C stop');
    // loop seam in real time: Q08 L2 (mid-note boundaries) 4 passes
    {
      const tl = TL.build(Q.Q08, { bpm: 180, swing: 2 / 3, loop: Q.Q08loops.L2 });
      const res = await playAndCollect(tl, { sound: 'test', loop: true, passes: 4 });
      const m = match(res.on, expectedTimes(res.log));
      out.push({ id: 'C-Q08-L2-loop', interrupted: res.interrupted, missing: m.missing, extra: m.extra, late: res.late, ...stats(m.pairs) });
    }
    if (long) {
      log('C 5分の連続再生（Q10, 120 BPM, Swing 66.7）…');
      const tl = TL.build(Q.Q10, { bpm: 120, swing: 2 / 3, loop: { from: 0, to: 16 * 3840 } });
      const raw = Tone.getContext().rawContext;
      const c0 = raw.currentTime, p0 = performance.now();
      const res = await playAndCollect(tl, { sound: 'test', loop: true, passes: 10 });
      const c1 = raw.currentTime, p1 = performance.now();
      const m = match(res.on, expectedTimes(res.log));
      const ok = m.pairs.filter(p => p[0] !== null).map(p => (p[0] - p[1]) * 1000);
      const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
      out.push({ id: 'C-Q10-5min', interrupted: res.interrupted, seconds: +(c1 - c0).toFixed(1), onsets: res.on.length, missing: m.missing, extra: m.extra, late: res.late,
        driftMs: +(avg(ok.slice(-10)) - avg(ok.slice(0, 10))).toFixed(3), audioVsWallPpm: +(((c1 - c0) * 1000 / (p1 - p0) - 1) * 1e6).toFixed(1), ...stats(m.pairs) });
    }
    return out;
  }

  async function runSuite({ long = false, offline = true, realtime = true } = {}) {
    await unlock();
    const lines = [];
    const log = s => { lines.push(s); $('#suiteInfo').textContent = s; };
    const r = { date: new Date().toISOString(), env: env(), samples: state.results.samples };
    if (offline) r.offline = await offlineSuite(log);
    if (realtime) r.realtime = await realtimeSuite(log, { long });
    r.start = state.startLog.slice(); r.highlight = summarizeHL();
    state.results.last = r;
    $('#out').textContent = JSON.stringify(summary(r), null, 1);
    $('#save').disabled = false; $('#suiteInfo').textContent = '完了';
    return r;
  }
  function summarizeHL() {
    const d = state.hlLog.map(x => x.diffMs);
    return { n: d.length, meanMs: d.length ? +(d.reduce((s, x) => s + x, 0) / d.length).toFixed(1) : null,
      p95AbsMs: d.length ? +A.pct(d.map(Math.abs), 95).toFixed(1) : null, maxAbsMs: d.length ? +Math.max(...d.map(Math.abs)).toFixed(1) : null };
  }
  function summary(r) {
    const pick = arr => (arr || []).map(x => ({ id: x.id, ...(x.interrupted ? { interrupted: '中断（タブが隠れた・停止）' } : {}), p95: x.intervalP95Ms, max: x.intervalMaxMs, missing: x.missing, extra: x.extra, late: x.late, ...(x.driftMs !== undefined ? { driftMs: x.driftMs, ppm: x.audioVsWallPpm } : {}), ...(x.newOnsets !== undefined ? { newOnsets: x.newOnsets, peak: x.maxPeakAfter100ms } : {}), ...(x.maxMs !== undefined ? { attackMin: x.minMs, attackMax: x.maxMs } : {}), ...(x.sounding !== undefined ? { sounding: x.sounding, expected: x.expected, pianoError: x.pianoError } : {}) }));
    return { env: r.env, samples: r.samples, offline: pick(r.offline), realtime: pick(r.realtime), start: r.start, highlight: r.highlight };
  }
  $('#suite').onclick = async () => { $('#suite').disabled = true; try { await runSuite({ long: $('#long').checked }); } catch (e) { alertBox('測定エラー：' + (e.stack || e)); } $('#suite').disabled = false; };
  $('#save').onclick = () => {
    const r = { ...state.results.last, start: state.startLog.slice(), highlight: summarizeHL(), highlightRaw: state.hlLog.slice(-500) };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' }));
    a.download = `poc06-results-${/iPad|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document ? 'iPad' : 'PC'}-${Date.now()}.json`;
    a.click();
  };

  window.POC06 = { state, runSuite, offlineSuite, realtimeSuite, play, choose, summarizeHL, env, unlock };
  choose('Q01').then(prepare).catch(e => { $('#status').textContent = '準備に失敗：' + e.message; });
})();
