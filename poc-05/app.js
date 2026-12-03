// POC-05 page: read a part (concert pitch), transpose it, show the result and save it as MusicXML.
(function () {
  const X = window.PocMusicXML, T = window.PocTranspose, C = window.PocConcert;
  const $ = id => document.getElementById(id);
  let loaded = null, current = null;
  $('env').textContent = navigator.userAgent;
  const pretty = n => n.step + (n.alter > 0 ? '♯'.repeat(n.alter) : '♭'.repeat(-n.alter)).replace('♯♯', '𝄪').replace('♭♭', '𝄫');
  const keyName = k => pretty(k) + (k.mode === 'minor' ? 'm' : '');

  $('file').addEventListener('change', async () => {
    const f = $('file').files[0]; if (!f) return;
    try {
      loaded = C.readConcert(f.name, new Uint8Array(await f.arrayBuffer()));
      loaded.name = f.name.replace(/\.(musicxml|mxl|xml)(\.mxl)?$/i, '');
      const minor = loaded.score.baseKey.mode === 'minor';
      const list = [...new Set([...T.DEFAULT_KEYS[minor ? 'minor' : 'major'], ...(minor ? ['G#', 'Ab', 'D#', 'Eb', 'A#', 'Bb'] : ['C#', 'Db', 'F#', 'Gb', 'B', 'Cb'])])];
      $('key').innerHTML = list.map(k => `<option value="${k}">${pretty(T.parse(k))}${minor ? 'm' : ''}</option>`).join('');
      $('key').value = T.name(loaded.score.baseKey, false);
      $('info').innerHTML = `<p>${f.name}：基準キー ${keyName(loaded.score.baseKey)}</p>` + (loaded.concert ? `<p class="msg">${loaded.concert.message}</p>` : '<p>実音のパート</p>') +
        (loaded.warnings.length ? `<p class="muted">${loaded.warnings.map(w => w.message).join('<br>')}</p>` : '');
      $('save').disabled = false;
      show();
    } catch (e) { loaded = null; $('save').disabled = true; $('info').innerHTML = `<p class="bad">読み込めません（${e.code || ''}）：${e.message}</p>`; $('out').innerHTML = ''; }
  });
  $('key').addEventListener('change', show);
  $('oct').addEventListener('change', show);

  function show() {
    if (!loaded) return;
    const o = $('oct').value;
    const opts = { key: $('key').value, octave: o === 'auto' ? { auto: { low: 40, high: 77 } } : Number(o) };
    const t0 = performance.now();
    current = T.transpose(loaded.score, opts);
    const ms = performance.now() - t0;
    const s = loaded.score, r = current.score;
    let rows = '';
    s.measures.forEach((m, i) => {
      const end = m.at + m.len;
      const cell = sc => {
        const mm = sc.measures[i];
        const evs = sc.events.filter(e => e.at >= m.at && e.at < end).map(e => (e.graces || []).map(g => `(${pretty(g.pitch)})`).join('') + (e.pitch ? pretty(e.pitch) + e.pitch.octave + (e.acc ? `[${e.acc.value}]` : '') : '𝄽'));
        const ch = sc.chords.filter(c => c.at >= m.at && c.at < end).map(c => pretty(c.root) + (c.kindAttrs?.text ?? c.kind) + (c.bass ? '/' + pretty(c.bass) : ''));
        return `${mm.key ? `<b>調号 ${mm.key.fifths}</b> ` : ''}${ch.length ? `<i>${ch.join(' ')}</i><br>` : ''}${evs.join(' ')}`;
      };
      rows += `<tr><td>${m.number}</td><td>${cell(s)}</td><td>${cell(r)}</td></tr>`;
    });
    const rep = current.report;
    $('out').innerHTML = `<p>音程 ${T.intervalLabel(rep.interval)}（半音${rep.interval.semis}）、オクターブ ${rep.octave}、${ms.toFixed(1)} ms。` +
      `${rep.sections.length ? `調号の直し：${rep.sections.map(x => `${x.raw}→${x.to}`).join('、')}。` : ''}${rep.simplified.length ? `ダブル♯♭の直し ${rep.simplified.length}件。` : ''}` +
      `${rep.analysisOver.length ? `分析用調性が調号8個以上：${rep.analysisOver.map(x => x.key).join('、')}。` : ''}</p>` +
      `<table><tr><th>小節</th><th>元（${keyName(s.baseKey)}）</th><th>移調後（${keyName(r.baseKey)}）</th></tr>${rows}</table>`;
  }

  $('save').addEventListener('click', () => {
    if (!current) return;
    const xml = X.writeXml(current.score);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' }));
    a.download = `${loaded.name}_to_${$('key').value}.musicxml`;
    a.click();
  });
})();
