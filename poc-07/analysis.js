// POC-07 degree and Roman-numeral analysis. Works in the browser (window.PocAnalysis, after poc-05/transpose.js)
// and in Node (require). No libraries. Degrees come from the letter distance plus the semitone count (spec §3.1),
// so enharmonic spellings stay apart (D♯ = ♯2, E♭ = ♭3). Nothing is stored: every call works from the score.
(function (root) {
  const T = (typeof module !== 'undefined' && module.exports) ? require('../poc-05/transpose.js') : root.PocTranspose;
  const LETTERS = 'CDEFGAB';
  const MAJOR = [0, 2, 4, 5, 7, 9, 11];
  const NAT_MINOR = [0, 2, 3, 5, 7, 8, 10]; // only used by the 'naturalMinor' mutation (sensitivity check)
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  const SEMI_LABEL = ['1', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7']; // 'semitoneOnly' mutation
  const SEMI_ROMAN = ['I', '♭II', 'II', '♭III', 'III', 'IV', '♭V', 'V', '♭VI', 'VI', '♭VII', 'VII'];

  const mod = (a, n) => ((a % n) + n) % n;
  function acc(alter) {
    if (alter === 0) return '';
    if (alter === 2) return '𝄪';
    if (alter === -2) return '𝄫';
    return (alter > 0 ? '♯' : '♭').repeat(Math.abs(alter));
  }

  // ---------- §3.1 degree of a note (pitch class) above a reference (pitch class) ----------
  // Returns {d (0..6), alter, label}. `scale` is the reference scale (major unless a mutation asks otherwise).
  function degree(ref, note, opts = {}) {
    const s = mod(T.pc(note) - T.pc(ref), 12);
    if (opts.mut === 'semitoneOnly') return { d: null, alter: null, label: SEMI_LABEL[s] };
    const d = mod(LETTERS.indexOf(note.step) - LETTERS.indexOf(ref.step), 7);
    const scale = opts.scale || MAJOR;
    let alter = s - scale[d];
    if (alter > 6) alter -= 12;
    if (alter < -6) alter += 12;
    return { d, alter, label: acc(alter) + (d + 1) };
  }

  // ---------- §3.2 chord tones and tension names ----------
  const BASE_TONES = {
    'major': ['1', '3', '5'], 'minor': ['1', '♭3', '5'], 'augmented': ['1', '3', '♯5'], 'diminished': ['1', '♭3', '♭5'],
    'dominant': ['1', '3', '5', '♭7'], 'major-seventh': ['1', '3', '5', '7'], 'minor-seventh': ['1', '♭3', '5', '♭7'],
    'diminished-seventh': ['1', '♭3', '♭5', '𝄫7'], 'augmented-seventh': ['1', '3', '♯5', '♭7'],
    'half-diminished': ['1', '♭3', '♭5', '♭7'], 'major-minor': ['1', '♭3', '5', '7'],
    'major-sixth': ['1', '3', '5', '6'], 'minor-sixth': ['1', '♭3', '5', '6'],
    'suspended-fourth': ['1', '4', '5'], 'suspended-second': ['1', '2', '5'], 'power': ['1', '5'],
    'augmented-major-seventh': ['1', '3', '♯5', '7']
  };
  for (const [ext, base] of [['dominant-ninth', 'dominant'], ['dominant-11th', 'dominant'], ['dominant-13th', 'dominant'],
    ['major-ninth', 'major-seventh'], ['major-11th', 'major-seventh'], ['major-13th', 'major-seventh'],
    ['minor-ninth', 'minor-seventh'], ['minor-11th', 'minor-seventh'], ['minor-13th', 'minor-seventh']]) BASE_TONES[ext] = BASE_TONES[base];
  const TENSION = { '♭2': '♭9', '2': '9', '♯2': '♯9', '4': '11', '♯4': '♯11', '♭6': '♭13', '6': '13' };
  const num = label => Number(label.replace(/[^0-9]/g, ''));

  // Set of simple-degree labels that belong to the chord, or null when the kind gives no basis (Neapolitan, other…)
  function chordTones(chord, opts = {}) {
    const base = BASE_TONES[chord.kind];
    if (!base) return null;
    let tones = [...base];
    for (const g of chord.degrees || []) {
      if (!(g.value >= 1 && g.value <= 7)) continue; // 9, 11, 13 are tensions, not chord tones
      const label = acc(g.alter || 0) + g.value;
      if (g.type === 'subtract') tones = tones.filter(t => num(t) !== g.value);
      else if (g.type === 'alter') { tones = tones.filter(t => num(t) !== g.value); tones.push(label); }
      else tones.push(label); // add
    }
    if (opts.mut === 'noChordToneException') tones = tones.filter(t => !TENSION[t]);
    return new Set(tones);
  }
  function chordDegree(chord, note, opts = {}) {
    const simple = degree(chord.root, note, opts).label;
    const tones = chordTones(chord, opts);
    const tension = (TENSION[simple] && tones && !tones.has(simple)) ? TENSION[simple] : simple;
    return { simple, tension };
  }

  // ---------- §3.3 Roman numerals ----------
  const SUFFIX = {
    'major': '', 'minor': 'm', 'augmented': '+', 'diminished': 'dim', 'dominant': '7', 'major-seventh': '△7',
    'minor-seventh': 'm7', 'diminished-seventh': 'dim7', 'augmented-seventh': '+7', 'half-diminished': 'ø7',
    'major-minor': 'm△7', 'major-sixth': '6', 'minor-sixth': 'm6', 'dominant-ninth': '9', 'major-ninth': '△9',
    'minor-ninth': 'm9', 'dominant-11th': '11', 'major-11th': '△11', 'minor-11th': 'm11', 'dominant-13th': '13',
    'major-13th': '△13', 'minor-13th': 'm13', 'suspended-second': 'sus2', 'suspended-fourth': 'sus4', 'power': '5',
    'augmented-major-seventh': '+△7'
  };
  function numeral(tonic, n, opts = {}) {
    if (opts.mut === 'romanBySemis') return SEMI_ROMAN[mod(T.pc(n) - T.pc(tonic), 12)];
    const g = degree(tonic, n, opts);
    return acc(g.alter) + ROMAN[g.d];
  }
  function roman(tonic, chord, opts = {}) {
    if (chord.kind === 'none') return null;
    let out = numeral(tonic, chord.root, opts);
    out += chord.kind in SUFFIX ? SUFFIX[chord.kind] : (chord.kindAttrs?.text ?? '');
    const ds = (chord.degrees || []).map(g => g.type === 'subtract' ? 'omit' + g.value : acc(g.alter || 0) + g.value);
    if (ds.length) out += '(' + ds.join(',') + ')';
    if (chord.bass) out += '/' + numeral(tonic, chord.bass, opts);
    return out;
  }

  // ---------- §3.5 key names ----------
  function keyLabel(k) {
    const nm = n => n.step + acc(n.alter);
    let s = nm(k) + (k.mode === 'minor' ? 'm' : '');
    const f = T.keyFifths(k);
    if (Math.abs(f) > 7) {
      const e = T.addTo({ step: k.step, alter: k.alter }, { steps: f > 0 ? 1 : -1, semis: 0 });
      s += `（＝${nm(e)}${k.mode === 'minor' ? 'm' : ''}）`;
    }
    return s;
  }

  // ---------- §3.4 which chord / key applies, and the whole score ----------
  function lastAt(list, at) { let cur = null; for (const x of list) { if (x.at <= at) cur = x; else break; } return cur; }
  function analyze(score, opts = {}) {
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    const chords = score.chords.map((c, index) => ({ ...c, index })).sort((a, b) => a.at - b.at || a.index - b.index);
    const keys = (score.analysisKeys || []).slice().sort((a, b) => a.at - b.at);
    const keyAt = at => lastAt(keys, at);
    const chordAt = at => { const c = lastAt(chords, at); return c && c.kind !== 'none' ? c : null; };
    const keyScale = k => (opts.mut === 'naturalMinor' && k.mode === 'minor') ? NAT_MINOR : MAJOR;

    const one = (id, pitch, at, grace, tiedFrom) => {
      const c = chordAt(at), k = keyAt(at);
      const cd = c ? chordDegree(c, pitch, opts) : null;
      return {
        id, grace: !!grace, tiedFrom: tiedFrom || null, at, pitch,
        chordRef: c ? c.index : null, keyRef: k ? keys.indexOf(k) : null,
        chordSimple: cd ? cd.simple : null, chordTension: cd ? cd.tension : null,
        keyDegree: k ? degree(k, pitch, { ...opts, scale: keyScale(k) }).label : null
      };
    };
    const notes = [];
    let prev = null, head = null; // previous pitched main note; start of its tie chain
    for (const e of score.events) {
      for (const g of e.graces || []) if (g.pitch) notes.push(one(g.id, g.pitch, e.at, true));
      if (!e.pitch) continue;
      const tied = e.tie?.stop && prev && prev.tie?.start && T.midi(prev.pitch) === T.midi(e.pitch);
      if (tied && opts.mut !== 'tieOwnPosition') {
        // spec §3.4 / Q8: the values of the first sounding note carry over the whole tie chain
        notes.push({ ...one(e.id, e.pitch, head.at, false, head.id), at: e.at });
      } else {
        if (!tied) head = e;
        notes.push(one(e.id, e.pitch, e.at, false, tied ? head.id : null));
      }
      prev = e;
    }
    const chordOut = score.chords.map((c, index) => {
      const k = keyAt(c.at);
      return { index, at: c.at, roman: k ? roman(k, c, opts) : null, keyRef: k ? keys.indexOf(k) : null };
    });
    const ms = (typeof performance !== 'undefined' ? performance : Date).now() - t0;
    return { notes, chords: chordOut, keys: keys.map(k => ({ at: k.at, label: keyLabel(k) })), ms };
  }

  // Spec §3.6 (decided 2026-12-03): a temporarily transposed view shows the degrees of the original.
  // POC-05 may respell a note or chord root of the view (new double sharps/flats), which would change its degree
  // (e.g. G♭ = ♭5 becoming C = ♯4); transposition never changes the musical relation, so the original's values are
  // shown with the view's pitches. Notes and chords are matched by id / index (transposition keeps both).
  function analyzeView(original, shown, opts = {}) {
    const a = analyze(original, opts);
    const pitch = new Map();
    for (const e of shown.events) { if (e.pitch) pitch.set(e.id, e.pitch); for (const g of e.graces || []) if (g.pitch) pitch.set(g.id, g.pitch); }
    const keys = (shown.analysisKeys || []).slice().sort((x, y) => x.at - y.at);
    return { ...a, notes: a.notes.map(n => ({ ...n, pitch: pitch.get(n.id) })), keys: keys.map(k => ({ at: k.at, label: keyLabel(k) })), fromOriginal: true };
  }

  const api = { analyzeView, acc, degree, chordTones, chordDegree, roman, numeral, keyLabel, analyze, BASE_TONES, SUFFIX, TENSION };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PocAnalysis = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
