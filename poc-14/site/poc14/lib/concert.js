// POC-05: read a MusicXML part and bring it to concert pitch (spec §3.6). Browser script.
// Uses POC-04's reader (window.PocMusicXML) for everything else, so the same checks, refusals and warnings apply.
// A <transpose> element (written -> sounding) is taken out before POC-04 reads the part, and the whole score is
// then moved by that interval with the POC-05 rules (window.PocTranspose).
(function (root) {
  const X = root.PocMusicXML, T = root.PocTranspose;

  function textOf(name, bytes) {
    const L = X.LIMITS;
    if (name.toLowerCase().endsWith('.mxl')) {
      if (bytes.length > L.mxlBytes) throw new X.Reject('J11', `ファイルが大きすぎます（上限${L.mxlBytes >> 10} KB）`);
      const files = X.unzip(bytes);
      return X.decode(files[X.rootfilePath(files)]);
    }
    if (bytes.length > L.xmlBytes) throw new X.Reject('J11', `ファイルが大きすぎます（上限${L.xmlBytes >> 10} KB）`);
    return X.decode(bytes);
  }

  // Returns {score, warnings, meta, concert} where concert is null for a part already in concert pitch.
  function readConcert(name, bytes) {
    const text = textOf(name, bytes);
    // Same safety check as POC-04 before any parsing (entities in an internal DTD subset)
    if (/<!ENTITY/i.test(text) || /<!DOCTYPE[^\[>]*\[/i.test(text)) throw new X.Reject('J12', '安全でない記述（DOCTYPE内の定義）が含まれています');
    if (!/<transpose[\s>]/.test(text)) {
      const res = X.readXml(text);
      return { ...res, score: T.withKeys(res.score), concert: null, sourceText: text };
    }
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror')[0]) return X.readXml(text); // let POC-04 report the broken file
    const tr = [...doc.getElementsByTagName('transpose')];
    const measures = [...doc.getElementsByTagName('measure')];
    const first = tr[0];
    if (tr.length > 1) {
      const sameMeasure = tr.every(t => t.closest('measure') === first.closest('measure'));
      throw new X.Reject('J07', sameMeasure ? '移調楽器の指定（transpose）が2つ以上あります' : `第${tr[1].closest('measure')?.getAttribute('number')}小節で移調楽器の指定が変わっています（楽器の持ち替えには対応していません）`);
    }
    if (first.closest('measure') !== measures[0] || first.parentNode.nodeName !== 'attributes')
      throw new X.Reject('J07', '移調楽器の指定が曲の頭にありません（楽器の持ち替えには対応していません）');
    const val = n => { const c = [...first.children].find(e => e.nodeName === n); return c ? Number(c.textContent.trim()) : null; };
    if ([...first.children].some(e => e.nodeName === 'double')) throw new X.Reject('J07', 'オクターブを重ねる移調楽器の指定（double）には対応していません');
    const t = { diatonic: val('diatonic') ?? 0, chromatic: val('chromatic'), octaveChange: val('octave-change') ?? 0 };
    if (!Number.isInteger(t.chromatic) || !Number.isInteger(t.diatonic) || !Number.isInteger(t.octaveChange)) throw new X.Reject('J07', '移調楽器の指定が読めません');
    try { T.instrumentInterval(t); } catch (e) { throw new X.Reject('J07', e.message); }
    first.parentNode.removeChild(first);
    const res = X.readXml(new XMLSerializer().serializeToString(doc));
    const conv = T.toConcert(res.score, t);
    return { score: conv.score, warnings: res.warnings, meta: res.meta, sourceText: text,
      concert: { transpose: t, interval: T.instrumentInterval(t), label: T.instrumentLabel(t), message: conv.message, report: conv.report } };
  }

  const api = { readConcert };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PocConcert = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
