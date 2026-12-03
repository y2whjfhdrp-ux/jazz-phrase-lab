// POC-14 joint between the shared score (POC-04 form) and the POC-12 PDF layout (render.js, method B).
// POC-12 was built on its own phrase notation, so this adapter turns a score + POC-07 analysis into a POC-12
// fixture. Whatever the POC-12 layout cannot draw is listed (never dropped silently): the caller refuses the PDF
// and shows the list (spec §5.1 C10).
(function (root) {
  const E = root.PocEdit;
  const MAJOR = { '-7': 'Cb', '-6': 'Gb', '-5': 'Db', '-4': 'Ab', '-3': 'Eb', '-2': 'Bb', '-1': 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#' };
  const LENGTHS = new Set([3840, 2880, 1920, 1440, 960, 720, 480, 320, 240, 120]);   // POC-12 render.js DUR_OF
  const ACC = { '-2': '♭♭', '-1': '♭', 0: '', 1: '♯', 2: '♯♯' };
  const PACC = { '-2': 'bb', '-1': 'b', 0: '', 1: '#', 2: '##' };
  const KIND = { major: '', minor: 'm', augmented: '+', diminished: 'dim', dominant: '7', 'major-seventh': '△7', 'minor-seventh': 'm7',
    'diminished-seventh': 'dim7', 'augmented-seventh': '+7', 'half-diminished': 'ø7', 'major-minor': 'm△7', 'major-sixth': '6', 'minor-sixth': 'm6',
    'dominant-ninth': '9', 'major-ninth': '△9', 'minor-ninth': 'm9', 'dominant-11th': '11', 'dominant-13th': '13', 'suspended-fourth': 'sus4', 'suspended-second': 'sus2' };

  function chordLabel(c) {
    let s = c.root.step + ACC[c.root.alter || 0] + (KIND[c.kind] ?? (c.kindAttrs && c.kindAttrs.text) ?? '');
    if (c.degrees && c.degrees.length) s += '(' + c.degrees.map(d => ACC[d.alter || 0] + d.value).join(',') + ')';
    if (c.bass) s += '/' + c.bass.step + ACC[c.bass.alter || 0];
    return s;
  }
  const keyName = (fifths, minor) => {
    if (!minor) return MAJOR[fifths];
    const rel = { '-6': 'Ebm', '-5': 'Bbm', '-4': 'Fm', '-3': 'Cm', '-2': 'Gm', '-1': 'Dm', 0: 'Am', 1: 'Em', 2: 'Bm', 3: 'F#m', 4: 'C#m', 5: 'G#m' };
    return rel[fifths];
  };
  const tonicName = k => k.step + PACC[k.alter || 0] + (k.mode === 'minor' ? 'm' : '');

  function toFixture(score, analysis, opts = {}) {
    const mut = opts.mut || new Set();
    const unsupported = new Set();
    const bars = E.barsOf(score);
    let key = 0;
    const meters = [], keys = [], barStarts = [];
    score.measures.forEach((m, i) => {
      if (m.key) key = m.key.fifths;
      meters.push(`${bars[i].time.beats}/${bars[i].time.beatType}`); keys.push(MAJOR[key]); barStarts.push(m.at);
      if (m.clef && m.clef.sign !== 'G') unsupported.add('ヘ音記号（POC-12はト音記号だけ）');
    });
    const akeys = (score.analysisKeys || []).slice().sort((a, b) => a.at - b.at);
    const analysisKeys = bars.map(b => { let k = akeys[0]; for (const x of akeys) if (x.at <= b.at) k = x; return k ? tonicName(k) : keys[b.i]; });
    for (const k of analysisKeys) if (!(k in { ...Object.fromEntries(Object.values(MAJOR).map(x => [x, 1])), Am: 1, Em: 1, Bm: 1, 'F#m': 1, 'C#m': 1, 'G#m': 1, Dm: 1, Gm: 1, Cm: 1, Fm: 1, Bbm: 1, Ebm: 1 })) unsupported.add(`分析用調性 ${k}`);
    void keyName;
    // sounding notes, as POC-12 keeps them (one id across barlines)
    const { notes } = E.toSounding(score);
    const an = new Map(analysis.notes.map(n => [n.id, n]));
    const fxNotes = notes.map(n => {
      const out = { id: n.id, pitch: n.pitch === 'R' ? 'R' : n.pitch.replace(/(-?\d+)$/, '$1'), at: n.at, len: n.len };
      if (n.pitch !== 'R') {
        const a = an.get(n.id);
        out.chordDeg = a ? (a.chordTension || a.chordSimple || '') : '';
        out.keyDeg = a ? (a.keyDegree || '') : '';
        if (n.frags.length > 1) {
          // a tie inside one bar cannot be drawn by POC-12 (it splits only at barlines)
          const evs = n.frags.map(id => score.events.find(e => e.id === id));
          for (let k = 1; k < evs.length; k++) if (bars.findIndex(b => b.at <= evs[k].at && evs[k].at < b.end) === bars.findIndex(b => b.at <= evs[k - 1].at && evs[k - 1].at < b.end)) unsupported.add('小節の中のタイ');
        }
      }
      return out;
    });
    // lengths POC-12 can draw (per bar part)
    for (const b of bars) for (const n of fxNotes) {
      const s = Math.max(n.at, b.at), e = Math.min(n.at + n.len, b.end);
      if (e > s && !LENGTHS.has(e - s)) unsupported.add(`長さ${e - s} Tick（${b.i + 1}小節目）`);
    }
    for (const e of score.events) {
      if (e.graces && e.graces.length) unsupported.add('前打音');
      if (e.artic && e.artic.length) unsupported.add('奏法記号');
      if (e.tuplet && !(e.tuplet.actual === 3 && e.tuplet.normal === 2 && e.len === 320)) unsupported.add('8分の3連符以外の連符');
      if (e.pitch && Math.abs(e.pitch.alter) === 2) { /* POC-12 draws 𝄪/𝄫 as shapes: fine */ }
    }
    if ((score.slurs || []).length) unsupported.add('スラー');
    const firstTime = bars[0].time;
    const pickup = bars[0].len !== firstTime.beats * 3840 / firstTime.beatType ? bars[0].len : 0;
    let fxn = fxNotes;
    if (mut.has('pdfDropsTie')) fxn = fxNotes.flatMap(n => n.len > 960 && n.pitch !== 'R' ? [{ ...n, len: 960 }, { id: n.id + 'x', pitch: 'R', at: n.at + 960, len: n.len - 960 }] : [n]);
    const fx = {
      id: score.title || 'POC14', title: score.title || 'POC-14', tempo: '♩=120', meters, keys, analysisKeys, pickup,
      notes: fxn, chords: score.chords.map((c, i) => ({ at: c.at, label: chordLabel(c), roman: (analysis.chords[i] && analysis.chords[i].roman) || '' })).sort((a, b) => a.at - b.at),
      barStarts, end: bars.at(-1).end, memos: { whole: '', notes: [], ranges: [] },
    };
    return { fx, unsupported: [...unsupported] };
  }

  root.PocPdf = { toFixture, chordLabel };
})(window);
