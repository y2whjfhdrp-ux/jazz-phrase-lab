// POC-06 test phrases Q01–Q10 (spec §5.1), written directly as POC-04 internal data (quarter = 960 ticks).
(function (root) {
  const TYPE = { 3840: ['whole', 0], 2880: ['half', 1], 1920: ['half', 0], 1440: ['quarter', 1], 960: ['quarter', 0],
    720: ['eighth', 1], 480: ['eighth', 0], 240: ['16th', 0], 120: ['32nd', 0] };

  function pitch(s) {
    const m = /^([A-G])(#{1,2}|b{1,2})?(-?\d)$/.exec(s);
    if (!m) throw new Error('bad pitch ' + s);
    const alter = !m[2] ? 0 : m[2][0] === '#' ? m[2].length : -m[2].length;
    return { step: m[1], alter, octave: Number(m[3]) };
  }

  // token: 'C4 480', 'r 960', options after the length: '~' tie to next, '.' staccato, '>' accent, '-' tenuto,
  // 'g:D4,E4' grace notes, 't:3/2:eighth' tuplet member (group continues while consecutive tokens carry t:)
  function phrase(title, meters, bars, opts = {}) {
    let at = 0, nid = 0, tup = 0, prevTie = false, inTup = null;
    const measures = [], events = [];
    bars.forEach((bar, i) => {
      const meter = meters[Math.min(i, meters.length - 1)];
      const [beats, beatType] = meter.split('/').map(Number);
      const m = { number: String(i + (opts.pickup ? 0 : 1)), at, len: 0, time: null };
      if (i === 0 || meter !== meters[Math.min(i - 1, meters.length - 1)]) m.time = { beats, beatType };
      if (i === 0 && opts.pickup) { m.pickup = true; m.implicit = true; }
      let pos = 0;
      for (const tok of bar) {
        const [p, lenS, ...flags] = tok.split(/\s+/);
        const len = Number(lenS);
        const ev = { id: 'n' + (++nid), at: at + pos, len };
        if (p === 'r') ev.rest = true; else ev.pitch = pitch(p);
        const tf = flags.find(f => f.startsWith('t:'));
        if (tf) {
          const [, ratio, normalType] = tf.split(':');
          const [actual, normal] = ratio.split('/').map(Number);
          if (!inTup) inTup = 't' + (++tup);
          ev.tuplet = { actual, normal, group: inTup, normalType };
          ev.type = normalType;
        } else {
          inTup = null;
          const t = TYPE[len]; if (t) { ev.type = t[0]; if (t[1]) ev.dots = t[1]; }
        }
        if (flags.includes('|')) inTup = null; // explicit end of a tuplet group
        const tieStart = flags.includes('~');
        if (prevTie || tieStart) ev.tie = { start: tieStart, stop: prevTie };
        prevTie = tieStart;
        const artic = [];
        if (flags.includes('.')) artic.push('staccato');
        if (flags.includes('>')) artic.push('accent');
        if (flags.includes('-')) artic.push('tenuto');
        if (artic.length) ev.artic = artic;
        const gf = flags.find(f => f.startsWith('g:'));
        if (gf) ev.graces = gf.slice(2).split(',').map((s, k) => ({ id: ev.id + 'g' + k, pitch: pitch(s), slash: k === 0, type: 'eighth' }));
        events.push(ev);
        pos += len;
      }
      m.len = pos;
      const full = beats * 3840 / beatType;
      if (!(i === 0 && opts.pickup) && pos !== full) throw new Error(`${title} bar ${i + 1}: ${pos} != ${full}`);
      measures.push(m);
      at += pos;
    });
    return { title, partName: 'Melody', measures, events, chords: opts.chords || [], slurs: [] };
  }

  const E = (ps, len = 480) => ps.split(' ').map(p => `${p} ${len}`);
  const Q = {};
  Q.Q01 = phrase('Q01 II-V-I eighths', ['4/4'], [
    E('D4 F4 A4 C5 B4 G4 F4 D4'), E('G3 B3 D4 F4 E4 C4 D4 B3'), ['C4 3840']]);
  Q.Q02 = phrase('Q02 16ths dotted syncopation', ['4/4'], [
    ['C4 240', 'D4 240', 'E4 240', 'F4 240', 'G4 720', 'A4 240', 'r 480', 'B4 960', 'C5 480'], ['A4 3840']]);
  Q.Q03 = phrase('Q03 triplets', ['4/4'], [
    ['E4 640 t:3/2:quarter', 'F4 640 t:3/2:quarter', 'G4 640 t:3/2:quarter |', 'A4 320 t:3/2:eighth', 'G4 320 t:3/2:eighth', 'F4 320 t:3/2:eighth |', 'E4 480', 'D4 480'],
    ['C4 3840']]);
  Q.Q04 = phrase('Q04 ties', ['4/4'], [
    ['C4 960', 'E4 960', 'G4 1920 ~'], ['G4 960 ~', 'G4 480', 'G4 480', 'A4 480 ~', 'A4 480', 'B4 960'], ['C5 3840']]);
  Q.Q05 = phrase('Q05 grace notes', ['4/4'], [
    ['C4 960 g:D4', 'E4 960 g:F4,G4,A4', 'B4 240 g:C5', 'A4 240', 'G4 480', 'F4 960'], ['E4 3840']]);
  const METERS = ['2/2', '2/4', '3/4', '4/4', '5/4', '7/4', '6/8', '7/8', '9/8', '12/8'];
  const SCALE = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'];
  const eighthsBar = m => { const [a, b] = m.split('/').map(Number); const n = a * 8 / b; return Array.from({ length: n }, (_, k) => `${SCALE[k % 8]} 480`); };
  Q.Q06 = phrase('Q06 ten meters', METERS, METERS.map(eighthsBar));
  Q.Q06single = Object.fromEntries(METERS.map(m => [m, phrase('Q06 ' + m, [m], [eighthsBar(m)])]));
  Q.Q07 = phrase('Q07 pickup', ['4/4'], [['G4 480'], E('C5 B4 A4 G4').concat(['F4 960', 'E4 960']), ['C4 3840']], { pickup: true });
  Q.Q08 = phrase('Q08 loop across ties', ['4/4'], [
    ['C4 960', 'D4 960', 'E4 960', 'F4 960'], ['A4 960', 'G4 2880 ~'], ['G4 1920', 'F4 960', 'E4 960'], ['D4 1920', 'C4 1920']]);
  Q.Q08loops = { L1: { from: 7680, to: 15360 }, L2: { from: 6240, to: 11040 }, L3: { from: 3840, to: 11520 } };
  Q.Q09 = phrase('Q09 articulations', ['4/4'], [['C4 960 .', 'D4 960 >', 'E4 960 -', 'F4 960'], ['G4 3840']]);
  const lines = ['C4 D4 E4 F4 G4 A4 B4 C5', 'D5 C5 B4 A4 G4 F4 E4 D4', 'E4 G4 B4 D5 C5 A4 F4 D4', 'C4 E4 G4 B4 A4 F4 D4 B3'];
  Q.Q10 = phrase('Q10 long run', ['4/4'], Array.from({ length: 16 }, (_, i) => E(lines[i % 4])));
  Q.METERS = METERS;
  Q.phrase = phrase;

  if (typeof module !== 'undefined' && module.exports) module.exports = Q; else root.PocPhrases = Q;
})(typeof self !== 'undefined' ? self : globalThis);
