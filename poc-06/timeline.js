// POC-06 playback timeline: score (POC-04 internal data, quarter = 960 ticks) + settings -> what to sound when.
// Pure calculation, no audio. Runs in the browser and in Node.js (spec §3).
// Times are seconds. Note/click times of one pass are relative to the start of the pass (loop range start).
(function (root) {
  const TPQ = 960;
  const SWING_METERS = new Set(['2/2', '2/4', '3/4', '4/4', '5/4', '7/4']);
  const COMPOUND = new Set(['6/8', '9/8', '12/8']);
  const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const GRACE_SEC = 0.05;        // ⑤ 50 ms per grace note
  const SAME_PITCH_GAP = 0.015;  // §3.3 cut 15 ms before a repeated pitch
  const VEL = { normal: 0.6, accent: 0.95 }; // accent ≈ +4 dB
  const EPS = 1e-9;

  const meterKey = t => `${t.beats}/${t.beatType}`;
  const barLen = t => t.beats * 4 * TPQ / t.beatType;
  // ④ beat unit of the BPM, metronome and count-in, in ticks
  function beatTicks(t) {
    const k = meterKey(t);
    if (k === '2/2') return 2 * TPQ;
    if (COMPOUND.has(k)) return 1.5 * TPQ;
    if (k === '7/8') return TPQ / 2;
    return TPQ * 4 / t.beatType;
  }
  const swingable = t => SWING_METERS.has(meterKey(t));
  const midiOf = p => 12 * (p.octave + 1) + STEP[p.step] + (p.alter || 0);

  // settings: { bpm, swing (0.5 = Even … 0.75), countIn (0|1|2), loop: {from, to} ticks | null, mutate: [] (tests only) }
  function build(score, settings) {
    const mut = new Set(settings.mutate || []);
    const r = settings.swing ?? 0.5;
    // measures with the meter carried forward; pickup beats are counted from the END of the bar (§3.1)
    let time = null;
    const ms = score.measures.map((m, i) => {
      time = m.time || time;
      const full = barLen(time);
      const pickup = !!m.pickup || (i === 0 && m.len < full);
      const offset = pickup && !mut.has('pickupFromStart') ? full - m.len : 0;
      return { at: m.at, len: m.len, time, full, pickup, offset, swing: r !== 0.5 && swingable(time) };
    });
    const total = ms.length ? ms.at(-1).at + ms.at(-1).len : 0;
    const first = ms.find(m => !m.pickup) || ms[0];
    const unitQ = beatTicks(first.time) / TPQ;            // ⑧ fixed for the whole phrase
    const qSec = 60 / settings.bpm / unitQ;

    const measureAt = tick => { let lo = 0; for (let i = 0; i < ms.length; i++) if (ms[i].at <= tick + EPS) lo = i; return ms[lo]; };
    // §3.2 swing map, in ticks
    function warp(tick) {
      const m = measureAt(tick);
      if (!m.swing) return tick;
      const p = tick - m.at + m.offset;
      const b = Math.floor(p / TPQ + EPS);
      const f = (p - b * TPQ) / TPQ;
      const g = f < 0.5 ? f * 2 * r : r + (f - 0.5) * 2 * (1 - r);
      return m.at - m.offset + (b + g) * TPQ;
    }
    // tuplet groups are not swung inside: linear between the warped ends of the group
    const spans = new Map();
    for (const ev of score.events) if (ev.tuplet) {
      const s = spans.get(ev.tuplet.group);
      if (!s) spans.set(ev.tuplet.group, { s: ev.at, e: ev.at + ev.len }); else s.e = ev.at + ev.len;
    }
    const spanList = mut.has('swingTuplets') ? [] : [...spans.values()];
    function sec(tick) {
      for (const sp of spanList) if (tick > sp.s + EPS && tick < sp.e - EPS) {
        const ws = warp(sp.s), we = warp(sp.e);
        return (ws + (tick - sp.s) / (sp.e - sp.s) * (we - ws)) / TPQ * qSec;
      }
      return warp(tick) / TPQ * qSec;
    }

    // §3.3 tied notes become one sounding note
    const groups = [];
    let open = null;
    for (const ev of score.events) {
      if (ev.rest) { open = null; continue; }
      const midi = midiOf(ev.pitch);
      if (open && ev.tie?.stop && open.midi === midi && !mut.has('retie')) {
        open.end = ev.at + ev.len; open.ids.push(ev.id);
        if (!ev.tie.start) open = null;
        continue;
      }
      const g = { id: ev.id, ids: [ev.id], midi, start: ev.at, end: ev.at + ev.len, artic: ev.artic || [],
        graces: (ev.graces || []).map(x => ({ id: x.id, midi: midiOf(x.pitch) })) };
      groups.push(g);
      open = ev.tie?.start ? g : null;
    }

    // §3.6 range of one pass
    const from = settings.loop ? settings.loop.from : (ms[0]?.at ?? 0);
    const to = settings.loop ? settings.loop.to : total;
    const T0 = sec(from);
    const passLen = sec(to) - T0;

    const notes = [];
    for (const g of groups) {
      if (!(g.start < to && g.end > from)) continue;
      const cs = Math.max(g.start, from), ce = Math.min(g.end, to);
      const reattack = g.start < from;
      if (reattack && mut.has('noReattack')) continue;
      const t0 = sec(cs) - T0, t1 = sec(ce) - T0;
      const written = t1 - t0;
      let mainAt = t0;
      if (!reattack && g.graces.length) {           // §3.4
        const n = g.graces.length;
        const each = Math.min(GRACE_SEC, written / 2 / n);
        const base = mut.has('graceBefore') ? t0 - n * each : t0;
        g.graces.forEach((x, i) => notes.push({ kind: 'grace', id: x.id, ids: [x.id], main: g.id, midi: x.midi, time: base + i * each, dur: each, vel: VEL.normal }));
        if (!mut.has('graceBefore')) mainAt = t0 + n * each;
      }
      const stacc = g.artic.includes('staccato');
      const dur = stacc ? written / 2 : t1 - mainAt;
      notes.push({ kind: 'note', id: g.id, ids: g.ids, midi: g.midi, time: mainAt, dur, end: t1,
        vel: g.artic.includes('accent') ? VEL.accent : VEL.normal, reattack, tick: cs, endTick: ce });
    }
    notes.sort((a, b) => a.time - b.time);
    // repeated pitch: cut the earlier one 15 ms before the next attack (also across the loop seam)
    for (let i = 0; i < notes.length; i++) {
      const a = notes[i];
      const next = notes.slice(i + 1).find(b => b.midi === a.midi && b.time > a.time + EPS)
        ?? (settings.loop ? (notes.find(b => b.midi === a.midi) && { time: notes.find(b => b.midi === a.midi).time + passLen }) : null);
      if (next && next.time <= a.time + a.dur + EPS) a.dur = Math.max(0.01, next.time - SAME_PITCH_GAP - a.time);
    }

    // §3.5 metronome clicks of one pass (the player decides whether to sound them)
    const clicks = [];
    for (const m of ms) {
      const unit = beatTicks(m.time);
      for (let j = 0; j * unit < m.full; j++) {
        const tick = m.at - m.offset + j * unit;
        if (tick < m.at - EPS || tick >= m.at + m.len - EPS) continue;
        if (tick < from - EPS || tick >= to - EPS) continue;
        clicks.push({ kind: 'click', time: sec(tick) - T0, strong: j === 0, tick });
      }
    }

    // §3.5 count-in in the first full bar's meter; a pickup enters inside the last count-in bar
    const countIn = [];
    const nBars = settings.countIn || 0;
    const ciUnit = beatTicks(first.time), perBar = Math.round(first.full / ciUnit);
    const ciLen = nBars * first.full / TPQ * qSec;
    for (let j = 0; j < nBars * perBar; j++) countIn.push({ kind: 'count', time: j * ciUnit / TPQ * qSec, strong: j % perBar === 0 });
    let musicStart = ciLen;
    if (nBars && ms[0].pickup && Math.abs(from - ms[0].at) < EPS) musicStart = ciLen - (sec(ms[0].at + ms[0].len) - T0);

    return { qSec, unitQ, from, to, passLen, musicStart, countIn, notes, clicks,
      swingBars: ms.map(m => m.swing), meters: ms.map(m => meterKey(m.time)), total };
  }

  // Absolute schedule of the first `passes` passes (for tests and offline rendering)
  function flatten(tl, { passes = 1, metronome = false, start = 0 } = {}) {
    const out = [];
    for (const c of tl.countIn) out.push({ ...c, time: start + c.time, pass: -1 });
    for (let k = 0; k < passes; k++) {
      const base = start + tl.musicStart + k * tl.passLen;
      for (const n of tl.notes) out.push({ ...n, time: base + n.time, pass: k });
      if (metronome) for (const c of tl.clicks) out.push({ ...c, time: base + c.time, pass: k });
    }
    return out.sort((a, b) => a.time - b.time);
  }

  const api = { build, flatten, beatTicks, midiOf, swingable, TPQ, GRACE_SEC, SAME_PITCH_GAP, VEL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PocTimeline = api;
})(typeof self !== 'undefined' ? self : globalThis);
