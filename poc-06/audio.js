// POC-06 sound: piano samples (Tone.Sampler), metronome/test clicks, the real-time player, offline rendering
// and onset detection. Browser only (Tone.js 15.1.22 from vendor/).
(function (root) {
  const Tone = root.Tone;
  const SAMPLE_NAMES = ['A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4',
    'C5', 'Ds5', 'Fs5', 'A5', 'C6', 'Ds6', 'Fs6', 'A6', 'C7'];
  const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const nameMidi = n => { const m = /^([A-G])(s?)(\d)$/.exec(n); return 12 * (+m[3] + 1) + NOTE[m[1]] + (m[2] ? 1 : 0); };
  const LOOKAHEAD = 0.2, TICK_MS = 25, START_DELAY = 0.03, STOP_FADE = 0.01;

  // §3.9: cut the silent head that MP3 decoders leave. Every sample is aligned on the first point that reaches
  // −20 dB of its peak, keeping 5 ms before it, so that all notes are heard the same time after their start.
  function trimHead(buf, ctx) {
    const d = buf.getChannelData(0);
    let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    const thr = peak * 0.1;
    let i = 0; while (i < d.length && Math.abs(d[i]) < thr) i++;
    const start = Math.max(0, i - Math.round(buf.sampleRate * 0.005));
    const out = ctx.createBuffer(buf.numberOfChannels, buf.length - start, buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(start), c);
    return { buffer: out, trimmedMs: start / buf.sampleRate * 1000 };
  }

  async function loadSamples(base, onProgress) {
    const ctx = Tone.getContext().rawContext;
    const t0 = performance.now();
    const buffers = {}, trims = {}; let bytes = 0, done = 0;
    await Promise.all(SAMPLE_NAMES.map(async name => {
      const res = await fetch(`${base}${name}.mp3`);
      if (!res.ok) throw new Error(`音源 ${name}.mp3 を読み込めません（${res.status}）`);
      const ab = await res.arrayBuffer(); bytes += ab.byteLength;
      const decoded = await new Promise((ok, ng) => ctx.decodeAudioData(ab, ok, ng)); // callback form for older Safari
      const t = trimHead(decoded, ctx);
      buffers[nameMidi(name)] = t.buffer; trims[name] = +t.trimmedMs.toFixed(2);
      onProgress?.(++done, SAMPLE_NAMES.length);
    }));
    return { buffers, trims, bytes, ms: performance.now() - t0, count: SAMPLE_NAMES.length };
  }

  // short sounds: metronome (strong/weak) and the measuring burst (starts at full amplitude on its first sample)
  function makeClicks(ctx) {
    const mk = (freq, ms, decay, amp) => {
      const n = Math.round(ctx.sampleRate * ms / 1000), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) { const t = i / ctx.sampleRate; d[i] = amp * Math.cos(2 * Math.PI * freq * t) * Math.exp(-t / decay); }
      return b;
    };
    return { strong: mk(1600, 40, 0.008, 0.9), weak: mk(1000, 40, 0.006, 0.7), test: mk(1000, 12, 0.0015, 0.8) };
  }

  // One playing "session": its own gain so that stop can silence anything already handed to the audio thread.
  function makeSession(bank, ctxTone, dest, sound) {
    const gain = new Tone.Gain(1).connect(dest);
    const raw = ctxTone.rawContext;
    const clicks = bank.clicks;
    let sampler = null;
    if (sound === 'piano') sampler = new Tone.Sampler({ urls: bank.buffers, release: 0.15, context: ctxTone }).connect(gain);
    const playBuf = (buf, time, vel) => {
      const src = raw.createBufferSource(); src.buffer = buf;
      const g = raw.createGain(); g.gain.value = vel;
      src.connect(g); Tone.connect(g, gain); src.start(time);
    };
    return {
      note(item, time) {
        if (sound === 'piano') sampler.triggerAttackRelease(Tone.Frequency(item.midi, 'midi').toNote(), Math.max(0.01, item.dur), time, item.vel);
        else playBuf(clicks.test, time, item.vel / 0.6);
      },
      click(item, time) { playBuf(item.strong ? clicks.strong : clicks.weak, time, item.strong ? 0.9 : 0.6); },
      stop(at) {
        gain.gain.cancelScheduledValues(at); gain.gain.setValueAtTime(1, at);
        gain.gain.linearRampToValueAtTime(0, at + STOP_FADE);
        setTimeout(() => { try { sampler?.releaseAll(); sampler?.dispose(); gain.dispose(); } catch { } }, (STOP_FADE + 0.3) * 1000);
      }
    };
  }

  // Real-time player: hands events to the audio thread at most LOOKAHEAD seconds ahead (spec §3.7).
  class Player {
    constructor(bank) {
      this.bank = bank; this.metronome = false; this.timer = null; this.log = []; this.onstop = null;
      this.master = new Tone.Gain(1).toDestination();
      this.tap = null;
    }
    // Stage C detector. AudioWorklet needs a secure context (https or localhost); an iPad opening the PC by its IP
    // address over http has none, so there the output is recorded (MediaRecorder) and analysed afterwards.
    async attachDetector(url, { force } = {}) {
      const ctx = Tone.getContext(), raw = ctx.rawContext;
      this.onsets = []; this.peaks = [];
      if (force !== 'recorder' && self.isSecureContext && raw.audioWorklet) {
        const sink = raw.createGain(); sink.gain.value = 0; sink.connect(raw.destination);
        await ctx.addAudioWorkletModule(url);
        this.tap = ctx.createAudioWorkletNode('onset-detector');
        Tone.connect(this.master, this.tap); this.tap.connect(sink);
        this.tap.port.onmessage = e => { this.onsets.push(...e.data.frames); if (e.data.peaks) this.peaks.push(...e.data.peaks); if (e.data.now !== undefined) this._flushed?.(e.data.now); };
        this.detector = 'worklet';
        return;
      }
      if (!self.MediaRecorder || !raw.createMediaStreamDestination) throw new Error('この環境では実時間の測定ができません');
      this.recDest = raw.createMediaStreamDestination();
      Tone.connect(this.master, this.recDest);
      this.tap = { port: { postMessage() { } } };
      this.detector = 'recorder';
    }
    flushDetector() {
      if (this.detector !== 'worklet') return Promise.resolve();
      return new Promise(ok => { this._flushed = now => { this._flushed = null; ok(now); }; this.tap.port.postMessage({ cmd: 'flush' }); });
    }
    // recorder mode: start/stop a recording; returns {data, sampleRate, ctxStart}
    startRecording() {
      const raw = Tone.getContext().rawContext;
      const rec = new MediaRecorder(this.recDest.stream), chunks = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      const stopped = new Promise(ok => { rec.onstop = ok; });
      rec.start();
      const ctxStart = raw.currentTime;
      return {
        async stop() {
          rec.stop(); await stopped;
          const ab = await new Blob(chunks, { type: rec.mimeType }).arrayBuffer();
          const buf = await new Promise((ok, ng) => raw.decodeAudioData(ab, ok, ng));
          return { data: buf.getChannelData(0), sampleRate: buf.sampleRate, ctxStart, mime: rec.mimeType };
        }
      };
    }
    get playing() { return !!this.timer; }

    // opts: { sound: 'piano'|'test', loop: bool, passes: max passes (Infinity), metronome }
    start(tl, opts = {}) {
      if (this.timer) this.stop();
      const ctx = Tone.getContext();
      const raw = ctx.rawContext;
      this.metronome = !!opts.metronome;
      this.session = makeSession(this.bank, ctx, this.master, opts.sound || 'piano');
      const t0 = raw.currentTime + START_DELAY;
      this.t0 = t0; this.tl = tl; this.log = []; this.stopAt = null;
      const maxPasses = opts.loop ? (opts.passes ?? Infinity) : 1;
      // event queue: count-in, then pass after pass (generated lazily)
      let pass = 0, queue = tl.countIn.map(c => ({ ...c, at: t0 + c.time, pass: -1 }));
      const fill = () => {
        while (pass < maxPasses && (queue.length === 0 || queue.at(-1).at < raw.currentTime + LOOKAHEAD * 2)) {
          const base = t0 + tl.musicStart + pass * tl.passLen;
          const items = tl.notes.map(n => ({ ...n, at: base + n.time, pass })).concat(tl.clicks.map(c => ({ ...c, at: base + c.time, pass })));
          items.sort((a, b) => a.at - b.at);
          queue = queue.concat(items); pass++;
        }
      };
      const run = () => {
        fill();
        const horizon = raw.currentTime + LOOKAHEAD;
        while (queue.length && queue[0].at < horizon) {
          const it = queue.shift();
          if (it.kind === 'click' && !this.metronome) continue;
          const late = it.at < raw.currentTime;
          if (it.kind === 'note' || it.kind === 'grace') this.session.note(it, it.at); else this.session.click(it, it.at);
          this.log.push({ kind: it.kind, at: it.at, midi: it.midi, id: it.id, ids: it.ids, dur: it.dur, pass: it.pass, late });
        }
        if (!queue.length && pass >= maxPasses) {
          const endAt = this.log.length ? Math.max(...this.log.slice(-8).map(l => l.at + (l.dur || 0))) : raw.currentTime;
          clearInterval(this.timer); this.timer = null;
          setTimeout(() => { if (!this.timer) this.onstop?.('end'); }, Math.max(0, (endAt - raw.currentTime) * 1000 + 300));
        }
      };
      run();
      this.timer = setInterval(run, TICK_MS);
      return t0;
    }
    stop() {
      const raw = Tone.getContext().rawContext;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      if (this.session) { this.stopAt = raw.currentTime; this.session.stop(raw.currentTime); this.session = null; }
      this.onstop?.('stop');
    }
    // audible clock: what is reaching the ears now (spec §4)
    audibleTime() {
      const raw = Tone.getContext().rawContext;
      if (raw.getOutputTimestamp) {
        const ts = raw.getOutputTimestamp();
        if (ts.contextTime > 0 && ts.performanceTime > 0) return ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
      }
      return raw.currentTime - (raw.outputLatency || raw.baseLatency || 0);
    }
    // convert an audio-clock time to performance.now() milliseconds as heard
    perfOf(ctxTime) {
      const raw = Tone.getContext().rawContext;
      const ts = raw.getOutputTimestamp?.();
      if (ts && ts.contextTime > 0) return ts.performanceTime + (ctxTime - ts.contextTime) * 1000;
      return performance.now() + (ctxTime - raw.currentTime + (raw.outputLatency || raw.baseLatency || 0)) * 1000;
    }
  }

  // Stage B: render a whole schedule offline (faster than real time) and return the samples
  async function renderOffline(bank, items, { sound = 'test', tail = 1, sampleRate = 48000 } = {}) {
    const end = items.reduce((m, it) => Math.max(m, it.time + (it.dur || 0)), 0) + tail;
    const out = await Tone.Offline(async ctx => {
      const s = makeSession({ ...bank, clicks: makeClicks(ctx.rawContext) }, ctx, ctx.destination, sound);
      for (const it of items) { if (it.kind === 'note' || it.kind === 'grace') s.note(it, it.time); else s.click(it, it.time); }
    }, end, 1, sampleRate);
    return { data: out.getChannelData(0), sampleRate };
  }

  // Same rule as the worklet, for rendered buffers
  function detectOnsets(data, sampleRate, { thr = 0.3, low = 0.02, quietMs = 4, relative = false } = {}) {
    let t = thr, l = low;
    if (relative) { let p = 0; for (let i = 0; i < data.length; i++) p = Math.max(p, Math.abs(data[i])); t = p * thr; l = p * low; }
    const need = Math.round(sampleRate * quietMs / 1000), out = [];
    let armed = true, quiet = 0;
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]);
      if (armed) { if (v > t) { out.push(i / sampleRate); armed = false; quiet = 0; } }
      else if (v < l) { if (++quiet >= need) armed = true; } else quiet = 0;
    }
    return out;
  }

  // statistics helpers
  function intervalErrors(actual, expected) {
    const n = Math.min(actual.length, expected.length), errs = [];
    for (let i = 1; i < n; i++) errs.push(Math.abs((actual[i] - actual[i - 1]) - (expected[i] - expected[i - 1])) * 1000);
    return errs;
  }
  function pct(arr, p) { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)]; }

  root.PocAudio = { SAMPLE_NAMES, loadSamples, trimHead, makeClicks, Player, renderOffline, detectOnsets, intervalErrors, pct,
    LOOKAHEAD, START_DELAY, STOP_FADE };
})(typeof self !== 'undefined' ? self : globalThis);
