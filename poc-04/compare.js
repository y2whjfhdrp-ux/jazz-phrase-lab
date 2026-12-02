// POC-04 semantic comparison. Written separately from musicxml.js on purpose: it reads the
// MusicXML DOM directly into a flat list of facts, so a bug in the converter is not hidden by
// the same bug here (spec §1). Lengths are normalised to 960 ticks per quarter.
(function (root) {
  const TPQ = 960;
  const KEEP_ARTIC = ['accent', 'staccato', 'tenuto'];

  // Returns { facts: [{key, value}], unsupported: [{element, bar}] }
  function extract(xmlText) {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const part = doc.querySelector('score-partwise > part');
    const facts = [];
    const unsupported = [];
    const F = (key, value) => facts.push({ key, value });
    const title = doc.querySelector('work > work-title')?.textContent.trim() ?? doc.querySelector('movement-title')?.textContent.trim() ?? '';
    F('title', title);
    let divisions = 0;
    const slurOpen = {}; const noteRef = [];
    let bar = 0;
    for (const m of el(part).filter(x => x.nodeName === 'measure')) {
      bar++;
      const B = `M${bar}`;
      F(`${B}.implicit`, m.getAttribute('implicit') === 'yes');
      let pos = 0, idx = 0, g = 0;
      for (const c of el(m)) {
        const n = c.nodeName;
        if (n === 'attributes') {
          for (const a of el(c)) {
            if (a.nodeName === 'divisions') divisions = +a.textContent;
            else if (a.nodeName === 'key') F(`${B}.key`, `${t(a, 'fifths')}${t(a, 'mode') ? ' ' + t(a, 'mode') : ''}`);
            else if (a.nodeName === 'time') F(`${B}.time`, `${t(a, 'beats')}/${t(a, 'beat-type')}${a.getAttribute('symbol') ? ' ' + a.getAttribute('symbol') : ''}`);
            else if (a.nodeName === 'clef') F(`${B}.clef`, `${t(a, 'sign')}${t(a, 'line') ?? ''}${t(a, 'clef-octave-change') ? '/' + t(a, 'clef-octave-change') : ''}`);
          }
        } else if (n === 'harmony') {
          const off = c.querySelector(':scope > offset');
          const at = pos + (off ? +off.textContent * TPQ / divisions : 0);
          if (!c.querySelector(':scope > root')) { unsupported.push({ element: 'harmony', bar }); continue; }
          const kind = c.querySelector(':scope > kind');
          const deg = [...c.querySelectorAll(':scope > degree')].map(d => `${t(d, 'degree-type')}${t(d, 'degree-value')}${alt(t(d, 'degree-alter'))}`).join(',');
          const bass = c.querySelector(':scope > bass');
          F(`${B}.chord@${at}`, [
            t(c.querySelector(':scope > root'), 'root-step') + alt(t(c.querySelector(':scope > root'), 'root-alter')),
            kind?.textContent.trim(), 'text=' + (kind?.getAttribute('text') ?? ''),
            ...['use-symbols', 'parentheses-degrees', 'stack-degrees', 'bracket-degrees'].filter(a => kind?.hasAttribute(a)).map(a => `${a}=${kind.getAttribute(a)}`),
            deg && 'deg=' + deg,
            bass && 'bass=' + t(bass, 'bass-step') + alt(t(bass, 'bass-alter')),
            c.getAttribute('print-object') === 'no' && 'hidden'
          ].filter(Boolean).join(' '));
          for (const x of el(c)) if (x.nodeName === 'frame' || x.nodeName === 'inversion') unsupported.push({ element: x.nodeName, bar });
        } else if (n === 'note') {
          const grace = c.querySelector(':scope > grace');
          const id = grace ? `${B}.G${idx + 1}.${++g}` : `${B}.E${++idx}`;
          if (!grace) g = 0;
          const parts = [];
          const pitch = c.querySelector(':scope > pitch');
          const rest = c.querySelector(':scope > rest');
          if (!grace) {
            const len = +t(c, 'duration') * TPQ / divisions;
            parts.push(`at=${pos}`, `len=${len}`);
            pos += len;
          } else parts.push(grace.getAttribute('slash') === 'yes' ? 'grace/' : 'grace');
          parts.push(rest ? (rest.getAttribute('measure') === 'yes' ? 'R(measure)' : 'R') : `${t(pitch, 'step')}${alt(t(pitch, 'alter'))}${t(pitch, 'octave')}`);
          if (t(c, 'type')) parts.push(t(c, 'type'));
          const dots = c.querySelectorAll(':scope > dot').length; if (dots) parts.push('dots=' + dots);
          const acc = c.querySelector(':scope > accidental');
          if (acc) parts.push('acc=' + acc.textContent.trim() + (acc.getAttribute('parentheses') === 'yes' ? '()' : '') + (acc.getAttribute('cautionary') === 'yes' ? '!' : ''));
          const ties = [...c.querySelectorAll(':scope > tie')].map(x => x.getAttribute('type')).sort();
          if (ties.length) parts.push('tie=' + ties.join('+'));
          const tm = c.querySelector(':scope > time-modification');
          if (tm) parts.push(`tuplet=${t(tm, 'actual-notes')}:${t(tm, 'normal-notes')}${t(tm, 'normal-type') ? ' ' + t(tm, 'normal-type') : ''}`);
          const tupl = [...c.querySelectorAll(':scope > notations > tuplet')].map(x => x.getAttribute('type'));
          if (tupl.length) parts.push('tupletMark=' + tupl.sort().join('+'));
          const artic = [...c.querySelectorAll(':scope > notations > articulations > *')].map(x => x.nodeName);
          const keep = artic.filter(a => KEEP_ARTIC.includes(a)).sort();
          if (keep.length) parts.push('artic=' + keep.join('+'));
          for (const a of artic) if (!KEEP_ARTIC.includes(a)) unsupported.push({ element: a, bar });
          for (const s of c.querySelectorAll(':scope > notations > slur')) {
            const num = s.getAttribute('number') || '1';
            if (s.getAttribute('type') === 'start') slurOpen[num] = id;
            else if (s.getAttribute('type') === 'stop' && slurOpen[num]) { F(`slur ${slurOpen[num]}`, id); delete slurOpen[num]; }
          }
          for (const x of c.querySelectorAll(':scope > notations > *')) {
            if (['fermata', 'arpeggiate', 'glissando', 'slide', 'dynamics', 'non-arpeggiate', 'other-notation'].includes(x.nodeName)) unsupported.push({ element: x.nodeName, bar });
            if (x.nodeName === 'ornaments' || x.nodeName === 'technical') for (const y of el(x)) unsupported.push({ element: y.nodeName, bar });
          }
          for (const x of c.querySelectorAll(':scope > lyric')) unsupported.push({ element: 'lyric', bar });
          F(id, parts.join(' '));
          noteRef.push(id);
        } else if (n === 'direction') {
          for (const x of c.querySelectorAll(':scope > direction-type > *')) unsupported.push({ element: x.nodeName, bar });
          if (c.querySelector(':scope > sound')) unsupported.push({ element: 'sound', bar });
        } else if (n === 'barline') {
          const loc = c.getAttribute('location') || 'right';
          const style = t(c, 'bar-style');
          if (loc === 'right' && style) F(`${B}.barRight`, style);
          for (const x of el(c)) if (['repeat', 'ending', 'fermata', 'segno', 'coda'].includes(x.nodeName)) unsupported.push({ element: x.nodeName, bar });
        } else if (n === 'sound') unsupported.push({ element: 'sound', bar });
      }
      F(`${B}.len`, pos);
    }
    return { facts, unsupported };
  }

  // Compare two fact lists. Facts present in only one side, or with different values, are mismatches.
  function diff(a, b) {
    const ma = toMap(a.facts), mb = toMap(b.facts);
    const out = [];
    for (const [k, v] of ma) if (!mb.has(k)) out.push({ key: k, a: v, b: null }); else if (mb.get(k) !== v) out.push({ key: k, a: v, b: mb.get(k) });
    for (const [k, v] of mb) if (!ma.has(k)) out.push({ key: k, a: null, b: v });
    return { compared: ma.size, mismatches: out };
  }

  // Every unsupported element found in the source must be named in the converter's warnings.
  function silentDrops(sourceExtract, warnings) {
    const named = new Set(warnings.flatMap(w => w.bars.map(b => w.element + '@' + b)));
    return sourceExtract.unsupported.filter(u => !named.has(u.element + '@' + u.bar));
  }

  function toMap(facts) { const m = new Map(); for (const f of facts) m.set(f.key, String(f.value)); return m; }
  function el(x) { return x ? [...x.childNodes].filter(n => n.nodeType === 1) : []; }
  function t(x, name) { const c = x && x.querySelector(`:scope > ${name}`); return c ? c.textContent.trim() : null; }
  function alt(a) { const n = +(a ?? 0); return n === 0 ? '' : n > 0 ? '#'.repeat(n) : 'b'.repeat(-n); }

  const api = { extract, diff, silentDrops };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PocCompare = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
