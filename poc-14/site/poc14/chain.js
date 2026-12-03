// POC-14 the whole chain and its checks (spec §5.1): read -> show -> edit -> transpose -> play (timeline) ->
// analyse -> save on the device -> sync to another device -> PDF -> .mxl -> read again.
// Browser script (window.PocChain). Uses the POC parts as they are (lib/), plus edit.js and pdf.js of this PoC.
(function (root) {
  const X = root.PocMusicXML, C = root.PocCompare, Tr = root.PocTranspose, CC = root.PocConcert, TL = root.PocTimeline,
    An = root.PocAnalysis, E = root.PocEdit, MD = root.JPLModel, S = root.PocScreen, P = root.PocPdf;
  const now = () => performance.now();
  const clone = x => structuredClone(x);
  // the sensitivity check (spec §5.2) switches these on one at a time
  const mut = new Set();

  // ---------- comparison ----------
  const ps = p => p ? `${p.step}${p.alter || 0}/${p.octave}` : 'R';
  function snapshot(score, { ids = true } = {}) {
    let time = null, key = null;
    const groups = new Map(); let gk = 0;
    const out = [];
    score.measures.forEach((m, i) => {
      time = m.time || time; key = m.key || key;
      out.push(`m${i} at=${m.at} len=${m.len} time=${time.beats}/${time.beatType} key=${key ? key.fifths : 0} clef=${m.clef ? m.clef.sign : ''} bar=${m.barRight || ''}`);
    });
    score.events.forEach(e => {
      const tup = e.tuplet ? `${e.tuplet.actual}:${e.tuplet.normal}#${groups.has(e.tuplet.group) ? groups.get(e.tuplet.group) : (groups.set(e.tuplet.group, ++gk), gk)}` : '';
      const g = (e.graces || []).map(x => (ids ? x.id + '=' : '') + ps(x.pitch) + (x.slash ? '/' : '') + (x.acc ? '!' + x.acc.value : '')).join(',');
      out.push(`e${ids ? ' ' + e.id : ''} at=${e.at} len=${e.len} ${e.rest ? 'R' : ps(e.pitch)} ${e.type}${e.dots ? '.'.repeat(e.dots) : ''} tie=${e.tie ? (e.tie.stop ? 'e' : '') + (e.tie.start ? 's' : '') : ''} tup=${tup} acc=${e.acc ? e.acc.value : ''} artic=${(e.artic || []).slice().sort().join('+')} graces=[${g}]`);
    });
    for (const c of score.chords) out.push(`c at=${c.at} ${ps({ ...c.root, octave: 0 })} ${c.kind} ${c.kindAttrs ? c.kindAttrs.text : ''} bass=${c.bass ? ps({ ...c.bass, octave: 0 }) : ''} deg=${stable(c.degrees || [])}`);
    if (ids) for (const s of score.slurs || []) out.push(`s ${s.from}-${s.to}`);
    else out.push(`slurs=${(score.slurs || []).length}`);
    return out;
  }
  function diff(a, b, limit = 8) {
    const out = []; const n = Math.max(a.length, b.length);
    for (let i = 0; i < n && out.length < limit; i++) if (a[i] !== b[i]) out.push(`${a[i] ?? '（なし）'} ≠ ${b[i] ?? '（なし）'}`);
    return out;
  }
  // jsonb-like: key order does not matter
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }

  // ---------- reading ----------
  function read(name, bytes, overrides = {}) {
    const t0 = now();
    const res = CC.readConcert(name, bytes);            // POC-05 wrapper: POC-04 reader + transposing parts to concert pitch
    let score = Tr.withKeys(res.score);
    if (overrides.baseKey) score.baseKey = clone(overrides.baseKey);
    if (overrides.analysisKeys) score.analysisKeys = clone(overrides.analysisKeys);
    return { ...res, score, ms: now() - t0 };
  }

  // ---------- picking edit targets ----------
  function resolve(score, cmd) {
    const c = clone(cmd);
    const barAt = k => score.measures[k].at;
    for (const f of ['at']) if (typeof c[f] === 'string' && c[f].startsWith('barStart:')) c[f] = barAt(Number(c[f].split(':')[1]));
    if (c.pick) {
      let ev;
      if (c.pick.firstNote) ev = score.events.find(e => e.pitch);
      else { const m = score.measures[c.pick.bar]; ev = score.events.filter(e => e.at >= m.at && e.at < m.at + m.len)[c.pick.index]; }
      if (!ev) throw new Error('対象の音が見つかりません');
      if (c.op === 'insert') c.at = ev.at; else c.id = ev.id;
      if (c.semitone) { const a = ev.pitch.alter + c.semitone; c.pitch = a <= 2 ? { ...ev.pitch, alter: a } : ev.pitch; }
      delete c.pick; delete c.semitone;
    }
    return c;
  }
  function modelOp(model, cmd, owner) {
    const tok = E.token;
    switch (cmd.op) {
      case 'overwrite': return MD.overwrite(model, cmd.at, cmd.len, tok(cmd.pitch));
      case 'insert': return MD.insert(model, cmd.at, cmd.len, tok(cmd.pitch));
      case 'remove': return MD.remove(model, owner.get(cmd.id), cmd.mode || 'overwrite');
      case 'setPitch': return MD.setPitch(model, owner.get(cmd.id), tok(cmd.pitch));
      case 'addBar': return MD.addBar(model);
    }
  }
  // sounding view with merged rests, for comparing ③ with ②
  function soundView(notes) {
    const out = [];
    for (const n of notes) {
      const last = out.at(-1);
      if (n.pitch === 'R' && last && last.pitch === 'R' && last.at + last.len === n.at) { last.len += n.len; continue; }
      out.push({ pitch: n.pitch, at: n.at, len: n.len });
    }
    return out.map(n => `${n.pitch}@${n.at}+${n.len}`);
  }

  // one edit with all its checks (C3, C4). Returns {score, result}
  function editStep(score, edit) {
    const cmd = resolve(score, edit.cmd);
    const before = snapshot(score);
    const t0 = now();
    let res, err = null;
    try { res = E.apply(score, cmd, { mut }); } catch (e) { if (!(e instanceof E.EditError)) throw e; err = e; }
    const ms = now() - t0;
    if (err) {
      const unchanged = diff(before, snapshot(score)).length === 0;
      const ok = edit.expectError ? err.code === edit.expectError && unchanged : false;
      return { score, result: { id: 'C3', label: edit.label, pass: ok, refused: true, detail: `拒否：${err.message}（${err.code}）${unchanged ? '、正本は不変' : '、正本が変わった！'}`, ms } };
    }
    if (edit.expectError) return { score: res.score, result: { id: 'C3', label: edit.label, pass: false, detail: '拒否されるはずが通った', ms } };
    const problems = [];
    // C4 well formed
    const c4 = E.check(res.score); if (c4.length) problems.push('C4 ' + c4.slice(0, 3).join(' / '));
    // C3a untouched bars keep their events exactly
    const changed = new Set(res.changedBars);
    const bars = E.barsOf(score);
    bars.forEach((b, i) => {
      if (changed.has(i)) return;
      const a = score.events.filter(e => e.at >= b.at && e.at < b.end), n = res.score.events.filter(e => e.at >= b.at && e.at < b.end);
      if (stable(a) !== stable(n)) problems.push(`C3 触っていない小節${i + 1}が変わった`);
    });
    // C3b the written result sounds exactly like POC-03's result
    const { model, owner } = E.toModel(score);
    const want = soundView(modelOp(model, cmd, owner).score.notes);
    const got = soundView(E.toSounding(res.score).notes);
    const d = diff(want, got); if (d.length) problems.push('C3 POC-03の結果と違う：' + d.slice(0, 2).join(' / '));
    // C3c hand-written expectation
    if (edit.expect && edit.expect.events) for (const [at, len, p, tie] of edit.expect.events) {
      const e = res.score.events.find(x => x.at === at);
      const okE = e && e.len === len && E.token(e.pitch) === p && (tie === 'start' ? e.tie && e.tie.start && !e.tie.stop : tie === 'stop' ? e.tie && e.tie.stop && !e.tie.start : !e.tie);
      if (!okE) problems.push(`C3 期待：${at}に${p}（${len}、タイ${tie}）`);
    }
    // the score given in is never touched
    if (diff(before, snapshot(score)).length) problems.push('編集前の正本が書き換わった');
    return { score: res.score, result: { id: 'C3', label: edit.label, pass: !problems.length, detail: problems.length ? problems.join('\n') : `書き直した小節：${res.changedBars.map(i => i + 1).join('・')}${res.droppedSlurs.length ? `、消えたスラー${res.droppedSlurs.length}` : ''}`, ms } };
  }

  // ---------- C5 transposition ----------
  function transposeCheck(score) {
    const before = snapshot(score);
    const problems = []; let ms = 0;
    const views = [];
    for (let n = 1; n <= 11; n++) {
      const t0 = now();
      let v;
      try { v = mut.has('transposeOriginal') ? (Object.assign(score, Tr.transpose(score, { semis: n }).score), { score }) : Tr.transpose(score, { semis: n }); }
      catch (e) { problems.push(`${n}半音：${e.message}`); continue; }
      ms = Math.max(ms, now() - t0);
      const t = v.score; views.push(t);
      if (t.events.length !== score.events.length) { problems.push(`${n}: 音の数`); continue; }
      const iv = v.report ? v.report.interval.semis : n;
      t.events.forEach((e, i) => {
        const o = score.events[i];
        if (e.id !== o.id || e.at !== o.at || e.len !== o.len || !!e.rest !== !!o.rest || stable(e.tie) !== stable(o.tie)) problems.push(`${n}: ${o.id}の位置・長さ・タイ`);
        if (e.pitch && Tr.midi(e.pitch) - Tr.midi(o.pitch) !== iv) problems.push(`${n}: ${o.id}の音程`);
        (e.graces || []).forEach((g, k) => { if (Tr.midi(g.pitch) - Tr.midi(o.graces[k].pitch) !== iv) problems.push(`${n}: 前打音${g.id}の音程`); });
      });
      t.chords.forEach((c, i) => { const o = score.chords[i]; if (c.at !== o.at || ((Tr.pc(c.root) - Tr.pc(o.root) - iv) % 12 + 12) % 12) problems.push(`${n}: コード${i}`); });
    }
    if (diff(before, snapshot(score)).length) problems.push('一時移調で正本が変わった');
    return { result: { id: 'C5', label: '一時移調（11通り）', pass: !problems.length, detail: problems.slice(0, 4).join('\n') || `最大${ms.toFixed(1)} ms`, ms }, views };
  }

  // ---------- C6 playback timeline ----------
  function timelineCheck(score) {
    const t0 = now();
    const tl = TL.build(score, { bpm: 120, swing: 0.5, countIn: 0, loop: null, mutate: mut.has('graceBefore') ? ['graceBefore'] : [] });
    const ms = now() - t0;
    const problems = [];
    const sounding = E.toSounding(score).notes.filter(n => n.pitch !== 'R');
    const notes = tl.notes.filter(n => n.kind === 'note');
    if (notes.length !== sounding.length) problems.push(`発音数 ${notes.length}（期待${sounding.length}。タイは1回）`);
    const byId = new Map(notes.map(n => [n.id, n]));
    const first = score.measures.find(m => !(m.len < 3840 * (score.measures[0].time.beats / score.measures[0].time.beatType))) || score.measures[0];
    for (const s of sounding) {
      const n = byId.get(s.id);
      if (!n) { problems.push(`${s.id}が鳴らない`); continue; }
      const ev = score.events.find(e => e.id === s.id);
      const g = (ev.graces || []).length;
      const each = g ? Math.min(TL.GRACE_SEC, (s.len / 960 * tl.qSec) / 2 / g) : 0;
      const want = s.at / 960 * tl.qSec + g * each - tl.musicStart * 0;
      if (Math.abs(n.time - (want - (tl.from || 0) / 960 * tl.qSec)) > 1e-6) problems.push(`${s.id}の時刻 ${n.time.toFixed(4)}（期待${want.toFixed(4)}）`);
      if (n.midi !== Tr.midi(s.pitchObj)) problems.push(`${s.id}の音高`);
      if (stable(n.ids) !== stable(s.frags)) problems.push(`${s.id}のタイの片`);
    }
    void first;
    return { result: { id: 'C6', label: '再生の時間（BPM 120、Even）', pass: !problems.length, detail: problems.slice(0, 4).join('\n') || `${notes.length}音、${ms.toFixed(1)} ms`, ms }, tl };
  }

  // ---------- C7 analysis ----------
  function analysisCheck(score, views) {
    const t0 = now();
    const a = An.analyze(score, mut.has('tieOwnPosition') ? { mut: 'tieOwnPosition' } : {});
    const ms = now() - t0;
    const problems = [];
    const pitched = []; for (const e of score.events) { for (const g of e.graces || []) pitched.push(g.id); if (e.pitch) pitched.push(e.id); }
    const got = a.notes.map(n => n.id);
    if (stable(got) !== stable(pitched)) problems.push('分析された音が楽譜の音と1対1でない');
    // tie continuation shows the first note's values
    const byId = new Map(a.notes.map(n => [n.id, n]));
    for (const n of a.notes) if (n.tiedFrom) {
      const h = byId.get(n.tiedFrom);
      if (!h || h.chordSimple !== n.chordSimple || h.keyDegree !== n.keyDegree) problems.push(`${n.id}（タイの続き）の度数`);
    }
    // during a temporary transposition the original's degrees are shown
    for (const v of views.slice(0, 11)) {
      const av = An.analyzeView(score, v);
      av.notes.forEach((n, i) => { const o = a.notes[i]; if (n.chordSimple !== o.chordSimple || n.chordTension !== o.chordTension || n.keyDegree !== o.keyDegree) problems.push(`一時移調中の${n.id}の度数`); });
      if (stable(av.chords.map(c => c.roman)) !== stable(a.chords.map(c => c.roman))) problems.push('一時移調中のディグリー');
    }
    return { result: { id: 'C7', label: '分析（一時移調中は正本の度数）', pass: !problems.length, detail: problems.slice(0, 4).join('\n') || `${a.notes.length}音、${a.chords.length}コード、${ms.toFixed(1)} ms`, ms }, analysis: a };
  }

  // ---------- C2 drawing ----------
  function drawCheck(score, el) {
    const t0 = now();
    const byId = S.render(score, el, { width: 900 });
    const ms = now() - t0;
    const problems = [];
    for (const e of score.events) if (!byId.get(e.id)) problems.push(`${e.id}が描かれていない`);
    if (byId.size !== score.events.length) problems.push(`描いた音 ${byId.size}・楽譜 ${score.events.length}`);
    const graces = score.events.reduce((n, e) => n + (e.graces || []).length, 0);
    const drawnGraces = [...el.querySelectorAll('.vf-stavenote')].filter(g => !String(g.id).startsWith('vf-ev-')).length;   // VexFlow draws grace notes as stave notes without our id
    if (drawnGraces !== graces) problems.push(`前打音 描いた${drawnGraces}・楽譜${graces}`);
    return { id: 'C2', label: '表示（音符IDと描いた音が1対1）', pass: !problems.length, detail: problems.slice(0, 4).join('\n') || `${score.measures.length}小節、${ms.toFixed(1)} ms`, ms };
  }

  // ---------- C10 PDF ----------
  async function pdfCheck(score, analysis, { makePdf = false } = {}) {
    const t0 = now();
    const conv = P.toFixture(score, analysis, { mut });
    const problems = [];
    let built = null, pdf = null;
    if (conv.unsupported.length) {
      return { id: 'C10', label: 'PDF（分析付き）', pass: true, limited: true, detail: `PDFでは描けないもの（理由を表示して止める）：${conv.unsupported.join('、')}`, ms: now() - t0 };
    }
    try { built = root.PocRender.build(conv.fx, 'analysis-all'); } catch (e) { return { id: 'C10', label: 'PDF（分析付き）', pass: false, detail: 'PDFの組版で失敗：' + e.message, ms: now() - t0 }; }
    const texts = built.texts;
    const count = k => texts.filter(t => t.kind === k).length;
    const pitched = E.toSounding(score).notes.filter(n => n.pitch !== 'R').length;
    if (built.meta.notes !== pitched) problems.push(`音の数 ${built.meta.notes}（期待${pitched}）`);
    if (count('chord') !== score.chords.length) problems.push(`コード ${count('chord')}（期待${score.chords.length}）`);
    if (count('deg-chord') !== pitched || count('deg-key') !== pitched) problems.push(`度数の数 ${count('deg-chord')}・${count('deg-key')}（期待${pitched}）`);
    const want = conv.fx.notes.filter(n => n.pitch !== 'R').map(n => n.keyDeg);
    const gotK = texts.filter(t => t.kind === 'deg-key').map(t => t.str);
    if (stable(want) !== stable(gotK)) problems.push('キー基準の度数がPOC-07の答えと違う');
    // tied notes: the PDF's sounding notes must equal the score's
    const fxView = conv.fx.notes.map(n => `${n.pitch}@${n.at}+${n.len}`).join(' ');
    const scView = soundView(E.toSounding(score).notes).map(s => s.replace(/^([A-G])(##|#|bb|b)?(-?\d+)@/, '$1$2$3@')).join(' ');
    if (fxView !== scView) problems.push('PDFに渡した音の列が楽譜と違う（タイ・休符）');
    if (makePdf && !problems.length) {
      try { pdf = await root.PocMethods.makePdfB(built); } catch (e) { problems.push('PDF作成で失敗：' + e.message); }
    }
    return { id: 'C10', label: 'PDF（分析付き）', pass: !problems.length, detail: problems.slice(0, 4).join('\n') || `${built.pages.length}ページ${pdf ? `、${(pdf.bytes.length / 1024).toFixed(0)} KB、${(pdf.ms.fonts + pdf.ms.pdf).toFixed(0)} ms` : ''}`, ms: now() - t0, pdf };
  }

  // ---------- C11 .mxl out and in again ----------
  function mxlCheck(score) {
    const t0 = now();
    const xml = X.writeXml(score);
    const bytes = X.toMxl(xml, 'POC14.musicxml');
    const back = X.readFile('POC14.mxl', bytes);
    const problems = diff(snapshot(score, { ids: false }), snapshot(back.score, { ids: false }), 4);
    const facts = C.diff(C.extract(xml), C.extract(back.sourceText));
    if (facts.length) problems.push(`書き出したMusicXMLの比較で${facts.length}件の違い`);
    return { result: { id: 'C11', label: '.mxl書き出し→読み直し', pass: !problems.length, detail: problems.join('\n') || `${(bytes.length / 1024).toFixed(1)} KB`, ms: now() - t0 }, bytes, back: back.score };
  }

  // ---------- the whole chain for one test file ----------
  // hooks: { el (drawing host), saveLocal(body) -> body read back, syncPair(body) -> body on the other device, makePdf }
  async function runOne(entry, bytes, hooks) {
    const results = [];
    const push = r => { results.push({ file: entry.id, ...r }); return r; };
    // C1
    let rd;
    try { rd = read(entry.file, bytes, entry); }
    catch (e) { push({ id: 'C1', label: '読み込み', pass: false, detail: e.message }); return results; }
    {
      const problems = [];
      if (entry.concertOf) {
        // T01 (B♭ trumpet) must equal X01 at concert pitch: compared by the caller, which has X01
        if (!rd.concert) problems.push('移調楽器として読まれていない');
        if (hooks.concertRef) { const d = diff(snapshot(hooks.concertRef, { ids: false }).filter(s => !s.startsWith('c ')), snapshot(rd.score, { ids: false }).filter(s => !s.startsWith('c '))); if (d.length) problems.push('実音がX01と違う：' + d[0]); }
      } else {
        const facts = C.diff(C.extract(rd.sourceText), C.extract(X.writeXml(rd.score)));
        if (facts.length) problems.push(`POC-04の比較で${facts.length}件の違い：${facts.slice(0, 2).map(f => f.key || JSON.stringify(f)).join(' / ')}`);
      }
      push({ id: 'C1', label: '読み込み', pass: !problems.length, detail: problems.join('\n') || `${rd.score.events.length}音・${rd.score.chords.length}コード、警告${rd.warnings.length}、${rd.ms.toFixed(1)} ms`, ms: rd.ms });
    }
    let score = rd.score;
    const original = clone(score);
    // C2
    if (hooks.el) push(drawCheck(score, hooks.el));
    // C3/C4 edits
    for (const ed of entry.edits || []) {
      const r = editStep(score, ed);
      score = r.score; push(r.result);
      if (hooks.el && r.result.pass && !r.result.refused) { const d = drawCheck(score, hooks.el); if (!d.pass) push({ ...d, label: '編集後の表示' }); }
    }
    // C5
    const tr = transposeCheck(score); push(tr.result);
    // C6
    push(timelineCheck(score).result);
    // C7
    const an = analysisCheck(score, tr.views); push(an.result);
    // C8 save on the device and read back
    const body = { score, memo: `POC-14 ${entry.id}` };
    if (hooks.saveLocal) {
      const t0 = now();
      const back = await hooks.saveLocal(clone(body));
      const d = diff(snapshot(score), snapshot(back.score)); if (stable(back) !== stable(body)) d.push('本文の一致（キー順を除く）');
      push({ id: 'C8', label: '端末に保存→読み直し', pass: !d.length, detail: d.join('\n') || `${(JSON.stringify(body).length / 1024).toFixed(1)} KB`, ms: now() - t0 });
    }
    // C9 sync to another device
    let synced = body;
    if (hooks.syncPair) {
      const t0 = now();
      synced = await hooks.syncPair(clone(body), entry.id);
      if (mut.has('syncDropsChords')) synced = { ...synced, score: { ...synced.score, chords: synced.score.chords.slice(1) } };
      const d = diff(snapshot(score), snapshot(synced.score)); if (stable(synced) !== stable(body)) d.push('本文の一致（キー順を除く）');
      push({ id: 'C9', label: '同期→別の端末で取り込み', pass: !d.length, detail: d.slice(0, 3).join('\n') || 'PCで送ってiPad役で取り込み、一致', ms: now() - t0 });
    }
    const s2 = synced.score;
    // C10 PDF from what the other device has
    push(await pdfCheck(s2, An.analyze(s2), { makePdf: hooks.makePdf }));
    // C11 .mxl
    const mx = mxlCheck(s2); push(mx.result);
    results.final = s2; results.original = original; results.mxl = mx.bytes;
    return results;
  }

  // C12 a broken file must be refused and leave the open score / device DB as they were
  async function badOne(entry, bytes, openScore, hooks) {
    const before = snapshot(openScore);
    const dbBefore = hooks.dbState ? await hooks.dbState() : null;
    let err = null;
    try { read(entry.file, bytes); } catch (e) { err = e; }
    const problems = [];
    if (!err) problems.push('読み込めてしまった');
    else if (err.code !== entry.expect) problems.push(`理由のコード ${err.code}（期待${entry.expect}）`);
    if (diff(before, snapshot(openScore)).length) problems.push('開いていた楽譜が変わった');
    if (hooks.dbState && stable(await hooks.dbState()) !== stable(dbBefore)) problems.push('端末のDBが変わった');
    return { file: entry.id, id: 'C12', label: '壊れたファイルの拒否', pass: !problems.length, detail: problems.join('\n') || `拒否：${err.message}（${err.code}）` };
  }

  // ---------- random edits (spec §5.1 last paragraph) ----------
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function randomEdits(start, n, seed, hooks = {}) {
    const R = rng(seed), pick = a => a[Math.floor(R() * a.length)];
    const LENS = [240, 480, 720, 960, 1440, 1920];
    const PITCH = () => ({ step: pick(['C', 'D', 'E', 'F', 'G', 'A', 'B']), alter: pick([0, 0, 0, 1, -1]), octave: pick([3, 4, 4, 5]) });
    let score = start;
    const stat = { applied: 0, refused: {}, problems: [] };
    for (let i = 0; i < n; i++) {
      const total = score.measures.at(-1).at + score.measures.at(-1).len;
      const ev = pick(score.events);
      const op = pick(['overwrite', 'overwrite', 'insert', 'remove', 'setPitch', 'remove-insert']);
      const cmd = op === 'overwrite' ? { op, at: Math.floor(R() * total / 240) * 240, len: pick(LENS), pitch: R() < 0.15 ? null : PITCH() }
        : op === 'insert' ? { op, at: ev.at, len: pick(LENS), pitch: PITCH() }
          : op === 'remove' ? { op, id: ev.id } : op === 'remove-insert' ? { op: 'remove', id: ev.id, mode: 'insert' } : { op, id: ev.id, pitch: PITCH() };
      if (op === 'setPitch' && !ev.pitch) continue;
      const r = editStep(score, { label: 'random', cmd, expectError: undefined });
      if (r.result.refused) {
        const code = /（(\w+)）/.exec(r.result.detail)?.[1] || '?';
        stat.refused[code] = (stat.refused[code] || 0) + 1;
        if (!/正本は不変/.test(r.result.detail)) stat.problems.push(`#${i} 拒否で正本が変わった`);
        continue;
      }
      if (!r.result.pass) { stat.problems.push(`#${i} ${JSON.stringify(cmd)}：${r.result.detail}`); if (stat.problems.length > 5) break; continue; }
      score = r.score; stat.applied++;
      if (hooks.every && i % hooks.everyN === hooks.everyN - 1) { const p = hooks.every(score); if (p) stat.problems.push(`#${i} ${p}`); }
    }
    stat.final = score;
    return stat;
  }

  root.PocChain = { mut, snapshot, diff, stable, read, resolve, editStep, transposeCheck, timelineCheck, analysisCheck, drawCheck, pdfCheck, mxlCheck, runOne, badOne, randomEdits, soundView };
})(window);
