// POC-06 minimal VexFlow 4.2.5 view of a POC-04 score, only for the playback-position highlight (spec §4).
// Returns a map: event id -> SVG group of that note.
(function (root) {
  const DUR = { whole: 'w', half: 'h', quarter: 'q', eighth: '8', '16th': '16', '32nd': '32' };
  const ACC = { sharp: '#', flat: 'b', natural: 'n', 'double-sharp': '##', 'flat-flat': 'bb' };
  const ALTER = { 1: '#', [-1]: 'b', 2: '##', [-2]: 'bb', 0: '' };
  const KEYS = { '-7': 'Cb', '-6': 'Gb', '-5': 'Db', '-4': 'Ab', '-3': 'Eb', '-2': 'Bb', '-1': 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#' };

  function render(score, el, { width = 900 } = {}) {
    const V = root.Vex.Flow;
    el.replaceChildren();
    const measures = [];
    let time = null, key = null, clef = 'treble';
    score.measures.forEach((m, i) => {
      time = m.time || time; key = m.key || key;
      if (m.clef) clef = m.clef.sign === 'F' ? 'bass' : 'treble';
      const evs = score.events.filter(e => e.at >= m.at && e.at < m.at + m.len);
      measures.push({ m, i, time, key, clef, evs, w: Math.max(160, 70 + evs.length * 30 + (i === 0 ? 70 : 0)) });
    });
    const rows = [[]]; let used = 0;
    for (const mm of measures) { if (used && used + mm.w > width - 10) { rows.push([]); used = 0; } rows.at(-1).push(mm); used += mm.w; }
    const rowH = 130;
    const renderer = new V.Renderer(el, V.Renderer.Backends.SVG);
    renderer.resize(width, rows.length * rowH + 20);
    const ctx = renderer.getContext();
    const byId = new Map(), notesOf = new Map(), rowOf = new Map();
    let prevTime = null, prevKey = null;
    rows.forEach((row, ri) => {
      const total = row.reduce((s, x) => s + x.w, 0);
      const scale = ri < rows.length - 1 ? (width - 10) / total : Math.min(1.4, (width - 10) / total);
      let x = 5;
      row.forEach((mm, j) => {
        const w = mm.w * scale;
        const st = new V.Stave(x, ri * rowH + 10, w);
        if (j === 0) st.addClef(mm.clef);
        const k = mm.key ? KEYS[mm.key.fifths] : 'C';
        if ((j === 0 || k !== prevKey) && k !== 'C') st.addKeySignature(k);
        const tkey = `${mm.time.beats}/${mm.time.beatType}`;
        if (tkey !== prevTime) st.addTimeSignature(tkey);
        prevTime = tkey; prevKey = k;
        if (mm.i === measures.length - 1) st.setEndBarType(V.Barline.type.END);
        st.setContext(ctx).draw();
        const notes = mm.evs.map(ev => {
          const d = (ev.measureRest ? 'w' : (DUR[ev.type] || 'q')) + (ev.rest ? 'r' : '');
          const keys = ev.rest ? [mm.clef === 'bass' ? 'd/3' : 'b/4'] : [`${ev.pitch.step.toLowerCase()}${ALTER[ev.pitch.alter] || ''}/${ev.pitch.octave}`];
          const n = new V.StaveNote({ clef: mm.clef, keys, duration: d, dots: ev.dots || 0, auto_stem: true });
          if (ev.dots) V.Dot.buildAndAttach([n], { all: true });
          if (!ev.rest && ev.acc && ACC[ev.acc.value]) n.addModifier(new V.Accidental(ACC[ev.acc.value]), 0);
          if (!ev.rest && !ev.acc && ev.pitch.alter && ev.__showAcc) n.addModifier(new V.Accidental(ALTER[ev.pitch.alter]), 0);
          for (const a of ev.artic || []) n.addModifier(new V.Articulation({ staccato: 'a.', accent: 'a>', tenuto: 'a-' }[a]).setPosition(V.Modifier.Position.ABOVE), 0);
          if (ev.graces?.length) {
            const gs = ev.graces.map(g => new V.GraceNote({ keys: [`${g.pitch.step.toLowerCase()}${ALTER[g.pitch.alter] || ''}/${g.pitch.octave}`], duration: '8', slash: !!g.slash }));
            const grp = new V.GraceNoteGroup(gs, true); if (gs.length > 1) grp.beamNotes();
            n.addModifier(grp, 0);
          }
          n.setAttribute('id', 'ev-' + ev.id);
          notesOf.set(ev.id, n); rowOf.set(ev.id, ri);
          return n;
        });
        const tuplets = [];
        const groups = new Map();
        mm.evs.forEach((ev, i) => { if (ev.tuplet) { if (!groups.has(ev.tuplet.group)) groups.set(ev.tuplet.group, []); groups.get(ev.tuplet.group).push(notes[i]); } });
        for (const [g, ns] of groups) { const ev = mm.evs.find(e => e.tuplet?.group === g); tuplets.push(new V.Tuplet(ns, { num_notes: ev.tuplet.actual, notes_occupied: ev.tuplet.normal })); }
        const voice = new V.Voice({ num_beats: mm.time.beats, beat_value: mm.time.beatType }).setMode(V.Voice.Mode.SOFT).addTickables(notes);
        const compound = mm.time.beatType === 8 && mm.time.beats % 3 === 0;
        const beams = V.Beam.generateBeams(notes.filter(n => !n.isRest()), { groups: [compound ? new V.Fraction(3, 8) : new V.Fraction(1, 4)] });
        new V.Formatter().joinVoices([voice]).format([voice], w - (j === 0 ? 90 : 30) - (st.getNoteStartX() - x));
        voice.draw(ctx, st);
        beams.forEach(b => b.setContext(ctx).draw());
        tuplets.forEach(t => t.setContext(ctx).draw());
        x += w;
      });
    });
    // ties (drawn after all notes, may cross rows: then drawn as two halves)
    const evs = score.events;
    for (let i = 0; i < evs.length - 1; i++) {
      if (!evs[i].tie?.start) continue;
      const a = notesOf.get(evs[i].id), b = notesOf.get(evs[i + 1].id);
      const ends = rowOf.get(evs[i].id) === rowOf.get(evs[i + 1].id) ? [[a, b]] : [[a, null], [null, b]];
      for (const [f, l] of ends) try { new V.StaveTie({ first_note: f, last_note: l, first_indices: [0], last_indices: [0] }).setContext(ctx).draw(); } catch { }
    }
    for (const [id, n] of notesOf) byId.set(id, n.getSVGElement() || el.querySelector('#vf-ev-' + id));
    return byId;
  }

  // highlight: color + thick frame (spec §4, not color only)
  function highlight(byId, ids, on) {
    for (const id of ids || []) {
      const g = byId.get(id); if (!g) continue;
      g.classList.toggle('playing', on);
      let fr = g.querySelector(':scope > rect.frame');
      if (on && !fr) {
        const bb = g.getBBox();
        fr = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        fr.setAttribute('class', 'frame');
        fr.setAttribute('x', bb.x - 4); fr.setAttribute('y', bb.y - 4); fr.setAttribute('width', bb.width + 8); fr.setAttribute('height', bb.height + 8); fr.setAttribute('rx', 4);
        g.prepend(fr);
      }
      if (fr) fr.style.display = on ? '' : 'none';
    }
  }

  root.PocRender = { render, highlight };
})(typeof self !== 'undefined' ? self : globalThis);
