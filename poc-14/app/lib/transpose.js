// POC-05 transposition and enharmonic spelling. Works in the browser (window.PocTranspose) and in Node (require).
// No libraries: an interval is {steps, semis} (letter steps and semitones), so spelling follows from the interval
// (spec §3.1). The original score is never modified: every function returns new objects (spec §3.5).
(function (root) {
  const LETTERS = 'CDEFGAB';
  const NAT = [0, 2, 4, 5, 7, 9, 11];
  const LINE = 'FCGDAEB'; // line of fifths, F = -1
  const D2 = { steps: 1, semis: 0 }; // diminished second: same pitch, next letter (fifths -12)
  const ACC_NAME = { '-2': 'flat-flat', '-1': 'flat', '0': 'natural', '1': 'sharp', '2': 'double-sharp' };
  // Spec §2 ①: default spelling of the 12 keys, indexed by pitch class.
  const DEFAULT_KEYS = {
    major: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'],
    minor: ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B']
  };

  class TransposeError extends Error { constructor(code, message) { super(message); this.code = code; } }

  const mod = (a, n) => ((a % n) + n) % n;
  const li = step => { const i = LETTERS.indexOf(step); if (i < 0) throw new TransposeError('T01', `音名が読めません（${step}）`); return i; };
  const midi = p => 12 * (p.octave + 1) + NAT[li(p.step)] + p.alter;
  const pc = n => mod(NAT[li(n.step)] + n.alter, 12);
  const add = (a, b) => ({ steps: a.steps + b.steps, semis: a.semis + b.semis });
  const neg = a => ({ steps: -a.steps, semis: -a.semis });

  // name parsing for convenience: "Bb", "F#", "Cbb", "B4" (octave optional)
  function parse(name) {
    const m = /^([A-G])(#{1,2}|b{1,2}|♯|♭|𝄪|𝄫)?(-?\d+)?$/.exec(name);
    if (!m) throw new TransposeError('T01', `音名が読めません（${name}）`);
    const a = m[2] || '';
    const alter = { '': 0, '#': 1, '##': 2, 'b': -1, 'bb': -2, '♯': 1, '♭': -1, '𝄪': 2, '𝄫': -2 }[a];
    const out = { step: m[1], alter };
    if (m[3] !== undefined) out.octave = Number(m[3]);
    return out;
  }
  function name(n, withOctave = true) {
    const a = n.alter > 0 ? '#'.repeat(n.alter) : 'b'.repeat(-n.alter);
    return n.step + a + (withOctave && n.octave !== undefined ? n.octave : '');
  }

  // ---------- intervals ----------
  // Add an interval to a spelled pitch (with octave) or pitch class (without).
  function addTo(n, iv) {
    const hasOct = n.octave !== undefined;
    const oct = hasOct ? n.octave : 4;
    const abs = li(n.step) + 7 * oct + iv.steps;
    const nl = mod(abs, 7), no = Math.floor(abs / 7);
    const target = 12 * (oct + 1) + NAT[li(n.step)] + n.alter + iv.semis;
    const out = { step: LETTERS[nl], alter: target - (12 * (no + 1) + NAT[nl]) };
    if (hasOct) out.octave = no;
    return out;
  }
  // Interval from pitch class a to pitch class b whose semitones fall in [lo, hi] (a 12-wide window).
  function between(a, b, lo, hi) {
    const d = mod(li(b.step) - li(a.step), 7);
    for (let k = -3; k <= 3; k++) {
      const steps = d + 7 * k;
      const r = addTo({ ...a, octave: 4 }, { steps, semis: 0 }); // natural landing letter
      const semis = (midi({ step: b.step, alter: b.alter, octave: r.octave }) - midi({ ...a, octave: 4 }));
      if (semis >= lo && semis <= hi) return { steps, semis };
    }
    throw new TransposeError('T02', `${name(a)}から${name(b)}への音程を決められません`);
  }
  // Fifths position of the interval (C + iv on the line of fifths)
  const ivFifths = iv => fifthsOf(addTo({ step: 'C', alter: 0 }, iv));

  // ---------- keys ----------
  const fifthsOf = n => LINE.indexOf(n.step) - 1 + 7 * n.alter;
  const isMinor = mode => mode === 'minor';
  function keyFifths(k) { return fifthsOf(k) - (isMinor(k.mode) ? 3 : 0); }
  function tonicOf(fifths, mode) {
    const i = fifths + (isMinor(mode) ? 3 : 0) + 1;
    return { step: LINE[mod(i, 7)], alter: Math.floor(i / 7) };
  }
  function keyAlters(fifths) {
    const alt = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
    for (let i = 0; i < Math.abs(fifths); i++) {
      if (fifths > 0) alt['FCGDAEB'[i % 7]] += 1; else alt['BEADGCF'[i % 7]] -= 1;
    }
    return alt;
  }
  function defaultKey(pitchClass, mode) {
    return { ...parse(DEFAULT_KEYS[isMinor(mode) ? 'minor' : 'major'][mod(pitchClass, 12)]), mode: mode || 'major' };
  }
  // Add an interval to a key and bring it back to at most 7 accidentals. Returns {key, fix} where fix is the
  // extra interval applied (zero, +d2 or -d2) so that the notes of the section can follow it.
  function moveKey(k, iv) {
    let fix = { steps: 0, semis: 0 };
    let t = addTo({ step: k.step, alter: k.alter }, iv);
    let f = keyFifths({ ...t, mode: k.mode });
    if (f > 7) { fix = D2; t = addTo(t, D2); f -= 12; }
    else if (f < -7) { fix = neg(D2); t = addTo(t, neg(D2)); f += 12; }
    return { key: { step: t.step, alter: t.alter, mode: k.mode }, fix, fifths: f };
  }

  // ---------- spelling ----------
  function enharmonics(n) {
    const out = [];
    for (let d = -2; d <= 2; d++) {
      const r = addTo(n, { steps: d, semis: 0 });
      if (Math.abs(r.alter) <= 2) out.push(r);
    }
    return out;
  }
  // Spec §2 ②: an accidental count that grew to 2 or more is rewritten to the plainest spelling,
  // keeping the direction of the accidental (sharp stays sharp-side) on ties.
  function simplifyIfNew(src, res, stats) {
    if (Math.abs(res.alter) < 2 || Math.abs(res.alter) <= Math.abs(src.alter)) return res;
    const cand = enharmonics(res).sort((a, b) => Math.abs(a.alter) - Math.abs(b.alter) || (Math.sign(b.alter) === Math.sign(res.alter)) - (Math.sign(a.alter) === Math.sign(res.alter)));
    if (stats) stats.simplified.push({ from: name(res), to: name(cand[0]) });
    return cand[0];
  }

  // ---------- default keys for a score coming from MusicXML (spec §4) ----------
  function sectionsOf(score) {
    const out = [];
    for (const m of score.measures) if (m.key) out.push({ at: m.at, fifths: m.key.fifths, mode: m.key.mode });
    if (!out.length || out[0].at > (score.measures[0]?.at ?? 0)) out.unshift({ at: score.measures[0]?.at ?? 0, fifths: 0, mode: null });
    return out;
  }
  function withKeys(score) {
    const s = structuredClone(score);
    const secs = sectionsOf(s);
    if (!s.baseKey) { const t = tonicOf(secs[0].fifths, secs[0].mode); s.baseKey = { ...t, mode: isMinor(secs[0].mode) ? 'minor' : 'major' }; }
    if (!s.analysisKeys) s.analysisKeys = secs.map(x => ({ at: x.at, ...tonicOf(x.fifths, x.mode), mode: isMinor(x.mode) ? 'minor' : 'major' }));
    return s;
  }

  // ---------- planning ----------
  // target: {key: {step, alter}} | {key: 'Eb'} | {semis: n}; octave: integer | {auto: {low, high}} (midi numbers)
  function plan(score, opts) {
    const base = score.baseKey;
    if (!base) throw new TransposeError('T03', '基準キーがありません');
    let iv, target;
    if (opts.key !== undefined) {
      const k = typeof opts.key === 'string' ? parse(opts.key) : opts.key;
      iv = between(base, k, -6, 5);
      target = { step: k.step, alter: k.alter, mode: base.mode };
    } else if (opts.semis !== undefined) {
      const n = opts.semis;
      // a whole number of octaves keeps the base key's own spelling (e.g. C♯ stays C♯)
      target = mod(n, 12) === 0 ? { step: base.step, alter: base.alter, mode: base.mode } : defaultKey(pc(base) + n, base.mode);
      const lo = 12 * Math.floor(n / 12);
      iv = between(base, target, lo, lo + 11);
    } else throw new TransposeError('T03', '移調先がありません');
    if (Math.abs(keyFifths(target)) > 7) throw new TransposeError('T04', `${name(target)}${isMinor(target.mode) ? 'マイナー' : 'メジャー'}は調号が8個以上になります`);
    let octave = 0;
    if (typeof opts.octave === 'number') octave = opts.octave;
    else if (opts.octave && opts.octave.auto) octave = autoOctave(score, iv, opts.octave.auto);
    return { interval: add(iv, { steps: 7 * octave, semis: 12 * octave }), keyInterval: iv, octave, target };
  }
  function pitchesOf(score) {
    const out = [];
    for (const e of score.events) { for (const g of e.graces || []) if (g.pitch) out.push(g.pitch); if (e.pitch) out.push(e.pitch); }
    return out;
  }
  // Spec §3.2: the octave shift (-2..2) that puts most notes in range; ties -> nearer 0, then centred.
  function autoOctave(score, iv, range) {
    const ms = pitchesOf(score).map(p => midi(p) + iv.semis);
    if (!ms.length) return 0;
    const centre = (range.low + range.high) / 2;
    let best = null;
    for (let k = -2; k <= 2; k++) {
      const s = ms.map(m => m + 12 * k);
      const inRange = s.filter(m => m >= range.low && m <= range.high).length;
      const off = Math.abs((Math.min(...s) + Math.max(...s)) / 2 - centre);
      const cand = { k, inRange, off };
      if (!best || inRange > best.inRange || (inRange === best.inRange && (Math.abs(k) < Math.abs(best.k) || (Math.abs(k) === Math.abs(best.k) && off < best.off)))) best = cand;
    }
    return best.k;
  }

  // ---------- transposition ----------
  // Returns {score, report}. `interval` is applied as given (used directly for transposing-instrument parts).
  function applyInterval(score, interval, opts = {}) {
    const s = structuredClone(score);
    const stats = { simplified: [], sections: [], analysisOver: [] };
    const secs = sectionsOf(score).map(x => {
      const k = { ...tonicOf(x.fifths, x.mode), mode: x.mode };
      const r = opts.noSectionFix ? { key: { ...addTo(k, interval), mode: x.mode }, fix: { steps: 0, semis: 0 } } : moveKey(k, interval);
      const fifths = keyFifths(r.key);
      if (r.fix.steps) stats.sections.push({ at: x.at, from: name(k), raw: name(addTo(k, interval)), to: name(r.key) });
      return { at: x.at, iv: add(interval, r.fix), fifths, mode: x.mode };
    });
    const ivAt = at => { let cur = secs[0]; for (const x of secs) if (x.at <= at) cur = x; return cur.iv; };
    // measures: key signatures
    for (const m of s.measures) if (m.key) { const x = secs.find(q => q.at === m.at); m.key = { ...m.key, fifths: x.fifths }; }
    // notes
    let prev = null; // previous pitched main note (source, result)
    const one = (src, iv) => opts.noSimplify ? addTo(src, iv) : simplifyIfNew(src, addTo(src, iv), stats);
    s.events.forEach((e, i) => {
      const se = score.events[i];
      if (e.graces) e.graces.forEach((g, j) => { if (g.pitch) g.pitch = one(se.graces[j].pitch, ivAt(e.at)); });
      if (!e.pitch) return;
      const tiedFromPrev = e.tie?.stop && prev && prev.src.tie?.start && midi(prev.src.pitch) === midi(se.pitch);
      if (tiedFromPrev && !opts.noTieFollow) e.pitch = { ...prev.res.pitch };
      else e.pitch = one(se.pitch, ivAt(e.at));
      prev = { src: se, res: e };
    });
    // chords
    s.chords.forEach((c, i) => {
      const sc = score.chords[i];
      c.root = strip(one(sc.root, ivAt(c.at)));
      if (c.bass) c.bass = { ...c.bass, ...strip(one({ step: sc.bass.step, alter: sc.bass.alter }, ivAt(c.at))) };
    });
    // analysis keys (spec §3.3, v0.2): the interval of their section, so that degrees against the notes and chords
    // stay right. One that still ends beyond 7 accidentals (e.g. F♭) is kept and reported, not respelled alone.
    if (s.analysisKeys) s.analysisKeys = score.analysisKeys.map(a => {
      const t = addTo({ step: a.step, alter: a.alter }, ivAt(a.at));
      const f = keyFifths({ ...t, mode: a.mode });
      if (Math.abs(f) > 7) stats.analysisOver.push({ at: a.at, key: name(t) + (isMinor(a.mode) ? 'm' : '') });
      return { ...a, step: t.step, alter: t.alter };
    });
    if (!opts.keepAccidentals) respellAccidentals(s, score);
    return { score: s, report: stats };
  }
  const strip = n => ({ step: n.step, alter: n.alter });

  function transpose(score, opts) {
    const p = plan(score, opts);
    const { score: s, report } = applyInterval(score, p.interval, opts);
    s.baseKey = { ...p.target };
    s.transposedFrom = { id: score.id ?? null, interval: p.interval, octave: p.octave, target: name(p.target) + (isMinor(p.target.mode) ? 'm' : ''), respell: [] };
    return { score: s, report: { ...report, interval: p.interval, octave: p.octave, target: p.target } };
  }

  // ---------- displayed accidentals (spec §3.3 last row) ----------
  // Recompute from the key signature and the state inside each measure (same octave only; a note tied over the
  // barline shows none but sets the state). Courtesy marks of the source note are carried over with the new value.
  function respellAccidentals(s, src) {
    const srcAcc = new Map();
    if (src) for (const e of src.events) { srcAcc.set(e.id, e.acc); for (const g of e.graces || []) srcAcc.set(g.id, g.acc); }
    let fifths = 0, ei = 0, prevMain = null;
    for (const m of s.measures) {
      if (m.key) fifths = m.key.fifths;
      const keyAlt = keyAlters(fifths);
      const state = new Map();
      const end = m.at + m.len;
      while (ei < s.events.length && s.events[ei].at < end) {
        const e = s.events[ei++];
        for (const g of e.graces || []) if (g.pitch) setAcc(g, false);
        if (e.pitch) {
          const overBar = e.tie?.stop && prevMain && prevMain.tie?.start && prevMain.at < m.at && midi(prevMain.pitch) === midi(e.pitch);
          setAcc(e, overBar);
          prevMain = e;
        } else if (e.rest) { if (e.acc) delete e.acc; }
      }
      function setAcc(n, overBar) {
        const k = n.pitch.step + n.pitch.octave;
        const carried = state.has(k) ? state.get(k) : keyAlt[n.pitch.step];
        const old = srcAcc.has(n.id) ? srcAcc.get(n.id) : n.acc;
        const courtesy = old && (old.parentheses || old.bracket || old.cautionary || old.editorial);
        delete n.acc;
        // a note tied over the barline shows no accidental, but its pitch counts for the rest of the measure
        if (overBar) { if (n.pitch.alter !== carried) state.set(k, n.pitch.alter); return; }
        if (n.pitch.alter !== carried) { n.acc = { value: ACC_NAME[n.pitch.alter] }; state.set(k, n.pitch.alter); }
        else if (courtesy) n.acc = { value: ACC_NAME[n.pitch.alter] };
        if (n.acc && courtesy) for (const f of ['parentheses', 'bracket', 'cautionary', 'editorial']) if (old[f]) n.acc[f] = true;
      }
    }
    return s;
  }

  // ---------- manual respelling (spec §3.4) ----------
  // target: {kind:'note', id} | {kind:'chord', index, part:'root'|'bass'}; spelling: {step, alter}
  function respell(score, target, spelling) {
    const s = structuredClone(score);
    let obj, key;
    if (target.kind === 'note') {
      for (const e of s.events) { if (e.id === target.id) obj = e; for (const g of e.graces || []) if (g.id === target.id) obj = g; }
      if (!obj || !obj.pitch) throw new TransposeError('T05', '音符が見つかりません');
      key = 'pitch';
    } else {
      obj = s.chords[target.index];
      if (!obj || !obj[target.part]) throw new TransposeError('T05', 'コードが見つかりません');
      key = target.part;
    }
    const cur = obj[key];
    const cand = enharmonics(key === 'pitch' ? cur : { step: cur.step, alter: cur.alter, octave: 4 })
      .find(c => c.step === spelling.step && c.alter === spelling.alter);
    if (!cand) throw new TransposeError('T06', `${name(spelling)}は同じ音高の綴りではありません`);
    obj[key] = key === 'pitch' ? cand : { ...cur, step: cand.step, alter: cand.alter };
    if (key === 'pitch') respellAccidentals(s, score);
    if (s.transposedFrom) s.transposedFrom.respell.push({ target, from: name(cur, false), to: name(spelling) });
    return s;
  }

  // ---------- phrase store: temporary transposition, overwrite, save as (spec §3.5) ----------
  function createStore() { return { phrases: new Map(), seq: 0 }; }
  function addPhrase(store, score, mastery) {
    const id = 'ph' + (++store.seq);
    store.phrases.set(id, { id, score: { ...structuredClone(score), id }, mastery: structuredClone(mastery ?? { level: 0, history: [] }) });
    return id;
  }
  // A view never touches the store. Respelling applies to the view only.
  function openTransposed(store, id, opts) {
    const ph = store.phrases.get(id);
    return { phraseId: id, opts, ...transpose(ph.score, opts) };
  }
  function respellInView(view, target, spelling) { return { ...view, score: respell(view.score, target, spelling) }; }
  function commit(store, view, how) {
    const ph = store.phrases.get(view.phraseId);
    if (how.mode === 'overwrite') {
      const score = structuredClone(view.score); score.id = ph.id; delete score.transposedFrom;
      store.phrases.set(ph.id, { ...ph, score });
      return ph.id;
    }
    if (how.mode === 'saveAs') {
      if (how.mastery !== 'keep' && how.mastery !== 'reset') throw new TransposeError('T07', '習熟度を引き継ぐか初期化するかを選んでください');
      const score = structuredClone(view.score); delete score.transposedFrom;
      if (how.title) score.title = how.title;
      return addPhrase(store, score, how.mastery === 'keep' ? ph.mastery : { level: 0, history: [] });
    }
    throw new TransposeError('T07', '保存の方法が不明です');
  }

  // ---------- transposing-instrument parts (spec §3.6) ----------
  function instrumentInterval(t) {
    const oc = t.octaveChange || 0;
    const iv = { steps: t.diatonic + 7 * oc, semis: t.chromatic + 12 * oc };
    const r = addTo({ step: 'C', alter: 0 }, { steps: t.diatonic, semis: t.chromatic });
    if (Math.abs(r.alter) > 1) throw new TransposeError('J07', `移調楽器の指定（diatonic ${t.diatonic}、chromatic ${t.chromatic}）が音程として成り立ちません`);
    return iv;
  }
  // Written C sounds as this note: "B♭管", "E♭管", "F管"
  function instrumentLabel(t) { const r = addTo({ step: 'C', alter: 0 }, { steps: t.diatonic, semis: t.chromatic }); return name(r).replace('b', '♭').replace('#', '♯') + '管'; }
  const IV_NAMES = { '0,0': '同度', '1,2': '長2度', '1,1': '短2度', '2,4': '長3度', '2,3': '短3度', '3,5': '完全4度', '4,7': '完全5度', '5,9': '長6度', '5,8': '短6度', '6,11': '長7度', '6,10': '短7度', '7,12': '1オクターブ', '8,14': '長9度', '12,21': '長13度' };
  function intervalLabel(iv) { const k = `${Math.abs(iv.steps)},${Math.abs(iv.semis)}`; return (IV_NAMES[k] || `${Math.abs(iv.steps) + 1}度`) + (iv.semis < 0 ? '下' : iv.semis > 0 ? '上' : ''); }
  function toConcert(score, t) {
    const iv = instrumentInterval(t);
    const { score: s, report } = applyInterval(score, iv);
    delete s.baseKey; delete s.analysisKeys;
    const out = withKeys(s);
    return { score: out, report, message: `${instrumentLabel(t)}のパートを実音（コンサートピッチ）に変換しました（${intervalLabel(iv)}）` };
  }

  const api = {
    LETTERS, DEFAULT_KEYS, ACC_NAME, TransposeError, parse, name, midi, pc, addTo, between, ivFifths, fifthsOf, keyFifths, tonicOf,
    keyAlters, defaultKey, moveKey, enharmonics, simplifyIfNew, withKeys, plan, autoOctave, applyInterval, transpose,
    respellAccidentals, respell, createStore, addPhrase, openTransposed, respellInView, commit, instrumentInterval,
    instrumentLabel, intervalLabel, toConcert
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PocTranspose = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
