// POC-04 page: read files, round-trip them, compare, and download the result (B).
(function () {
  const X = window.PocMusicXML, C = window.PocCompare;
  const $ = s => document.querySelector(s);
  const results = [];
  window.__results = results;

  // One file: A -> score -> B, then R1 (A vs B facts), silent drops, and B re-read check.
  function roundTrip(name, bytes) {
    const r = { file: name, bytes: bytes.length };
    let res;
    try { res = X.readFile(name, bytes); }
    catch (e) {
      if (e instanceof X.Reject) { r.status = 'rejected'; r.code = e.code; r.message = e.message; return r; }
      r.status = 'error'; r.message = String(e && e.stack || e); return r;
    }
    r.status = 'ok';
    r.readMs = round(res.meta.ms);
    r.version = res.meta.version; r.software = res.meta.software;
    r.measures = res.score.measures.length; r.events = res.score.events.length;
    r.graces = res.score.events.reduce((s, e) => s + (e.graces?.length || 0), 0);
    r.chords = res.score.chords.length; r.slurs = res.score.slurs.length;
    r.warnings = res.warnings;
    const t0 = performance.now();
    const xmlB = X.writeXml(res.score);
    const mxlB = X.toMxl(xmlB, baseName(name) + '.musicxml');
    r.writeMs = round(performance.now() - t0);
    const eA = C.extract(res.sourceText), eB = C.extract(xmlB);
    const d = C.diff(eA, eB);
    r.R1 = { compared: d.compared, mismatches: d.mismatches };
    r.silentDrops = C.silentDrops(eA, res.warnings);
    // B must read back to the same internal score, both as .musicxml and as .mxl
    try {
      const back = X.readFile('B.musicxml', new TextEncoder().encode(xmlB));
      const backZ = X.readFile('B.mxl', mxlB);
      r.reread = same(res.score, back.score) && same(res.score, backZ.score) && back.warnings.length === 0;
    } catch (e) { r.reread = false; r.rereadError = e.message; }
    r.pass = d.mismatches.length === 0 && r.silentDrops.length === 0 && r.reread;
    r._score = res.score; r._xmlB = xmlB; r._mxlB = mxlB;
    return r;
  }

  // R4: the .musicxml and .mxl of the same piece must give the same internal score.
  function pairCheck(list) {
    const byBase = new Map();
    for (const r of list) if (r.status === 'ok') { const b = baseName(r.file); if (!byBase.has(b)) byBase.set(b, []); byBase.get(b).push(r); }
    const out = [];
    for (const [b, rs] of byBase) if (rs.length === 2 && rs.some(r => /\.mxl$/i.test(r.file))) out.push({ base: b, same: same(rs[0]._score, rs[1]._score) });
    return out;
  }

  // R2: A (MuseScore) vs C (MuseScore after opening B and exporting again)
  function compareAC(nameA, bytesA, nameC, bytesC) {
    const a = X.readFile(nameA, bytesA), c = X.readFile(nameC, bytesC);
    const d = C.diff(C.extract(a.sourceText), C.extract(c.sourceText));
    return { a: nameA, c: nameC, compared: d.compared, mismatches: d.mismatches, pass: d.mismatches.length === 0 };
  }

  async function runManifest(dir) {
    const list = await (await fetch(`${dir}/manifest.json`, { cache: 'no-store' })).json();
    const out = [];
    for (const item of list) {
      const bytes = new Uint8Array(await (await fetch(`${dir}/${item.file}`, { cache: 'no-store' })).arrayBuffer());
      const r = roundTrip(item.file, bytes);
      r.expect = item.expect; r.note = item.note;
      r.verdict = item.expect === 'ok' ? (r.status === 'ok' && r.pass) : (r.status === 'rejected' && r.code === item.expect);
      out.push(r);
    }
    const pairs = pairCheck(out);
    const ac = [];
    for (const p of list.filter(i => i.compareWith)) {
      const get = async f => new Uint8Array(await (await fetch(`${dir}/${f}`, { cache: 'no-store' })).arrayBuffer());
      try {
        const r = compareAC(p.file, await get(p.file), p.compareWith, await get(p.compareWith));
        // Differences shown (by a control export of A itself, or by inspection) to come from MuseScore's own import are recorded, not counted.
        const known = p.museScoreSide || [];
        r.explained = r.mismatches.filter(m => known.some(k => k.key === m.key)).map(m => ({ ...m, reason: known.find(k => k.key === m.key).reason }));
        r.pass = r.mismatches.length === r.explained.length;
        ac.push(r);
      } catch (e) { ac.push({ a: p.file, c: p.compareWith, pass: false, error: e.message }); }
    }
    return { dir, cases: out.map(strip), pairs, R2: ac };
  }

  // ---------- UI ----------
  function render(list) {
    const box = $('#out'); box.textContent = '';
    for (const r of list) {
      const div = document.createElement('section');
      div.className = 'case ' + (r.status === 'ok' ? (r.pass ? 'pass' : 'fail') : r.status);
      let h = `<h3>${esc(r.file)} <span class="badge">${r.status === 'ok' ? (r.pass ? '往復OK' : '不一致あり') : r.status === 'rejected' ? '拒否 ' + r.code : 'エラー'}</span></h3>`;
      if (r.status === 'ok') {
        h += `<p>${r.measures}小節・音符と休符${r.events}・前打音${r.graces}・コード${r.chords}・スラー${r.slurs}。読み込み${r.readMs} ms、書き出し${r.writeMs} ms。MusicXML ${esc(r.version)}（${esc(r.software)}）</p>`;
        h += `<p>R1 比較項目${r.R1.compared}件、不一致${r.R1.mismatches.length}件。無通知の欠落${r.silentDrops.length}件。書き出し後の再読込：${r.reread ? '一致' : '不一致 ' + esc(r.rereadError || '')}</p>`;
        if (r.warnings.length) h += '<ul class="warn">' + r.warnings.map(w => `<li>${esc(w.message)}</li>`).join('') + '</ul>';
        if (r.R1.mismatches.length) h += '<table><tr><th>項目</th><th>A</th><th>B</th></tr>' + r.R1.mismatches.slice(0, 30).map(m => `<tr><td>${esc(m.key)}</td><td>${esc(m.a ?? '（なし）')}</td><td>${esc(m.b ?? '（なし）')}</td></tr>`).join('') + '</table>';
        if (r.silentDrops.length) h += '<p class="bad">警告に出ていない欠落：' + r.silentDrops.map(u => `${esc(u.element)}（${u.bar}小節目）`).join('、') + '</p>';
        h += `<p><button data-dl="xml">Bを.musicxmlで保存</button> <button data-dl="mxl">Bを.mxlで保存</button></p>`;
      } else h += `<p>${esc(r.message)}</p>`;
      div.innerHTML = h;
      div.querySelector('[data-dl="xml"]')?.addEventListener('click', () => download(baseName(r.file) + '_B.musicxml', new Blob([r._xmlB], { type: 'application/vnd.recordare.musicxml+xml' })));
      div.querySelector('[data-dl="mxl"]')?.addEventListener('click', () => download(baseName(r.file) + '_B.mxl', new Blob([r._mxlB], { type: 'application/vnd.recordare.musicxml' })));
      box.appendChild(div);
    }
    const pairs = pairCheck(list);
    if (pairs.length) { const p = document.createElement('p'); p.textContent = 'R4（.musicxmlと.mxlの一致）：' + pairs.map(x => `${x.base} ${x.same ? '一致' : '不一致'}`).join('、'); box.appendChild(p); }
  }

  async function onFiles(files) {
    for (const f of files) results.push(roundTrip(f.name, new Uint8Array(await f.arrayBuffer())));
    render(results);
  }

  function init() {
    $('#files').addEventListener('change', e => onFiles([...e.target.files]));
    document.addEventListener('dragover', e => e.preventDefault());
    document.addEventListener('drop', e => { e.preventDefault(); onFiles([...e.dataTransfer.files]); });
    $('#clear').addEventListener('click', () => { results.length = 0; render(results); });
    $('#save').addEventListener('click', () => download('poc-04-results.json', new Blob([JSON.stringify({ env: env(), cases: results.map(strip), pairs: pairCheck(results) }, null, 1)], { type: 'application/json' })));
    $('#acRun').addEventListener('click', async () => {
      const a = $('#acA').files[0], c = $('#acC').files[0];
      if (!a || !c) return;
      let r; try { r = compareAC(a.name, new Uint8Array(await a.arrayBuffer()), c.name, new Uint8Array(await c.arrayBuffer())); } catch (e) { r = { pass: false, error: e.message }; }
      $('#acOut').innerHTML = r.error ? esc(r.error) : `R2 比較項目${r.compared}件、不一致${r.mismatches.length}件` + (r.mismatches.length ? '<table><tr><th>項目</th><th>A</th><th>C</th></tr>' + r.mismatches.map(m => `<tr><td>${esc(m.key)}</td><td>${esc(m.a ?? '（なし）')}</td><td>${esc(m.b ?? '（なし）')}</td></tr>`).join('') + '</table>' : '');
      results.push({ file: `${a.name} vs ${c.name}`, status: 'R2', R2: r });
    });
    $('#env').textContent = navigator.userAgent;
    const auto = new URLSearchParams(location.search).get('auto');
    if (auto) {
      window.__auto = (async () => {
        const out = { env: env(), runs: [] };
        for (const dir of auto.split(',')) {
          try { out.runs.push(await runManifest(`fixtures/${dir}`)); } catch (e) { out.runs.push({ dir, error: e.message }); }
        }
        return out;
      })();
    }
  }

  function env() { return { userAgent: navigator.userAgent, at: new Date().toISOString(), viewport: `${innerWidth}x${innerHeight}` }; }
  function strip(r) { const { _score, _xmlB, _mxlB, ...rest } = r; return rest; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function baseName(n) { return n.replace(/^.*[\\/]/, '').replace(/\.(musicxml|mxl|xml)$/i, ''); }
  function round(x) { return Math.round(x * 100) / 100; }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

  window.PocApp = { roundTrip, compareAC, runManifest };
  init();
})();
