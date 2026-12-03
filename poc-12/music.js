// POC-12 music helpers: phrase notation, key signatures and the provisional analysis (degrees).
// The analysis here is only sample data for the PDF layout; the real analysis is POC-07's job (spec §1).
(function (root) {
  const LETTERS = 'CDEFGAB', PC = [0, 2, 4, 5, 7, 9, 11];
  const DUR = { w: 3840, 'h.': 2880, h: 1920, 'q.': 1440, q: 960, '8.': 720, 8: 480, '8t': 320, 16: 240, 32: 120 };
  const KEY_FIFTHS = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7,
    Am: 0, Em: 1, Bm: 2, 'F#m': 3, 'C#m': 4, 'G#m': 5, Dm: -1, Gm: -2, Cm: -3, Fm: -4, Bbm: -5, Ebm: -6 };
  const SHARPS = 'FCGDAEB';

  // "Bb4" -> {step:'B', alter:-1, oct:4}
  function parsePitch(s) {
    const m = /^([A-G])(##|#|bb|b)?(\d)$/.exec(s);
    if (!m) throw new Error('bad pitch ' + s);
    const alter = { '##': 2, '#': 1, bb: -2, b: -1 }[m[2]] || 0;
    return { step: m[1], alter, oct: +m[3] };
  }
  function midi(p) { return (p.oct + 1) * 12 + PC[LETTERS.indexOf(p.step)] + p.alter; }
  // key signature -> {F:1, C:1} style alteration map
  function keyMap(key) {
    const f = KEY_FIFTHS[key]; if (f === undefined) throw new Error('bad key ' + key);
    const map = {}; for (let i = 0; i < Math.abs(f); i++) map[f > 0 ? SHARPS[i] : SHARPS[6 - i]] = f > 0 ? 1 : -1;
    return map;
  }

  // Phrase notation: one string per bar, tokens "pitch:dur", "R:dur"; a trailing "~" ties into the next token.
  // Returns notes [{id, pitch, at, len}] in 960-per-quarter ticks. Tied tokens become one note (one id).
  function parseBars(bars, meters, pickup) {
    const notes = []; let at = 0, tieOpen = null, n = 0;
    const barStarts = []; let s = 0;
    bars.forEach((bar, i) => {
      barStarts.push(s);
      const [a, b] = meters[i].split('/').map(Number);
      const len = i === 0 && pickup ? pickup : a * 3840 / b;
      at = s;
      for (const tok of bar.trim().split(/\s+/)) {
        const m = /^([^:]+):([^~]+)(~?)$/.exec(tok); if (!m) throw new Error('bad token ' + tok);
        const d = DUR[m[2]]; if (!d) throw new Error('bad duration ' + tok);
        if (tieOpen) {
          if (tieOpen.pitch !== m[1]) throw new Error('tie to a different pitch at ' + tok);
          tieOpen.len += d; tieOpen = m[3] ? tieOpen : null;
        } else {
          const note = { id: 'n' + (n++), pitch: m[1], at, len: d };
          notes.push(note); if (m[3]) tieOpen = note;
        }
        at += d;
      }
      if (at !== s + len) throw new Error(`bar ${i} has ${at - s} ticks, expected ${len}`);
      s += len;
    });
    return { notes, barStarts, end: s };
  }

  function parseRoot(label) {
    const m = /^([A-G])([b#♭♯]?)/.exec(label); if (!m) throw new Error('bad chord ' + label);
    return { step: m[1], alter: { b: -1, '♭': -1, '#': 1, '♯': 1 }[m[2]] || 0 };
  }
  // interval label of pitch p above root r. tension=true uses 9/11/13 for 2/4/6.
  function degree(p, r, tension) {
    const num = (LETTERS.indexOf(p.step) - LETTERS.indexOf(r.step) + 7) % 7;
    let semis = ((PC[LETTERS.indexOf(p.step)] + p.alter) - (PC[LETTERS.indexOf(r.step)] + r.alter)) % 12; if (semis < 0) semis += 12;
    let diff = semis - PC[num]; if (diff > 6) diff -= 12; if (diff < -6) diff += 12;
    const acc = diff > 0 ? '♯'.repeat(diff) : '♭'.repeat(-diff);
    let n = num + 1; if (tension && (n === 2 || n === 4 || n === 6)) n += 7;
    return acc + n;
  }
  function keyRoot(key) { return parseRoot(key.replace(/m$/, '')); }

  // Build a fixture: parse notes, place chords, compute provisional analysis.
  function build(spec) {
    const { notes, barStarts, end } = parseBars(spec.bars, spec.meters, spec.pickup);
    const chords = spec.chords.map(([bar, beat, label, roman]) => {
      const [a, b] = spec.meters[bar].split('/').map(Number);
      return { at: barStarts[bar] + (beat - 1) * 3840 / b, label, roman };
    }).sort((x, y) => x.at - y.at);
    const analysisKeys = spec.analysisKeys || spec.keys;
    for (const n of notes) {
      if (n.pitch === 'R') continue;
      const p = parsePitch(n.pitch);
      const ch = [...chords].reverse().find(c => c.at <= n.at);
      const bar = barStarts.findLastIndex(s => s <= n.at);
      n.chordDeg = ch ? degree(p, parseRoot(ch.label), true) : '';
      n.keyDeg = degree(p, keyRoot(analysisKeys[bar]), false);
    }
    return { ...spec, notes, chords, barStarts, end };
  }

  root.PocMusic = { parsePitch, midi, keyMap, parseBars, degree, build, DUR, LETTERS };
})(typeof window !== 'undefined' ? window : globalThis);
