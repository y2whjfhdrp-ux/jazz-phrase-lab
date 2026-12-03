// POC-07 page: show degrees and Roman numerals for a score, change the analysis key per measure, switch layers,
// and run the A01–A08 self-check (spec §7). Uses POC-04 (reading), POC-05 (keys, transposition) and analysis.js.
(function () {
  const T = window.PocTranspose, C = window.PocConcert, A = window.PocAnalysis;
  const $ = id => document.getElementById(id);
  const ENH = { major: ['C#', 'Db', 'F#', 'Gb', 'B', 'Cb'], minor: ['G#', 'Ab', 'D#', 'Eb', 'A#', 'Bb'] };
  const KEY_CHOICES = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B', 'Cb', 'Fb'];
  const pretty = n => n.step + A.acc(n.alter);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let source = null;   // the score as loaded (analysis keys may be edited here)
  let cases = null, lastCheck = null;
  $('env').textContent = navigator.userAgent;

  // ---------- samples ----------
  const MS = '../poc-04/fixtures/musescore/';
  const SAMPLES = [['X01', MS + 'X01.musicxml'], ['X02', MS + 'X02.musicxml'], ['X03', MS + 'X03.musicxml'], ['X04', MS + 'X04.musicxml'], ['X05', MS + 'X05.musicxml'],
    ['T01（B♭トランペット）', '../poc-05/fixtures/musescore/T01.musicxml']];
  async function loadCases() {
    if (!cases) { const r = await fetch('fixtures/cases.json', { cache: 'no-store' }); cases = await r.json(); }
    return cases;
  }
  (async () => {
    const cs = await loadCases();
    $('sample').innerHTML += cs.map(c => `<option value="case:${c.id}">${c.id} ${esc(c.title)}</option>`).join('') +
      SAMPLES.map(([n, p]) => `<option value="file:${p}">${esc(n)}</option>`).join('');
  })();
  $('sample').addEventListener('change', async () => {
    const v = $('sample').value; if (!v) return;
    if (v.startsWith('case:')) { const c = (await loadCases()).find(x => x.id === v.slice(5)); setSource(structuredClone(c.score), `${c.id}（内部データ）`); return; }
    const p = v.slice(5);
    const r = await fetch(p); readBytes(p.split('/').pop(), new Uint8Array(await r.arrayBuffer()));
  });
  $('file').addEventListener('change', async () => {
    const f = $('file').files[0]; if (!f) return;
    readBytes(f.name, new Uint8Array(await f.arrayBuffer()));
  });
  function readBytes(name, bytes) {
    try {
      const r = C.readConcert(name, bytes);
      setSource(r.score, name + (r.concert ? `　<span class="muted">${esc(r.concert.message)}</span>` : ''));
    } catch (e) { source = null; $('info').innerHTML = `<p class="bad">読み込めません（${e.code || ''}）：${esc(e.message)}</p>`; $('out').innerHTML = ''; }
  }
  function setSource(score, label) {
    source = T.withKeys(score);
    const minor = source.baseKey.mode === 'minor' ? 'minor' : 'major';
    const list = [...new Set([...T.DEFAULT_KEYS[minor], ...ENH[minor]])];
    $('key').innerHTML = '<option value="">しない</option>' + list.map(k => `<option value="${k}">${pretty(T.parse(k))}${minor === 'minor' ? 'm' : ''}</option>`).join('');
    $('info').innerHTML = `<p>${label}：基準キー ${A.keyLabel(source.baseKey)}</p>`;
    show();
  }

  // ---------- layers (FR-AN-07, 08) ----------
  function applyLayers() {
    const o = $('out');
    o.classList.toggle('hide-c', !$('showC').checked);
    o.classList.toggle('hide-k', !$('showK').checked);
    o.classList.toggle('hide-r', !$('showR').checked);
  }
  for (const id of ['showC', 'showK', 'showR']) $(id).addEventListener('change', applyLayers);
  for (const r of document.querySelectorAll('input[name=cmode]')) r.addEventListener('change', show);
  $('key').addEventListener('change', show);

  // ---------- table ----------
  function view() {
    const k = $('key').value;
    if (!k) return { score: source, note: '' };
    try {
      const t = T.transpose(source, { key: k });
      return { score: t.score, original: source, note: `${A.keyLabel(t.score.baseKey)}へ一時移調（度数・ディグリーは元のフレーズの値。正本は変えない）` };
    } catch (e) { return { score: source, note: `<span class="bad">移調できません：${esc(e.message)}</span>` }; }
  }
  function show() {
    if (!source) return;
    const { score, original, note } = view();
    const t0 = performance.now();
    const res = original ? A.analyzeView(original, score) : A.analyze(score);
    const ms = performance.now() - t0;
    const tension = document.querySelector('input[name=cmode]:checked').value === 'tension';
    const byId = new Map(res.notes.map(n => [n.id, n]));
    const keyAtBar = new Map(score.analysisKeys.map((k, i) => [k.at, i]));
    let rows = '';
    score.measures.forEach((m, mi) => {
      const end = m.at + m.len;
      const ki = keyAtBar.get(m.at);
      const keyCell = `<select data-bar="${mi}" class="akey"><option value="">${ki === undefined ? '（続き）' : ''}</option>` +
        ['major', 'minor'].map(mode => KEY_CHOICES.map(s => { const v = `${s}${mode === 'minor' ? 'm' : ''}`; const kk = score.analysisKeys[ki];
          const sel = ki !== undefined && T.name(kk, false) === s && (kk.mode === 'minor') === (mode === 'minor');
          return `<option value="${v}"${sel ? ' selected' : ''}>${A.keyLabel({ ...T.parse(s), mode })}</option>`; }).join('')).join('') + '</select>';
      const chords = res.chords.filter(c => c.at >= m.at && c.at < end).map(c => {
        const ch = score.chords[c.index];
        const name = pretty(ch.root) + (ch.kindAttrs?.text ?? A.SUFFIX[ch.kind] ?? ch.kind) + (ch.bass ? '/' + pretty(ch.bass) : '');
        return `<div><span class="chord">${esc(name)}</span> <span class="rn">${c.roman === null ? '—' : esc(c.roman)}</span></div>`;
      }).join('');
      const cells = [];
      for (const e of score.events.filter(e => e.at >= m.at && e.at < end)) {
        for (const g of e.graces || []) if (g.pitch) cells.push(cell(byId.get(g.id), true));
        if (e.pitch) cells.push(cell(byId.get(e.id), false)); else cells.push('<div class="n"><span class="p">𝄽</span></div>');
      }
      rows += `<tr><td>${esc(m.number)}</td><td>${keyCell}</td><td>${chords}</td><td><div class="notes">${cells.join('')}</div></td></tr>`;
    });
    function cell(n, grace) {
      const c = tension ? n.chordTension : n.chordSimple;
      return `<div class="n${grace ? ' grace' : ''}${n.tiedFrom ? ' tied' : ''}"><div class="p">${grace ? '(' : ''}${pretty(n.pitch)}${n.pitch.octave}${grace ? ')' : ''}${n.tiedFrom ? '⌒' : ''}</div>` +
        `<div class="lc">${c ?? '—'}</div><div class="lk">${n.keyDegree ?? '—'}</div></div>`;
    }
    $('out').innerHTML = `<p class="muted">${note} 分析 ${ms.toFixed(1)} ms。◆コード基準（${tension ? 'テンション' : '単純音程'}）●キー基準 ▲ディグリー。—は値なし、⌒はタイの続き。</p>` +
      `<table><tr><th>小節</th><th>分析用調性</th><th>コード</th><th>音符</th></tr>${rows}</table>`;
    for (const s of document.querySelectorAll('select.akey')) s.addEventListener('change', onKeyChange);
    applyLayers();
  }

  // FR-AN-06: change the analysis key at the start of a measure (on the loaded score; transposition follows it)
  function onKeyChange(ev) {
    const m = source.measures[Number(ev.target.dataset.bar)];
    const v = ev.target.value;
    let keys = source.analysisKeys.filter(k => k.at !== m.at);
    if (v) { const minor = v.endsWith('m'); keys.push({ at: m.at, ...T.parse(minor ? v.slice(0, -1) : v), mode: minor ? 'minor' : 'major' }); }
    if (!keys.length || keys.every(k => k.at > source.measures[0].at)) { show(); return; } // the first measure always keeps a key
    source = { ...source, analysisKeys: keys.sort((a, b) => a.at - b.at) };
    show();
  }

  // ---------- self-check (spec §7 M2) ----------
  async function selfCheck() {
    const cs = await loadCases();
    const fmt = n => `${n.chordSimple ?? '-'}/${n.chordTension ?? '-'}/${n.keyDegree ?? '-'}`;
    const out = { userAgent: navigator.userAgent, date: new Date().toISOString(), cases: [], points: 0, failures: [] };
    for (const c of cs) {
      const t0 = performance.now();
      const r = A.analyze(c.score);
      const ms = performance.now() - t0;
      let pts = 0, bad = 0;
      c.notes.forEach((w, i) => { pts++; const g = r.notes[i] ? fmt(r.notes[i]) : null; if (g !== w) { bad++; out.failures.push({ id: c.id, note: i, got: g, want: w }); } });
      c.chords.forEach((w, i) => { pts++; if ((r.chords[i]?.roman ?? null) !== w) { bad++; out.failures.push({ id: c.id, chord: i, got: r.chords[i]?.roman, want: w }); } });
      c.keyLabels.forEach((w, i) => { pts++; if (r.keys[i]?.label !== w) { bad++; out.failures.push({ id: c.id, key: i, got: r.keys[i]?.label, want: w }); } });
      out.points += pts;
      out.cases.push({ id: c.id, points: pts, failures: bad, ms: +ms.toFixed(2) });
    }
    out.pass = out.failures.length === 0;
    return out;
  }
  $('check').addEventListener('click', async () => {
    lastCheck = await selfCheck();
    $('checkOut').innerHTML = `<p class="${lastCheck.pass ? 'ok' : 'bad'}">${lastCheck.pass ? '合格' : '不合格'}：${lastCheck.points - lastCheck.failures.length}/${lastCheck.points}点が一致</p>` +
      `<table><tr><th>ケース</th><th>点数</th><th>不一致</th><th>時間</th></tr>${lastCheck.cases.map(c => `<tr><td>${c.id}</td><td>${c.points}</td><td class="${c.failures ? 'bad' : 'ok'}">${c.failures}</td><td>${c.ms} ms</td></tr>`).join('')}</table>` +
      (lastCheck.failures.length ? `<pre>${esc(JSON.stringify(lastCheck.failures.slice(0, 20), null, 1))}</pre>` : '');
    $('saveCheck').disabled = false;
  });
  $('saveCheck').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(lastCheck, null, 2)], { type: 'application/json' }));
    a.download = 'poc-07-selfcheck.json';
    a.click();
  });

  window.PocApp = { selfCheck, show, get source() { return source; } };
})();
