// POC-03 editing model. Pure functions over a plain score object; no DOM.
// Times are absolute ticks (quarter = 960). Every tick of the phrase is covered
// by exactly one event (note or rest), so the sequence is always contiguous.
// Notes may cross barlines; the renderer splits them into tied fragments (FR-ED-07).
(function (root) {
  const MAX_BARS = 16; // normal bars, pickup excluded (FR-ED-02)
  const LETTERS = 'CDEFGAB';

  function barLength(meter) { const [n, d] = meter.split('/').map(Number); return n * 3840 / d; }
  function bars(score) {
    let start = 0;
    return score.meters.map((m, i) => {
      const len = i === 0 && score.pickup ? score.pickup : barLength(m);
      const bar = { i, meter: m, start, end: start + len };
      start += len; return bar;
    });
  }
  function total(score) { return bars(score).at(-1).end; }
  function normalBars(score) { return score.meters.length - (score.pickup ? 1 : 0); }
  function clone(score) { return { ...score, meters: [...score.meters], notes: score.notes.map(n => ({ ...n })) }; }
  function newId(s) { return 'e' + (s.nextId++); }

  function create({ meters = Array(4).fill('4/4'), clef = 'treble', pickup = 0, notes } = {}) {
    const s = { meters: [...meters], clef, pickup, notes: [], nextId: 1 };
    if (notes) { let at = 0; for (const [pitch, len] of notes) { s.notes.push({ id: newId(s), pitch, at, len }); at += len; } }
    pad(s); return s;
  }

  // Merge neighbouring rests and fill the tail with one rest so the phrase stays contiguous.
  function pad(s) {
    s.notes.sort((a, b) => a.at - b.at);
    const out = [];
    for (const n of s.notes) {
      if (n.len <= 0) continue;
      const last = out.at(-1);
      if (last && last.pitch === 'R' && n.pitch === 'R' && last.at + last.len === n.at) last.len += n.len;
      else out.push(n);
    }
    const end = total(s), tail = out.length ? out.at(-1).at + out.at(-1).len : 0;
    if (tail < end) {
      const last = out.at(-1);
      if (last && last.pitch === 'R') last.len += end - tail; else out.push({ id: newId(s), pitch: 'R', at: tail, len: end - tail });
    }
    s.notes = out; return s;
  }

  // Append bars (copying the last meter) until `end` fits. Throws past the 16-bar limit.
  function ensureLength(s, end) {
    while (total(s) < end) {
      if (normalBars(s) >= MAX_BARS) throw new EditError('limit', '通常小節は16小節までです');
      s.meters.push(s.meters.at(-1));
    }
  }
  class EditError extends Error { constructor(code, message) { super(message); this.code = code; } }

  // Shrink trailing rests (content after the last sounding note) by up to `amount` ticks.
  function trimTail(s, amount) {
    let left = amount;
    while (left > 0 && s.notes.length && s.notes.at(-1).pitch === 'R') {
      const r = s.notes.at(-1), cut = Math.min(r.len, left);
      r.len -= cut; left -= cut; if (!r.len) s.notes.pop();
    }
    return amount - left;
  }
  // Remove bars from the end while they contain only rest and exceed the original bar count.
  function dropEmptyBars(s, keep) {
    while (s.meters.length > keep) {
      const last = bars(s).at(-1);
      const lastSound = s.notes.filter(n => n.pitch !== 'R').reduce((x, n) => Math.max(x, n.at + n.len), 0);
      if (lastSound > last.start) break;
      s.meters.pop();
      s.notes = s.notes.filter(n => n.at < last.start).map(n => ({ ...n, len: Math.min(n.len, last.start - n.at) }));
    }
  }

  // Replace [at, at+len) with a new event. Overlapped notes are shortened; the part of a
  // note that sticks out after the new event becomes a rest (MuseScore-style overwrite).
  function overwrite(score, at, len, pitch) {
    const s = clone(score); ensureLength(s, at + len);
    const end = at + len, out = [];
    for (const n of s.notes) {
      const nEnd = n.at + n.len;
      if (nEnd <= at || n.at >= end) { out.push(n); continue; }
      if (n.at < at) out.push({ ...n, len: at - n.at });
      if (nEnd > end) out.push({ id: newId(s), pitch: 'R', at: end, len: nEnd - end });
    }
    const id = newId(s); out.push({ id, pitch, at, len }); s.notes = out; pad(s);
    return { score: s, id };
  }

  // Insert at an event onset (or the phrase end): later events move right by `len` and
  // barlines are laid over the shifted music again. Trailing rests absorb the growth first.
  function insert(score, at, len, pitch) {
    const s = clone(score);
    if (at !== total(s) && !s.notes.some(n => n.at === at)) throw new EditError('position', '挿入は音符・休符の頭で行います');
    for (const n of s.notes) if (n.at >= at) n.at += len;
    const id = newId(s); s.notes.push({ id, pitch, at, len }); s.notes.sort((a, b) => a.at - b.at);
    const end = () => s.notes.at(-1).at + s.notes.at(-1).len;
    if (end() > total(s)) trimTail(s, end() - total(s));
    ensureLength(s, end()); pad(s);
    return { score: s, id };
  }

  // Delete an event. Overwrite mode leaves a rest; insert mode closes the gap.
  function remove(score, id, mode = 'overwrite') {
    const s = clone(score), n = s.notes.find(x => x.id === id);
    if (!n) throw new EditError('missing', '対象がありません');
    if (mode === 'overwrite') { n.pitch = 'R'; delete n.acc; pad(s); return { score: s }; }
    const keep = s.meters.length;
    s.notes = s.notes.filter(x => x !== n); for (const x of s.notes) if (x.at > n.at) x.at -= n.len;
    pad(s); dropEmptyBars(s, keep); return { score: s };
  }

  function setPitch(score, id, pitch) {
    const s = clone(score), n = s.notes.find(x => x.id === id);
    if (!n) throw new EditError('missing', '対象がありません');
    n.pitch = pitch; return { score: s, id };
  }

  // Change the length of an event, keeping its onset. Overwrite mode eats/frees the
  // following material; insert mode shifts it.
  function setLength(score, id, len, mode = 'overwrite') {
    const n = score.notes.find(x => x.id === id);
    if (!n) throw new EditError('missing', '対象がありません');
    if (mode === 'overwrite') {
      if (len >= n.len) { const r = overwrite(score, n.at, len, n.pitch); return keepId(r, id); }
      const s = clone(score), m = s.notes.find(x => x.id === id);
      s.notes.push({ id: newId(s), pitch: 'R', at: m.at + len, len: m.len - len }); m.len = len; pad(s);
      return { score: s, id };
    }
    const s = clone(score), m = s.notes.find(x => x.id === id), delta = len - m.len, keep = s.meters.length;
    if (delta > 0) trimTail(s, delta);
    for (const x of s.notes) if (x.at > m.at) x.at += delta;
    m.len = len;
    const end = s.notes.reduce((e, x) => Math.max(e, x.at + x.len), 0);
    ensureLength(s, end); pad(s); if (delta < 0) dropEmptyBars(s, keep);
    return { score: s, id };
  }
  function keepId(r, id) { const n = r.score.notes.find(x => x.id === r.id); n.id = id; return { score: r.score, id }; }

  function addBar(score, meter) {
    const s = clone(score);
    if (normalBars(s) >= MAX_BARS) throw new EditError('limit', '通常小節は16小節までです');
    s.meters.push(meter || s.meters.at(-1)); pad(s); return { score: s };
  }
  // Delete bar i: events inside it disappear, events crossing it are shortened, later music moves left.
  function deleteBar(score, i) {
    const s = clone(score), b = bars(s)[i];
    if (!b) throw new EditError('missing', '小節がありません');
    if (s.meters.length <= 1) throw new EditError('limit', '最後の1小節は削除できません');
    const cut = b.end - b.start, out = [];
    for (const n of s.notes) {
      const nEnd = n.at + n.len;
      if (nEnd <= b.start) { out.push(n); continue; }
      if (n.at >= b.end) { out.push({ ...n, at: n.at - cut }); continue; }
      const keepLen = Math.max(0, b.start - n.at) + Math.max(0, nEnd - b.end);
      if (keepLen) out.push({ ...n, at: Math.min(n.at, b.start), len: keepLen });
    }
    s.meters.splice(i, 1); if (i === 0) s.pickup = 0;
    s.notes = out; pad(s); return { score: s };
  }

  function validate(s) {
    const errors = [], end = total(s);
    let at = 0; const ids = new Set();
    for (const n of s.notes) {
      if (n.at !== at) errors.push('gap/overlap at ' + at + ' (' + n.id + ' starts ' + n.at + ')');
      if (!(n.len > 0) || n.len % 120) errors.push('bad length ' + n.id + ' ' + n.len);
      if (ids.has(n.id)) errors.push('duplicate id ' + n.id); ids.add(n.id);
      if (n.pitch !== 'R' && !/^[A-G][#bn]?\d$/.test(n.pitch)) errors.push('bad pitch ' + n.id + ' ' + n.pitch);
      at = n.at + n.len;
    }
    if (at !== end) errors.push('content ends ' + at + ' but bars end ' + end);
    if (normalBars(s) > MAX_BARS) errors.push('more than 16 bars');
    return errors;
  }

  // Staff position helpers. Diatonic number = octave*7 + letter index (C4 = 28).
  function diatonic(pitch) { const m = /^([A-G])[#bn]?(\d)$/.exec(pitch); return Number(m[2]) * 7 + LETTERS.indexOf(m[1]); }
  function fromDiatonic(d, acc = '') { return LETTERS[((d % 7) + 7) % 7] + acc + Math.floor(d / 7); }
  const TOP_LINE = { treble: diatonic('F5'), bass: diatonic('A3') };
  // Staff step 0 = top line, +1 = one line/space lower.
  function pitchForStep(clef, step, acc = '') { return fromDiatonic(TOP_LINE[clef] - step, acc); }
  function stepForPitch(clef, pitch) { return TOP_LINE[clef] - diatonic(pitch); }
  const MIDI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function midi(p) { const m = /^([A-G])([#bn]?)(\d)$/.exec(p); return 12 * (+m[3] + 1) + MIDI[m[1]] + ({ '#': 1, b: -1 }[m[2]] || 0); }

  // One semitone up (dir=1, spelled with sharps) or down (dir=-1, flats): C→C#→D, E→F, D→Db→C.
  function semitone(p, dir) {
    const m = /^([A-G])([#bn]?)(\d)$/.exec(p), d = diatonic(p);
    const acc = m[2] === 'n' ? '' : m[2];
    if (dir > 0) {
      if (acc === 'b') return m[1] + m[3];
      if (acc === '#' || 'EB'.includes(m[1])) return fromDiatonic(d + 1, acc === '#' && 'EB'.includes(m[1]) ? '#' : '');
      return m[1] + '#' + m[3];
    }
    if (acc === '#') return m[1] + m[3];
    if (acc === 'b' || 'CF'.includes(m[1])) return fromDiatonic(d - 1, acc === 'b' && 'CF'.includes(m[1]) ? 'b' : '');
    return m[1] + 'b' + m[3];
  }

  const api = { semitone, MAX_BARS, EditError, create, bars, total, overwrite, insert, remove, setPitch, setLength, addBar, deleteBar, validate,
    diatonic, fromDiatonic, pitchForStep, stepForPitch, midi, barLength, clone };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.JPLModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
