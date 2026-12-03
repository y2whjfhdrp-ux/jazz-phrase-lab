// POC-04 MusicXML <-> internal score. Browser script (DOMParser, XMLSerializer, fflate).
// Internal times are absolute ticks, quarter = 960 (POC-01). Notation is kept as written:
// each notated note/rest is one event, ties are flags (spec §9 premise ①).
// Reading never returns a partial score: it either returns {score, warnings} or throws Reject.
(function (root) {
  const TPQ = 960;
  const LIMITS = { xmlBytes: 1 << 20, mxlBytes: 1 << 20, unzipBytes: 5 << 20, zipEntries: 50, ms: 2000 };
  const METERS = ['2/2', '2/4', '3/4', '4/4', '5/4', '7/4', '6/8', '7/8', '9/8', '12/8'];
  const MAX_BARS = 16;
  const ARTIC = ['accent', 'staccato', 'tenuto'];
  // Elements that only carry layout/appearance or playback ids. Not compared, not warned (spec §2.3).
  const LAYOUT = new Set(['print', 'stem', 'beam', 'notehead', 'staff', 'instrument', 'voice', 'type', 'duration',
    'measure-style', 'staff-details', 'listen', 'listening', 'footnote', 'level']);
  const DIRECTION_NAMES = {
    dynamics: '強弱記号', wedge: 'クレッシェンド・デクレッシェンド', metronome: 'メトロノーム記号', words: '文字の注釈',
    rehearsal: 'リハーサルマーク', segno: 'セーニョ', coda: 'コーダ', pedal: 'ペダル', 'octave-shift': 'オクターブ記号',
    bracket: '括弧線', dashes: '破線', 'other-direction': 'その他の指示'
  };

  class Reject extends Error {
    constructor(code, message, detail) { super(message); this.code = code; this.detail = detail; }
  }

  // ---------- file level ----------
  function readFile(name, bytes) {
    const t0 = now();
    const lower = name.toLowerCase();
    let text, container = null;
    if (lower.endsWith('.mxl')) {
      if (bytes.length > LIMITS.mxlBytes) throw new Reject('J11', `ファイルが大きすぎます（${kb(bytes.length)}、上限${kb(LIMITS.mxlBytes)}）`);
      const files = unzip(bytes);
      const path = rootfilePath(files);
      container = path;
      text = decode(files[path]);
    } else {
      if (bytes.length > LIMITS.xmlBytes) throw new Reject('J11', `ファイルが大きすぎます（${kb(bytes.length)}、上限${kb(LIMITS.xmlBytes)}）`);
      if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Reject('J08', 'ZIPファイルです。拡張子を.mxlにしてください');
      text = decode(bytes);
    }
    const res = readXml(text);
    res.meta.container = container;
    res.sourceText = text;
    res.meta.ms = now() - t0;
    if (res.meta.ms > LIMITS.ms) throw new Reject('J11', `処理に${Math.round(res.meta.ms)} msかかりました（上限${LIMITS.ms} ms）`);
    return res;
  }

  function unzip(bytes) {
    const fflate = root.fflate || (typeof require !== 'undefined' ? require('./vendor/fflate.js') : null);
    const files = {}; let count = 0, total = 0, err = null;
    // Streaming unzip so that the inflated size is counted as it is produced: a lying header cannot
    // make us allocate more than the limit before we stop.
    const uz = new fflate.Unzip(file => {
      if (err) return;
      if (++count > LIMITS.zipEntries) { err = new Reject('J11', `.mxlの中のファイルが多すぎます（上限${LIMITS.zipEntries}）`); return; }
      const chunks = [];
      file.ondata = (e, chunk, final) => {
        if (err) return;
        if (e) { err = new Reject('J10', '.mxlの展開に失敗しました（ZIPが壊れています）'); return; }
        total += chunk.length;
        if (total > LIMITS.unzipBytes) { err = new Reject('J11', `.mxlの展開後のサイズが上限${kb(LIMITS.unzipBytes)}を超えます`); try { file.terminate(); } catch { } return; }
        chunks.push(chunk);
        if (final) files[file.name] = concat(chunks);
      };
      try { file.start(); } catch (e) { err = err || new Reject('J10', '.mxlの展開に失敗しました（対応外の圧縮方式）'); }
    });
    uz.register(fflate.UnzipInflate);
    try { uz.push(bytes, true); } catch (e) { if (!err) err = new Reject('J10', '.mxlの展開に失敗しました（ZIPが壊れています）'); }
    if (err) throw err;
    if (!count) throw new Reject('J10', '.mxlではありません（ZIPとして読めません）');
    return files;
  }

  function rootfilePath(files) {
    const c = files['META-INF/container.xml'];
    if (c) {
      const m = /<rootfile\b[^>]*\bfull-path\s*=\s*"([^"]+)"/.exec(decode(c));
      if (!m || !files[m[1]]) throw new Reject('J10', '.mxlの中に楽譜が見つかりません（container.xmlの指す先がありません）');
      return m[1];
    }
    const xmls = Object.keys(files).filter(n => !n.startsWith('META-INF/') && /\.(xml|musicxml)$/i.test(n));
    if (xmls.length !== 1) throw new Reject('J10', '.mxlの中に楽譜が見つかりません');
    return xmls[0];
  }

  function decode(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    return new TextDecoder('utf-8').decode(bytes);
  }

  // ---------- XML -> score ----------
  function readXml(text) {
    // Internal DTD subsets can define entities that expand exponentially. MusicXML never needs them.
    const doctype = /<!DOCTYPE[^\[>]*\[([\s\S]*?)\]\s*>/i.exec(text);
    if (/<!ENTITY/i.test(text) || doctype) throw new Reject('J12', '安全でない記述（DOCTYPE内の定義）が含まれています');
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    const perr = doc.getElementsByTagName('parsererror')[0];
    if (perr) {
      const line = /line\s*(\d+)/i.exec(perr.textContent);
      throw new Reject('J09', `ファイルが壊れています${line ? `（${line[1]}行目）` : ''}`);
    }
    const top = doc.documentElement;
    if (top.nodeName === 'score-timewise') throw new Reject('J08', 'score-timewise形式には対応していません（MusicXMLのpartwise形式で書き出してください）');
    if (top.nodeName !== 'score-partwise') throw new Reject('J08', `MusicXMLの楽譜ではありません（最上位が<${top.nodeName}>）`);
    const parts = kids(top, 'part');
    const scoreParts = kids(child(top, 'part-list'), 'score-part');
    if (parts.length !== 1 || scoreParts.length > 1) throw new Reject('J01', `パートが${Math.max(parts.length, scoreParts.length)}つあります。単旋律の1パートだけに対応しています`);
    if (!parts.length) throw new Reject('J09', 'パートがありません');

    const warn = new Warnings();
    warn.numberOf = bar => score.measures[bar - 1]?.number;
    const score = {
      title: txt(child(child(top, 'work'), 'work-title')) ?? txt(child(top, 'movement-title')) ?? '',
      partName: txt(child(scoreParts[0], 'part-name')) ?? '',
      measures: [], events: [], chords: [], slurs: []
    };
    if (child(top, 'identification')) {
      for (const c of kids(child(top, 'identification'), 'creator')) warn.add('作曲者などの曲情報', `creator(${c.getAttribute('type') || ''})`, 0);
    }
    const st = { divisions: null, time: null, key: null, clef: null, at: 0, nid: 0, voice: null, normalBars: 0,
      graces: [], slurOpen: {}, tupletOpen: null, tupletSeq: 0, lastMain: null, idOf: new WeakMap() };
    const measures = kids(parts[0], 'measure');
    if (!measures.length) throw new Reject('J09', '小節がありません');
    measures.forEach((m, i) => readMeasure(m, i, st, score, warn));
    if (st.graces.length) {
      warn.add('後打音', 'grace', score.measures.length);
      st.graces = [];
    }
    for (const [num, s] of Object.entries(st.slurOpen)) warn.add('終わりのないスラー', 'slur', s.bar);
    if (score.measures[0] && !score.measures[0].time) throw new Reject('J05', '拍子がありません');
    return { score, warnings: warn.list(), meta: { version: top.getAttribute('version') || '', software: softwareOf(top) } };
  }

  function softwareOf(top) {
    const enc = child(child(top, 'identification'), 'encoding');
    return enc ? kids(enc, 'software').map(txt).join(', ') : '';
  }

  function readMeasure(m, i, st, score, warn) {
    const label = m.getAttribute('number') || String(i + 1);
    const implicit = m.getAttribute('implicit') === 'yes';
    const meas = { number: label, implicit, at: st.at, len: 0, time: null, key: null, clef: null, barRight: null };
    score.measures.push(meas);
    const barNo = score.measures.length; // 1-based position for messages
    const where = `第${label}小節`;
    let pos = 0, sawNote = false;
    for (const el of elements(m)) {
      switch (el.nodeName) {
        case 'attributes': readAttributes(el, st, meas, pos, where, warn, barNo); break;
        case 'note': pos = readNote(el, st, score, meas, pos, where, warn, barNo); sawNote = true; break;
        case 'backup': throw new Reject('J02', `${where}に2つ目の声部があります（単旋律だけに対応しています）`);
        case 'forward': throw new Reject('J02', `${where}に声部の空白（forward）があります`);
        case 'harmony': readHarmony(el, st, score, pos, where, warn, barNo); break;
        case 'direction': readDirection(el, warn, barNo); break;
        case 'barline': readBarline(el, meas, warn, barNo); break;
        case 'sound': warn.add('再生用の指定（テンポなど）', 'sound', barNo); break;
        case 'print': break;
        case 'figured-bass': warn.add('数字付き低音', 'figured-bass', barNo); break;
        default: warn.add(`対応外の要素 <${el.nodeName}>`, el.nodeName, barNo);
      }
    }
    if (!st.time) throw new Reject('J05', '拍子がありません');
    const full = barLen(st.time);
    meas.len = pos;
    if (!sawNote) throw new Reject('J13', `${where}に音符も休符もありません`);
    if (i === 0 && implicit) {
      if (pos >= full) throw new Reject('J13', `弱起の${where}が拍子の長さ以上あります`);
      meas.pickup = true;
    } else {
      if (implicit) throw new Reject('J04', `${where}が途中の不完全小節です（弱起は曲頭の1小節だけ）`);
      if (pos !== full) throw new Reject('J13', `${where}の長さが拍子と合いません（${pos / TPQ}拍分、必要${full / TPQ}拍分）`);
      if (++st.normalBars > MAX_BARS) throw new Reject('J04', `通常小節が${MAX_BARS}を超えています（上限${MAX_BARS}）`);
    }
    st.at += pos;
  }

  function readAttributes(el, st, meas, pos, where, warn, barNo) {
    for (const a of elements(el)) {
      const name = a.nodeName;
      if (name === 'divisions') {
        const d = Number(txt(a));
        if (!Number.isInteger(d) || d <= 0) throw new Reject('J09', `${where}のdivisionsが不正です`);
        st.divisions = d;
      } else if (name === 'staves') {
        if (Number(txt(a)) > 1) throw new Reject('J01', '譜表が2段以上あります。1段の単旋律だけに対応しています');
      } else if (name === 'transpose') {
        throw new Reject('J07', 'B♭管などの移調楽器のパートです。実音（コンサートピッチ）のパートとして書き出してください');
      } else if (name === 'key') {
        if (pos) throw new Reject('J14', `${where}の途中で調号が変わっています（小節頭のみ対応）`);
        const fifths = child(a, 'fifths');
        if (!fifths) throw new Reject('J14', `${where}の調号は対応外の書き方です`);
        const key = { fifths: Number(txt(fifths)), mode: txt(child(a, 'mode')) ?? null };
        meas.key = key; st.key = key;
      } else if (name === 'time') {
        if (pos) throw new Reject('J14', `${where}の途中で拍子が変わっています（小節頭のみ対応）`);
        const beats = txt(child(a, 'beats')), type = txt(child(a, 'beat-type'));
        if (kids(a, 'beats').length !== 1 || !beats || !type || !/^\d+$/.test(beats)) throw new Reject('J05', `${where}の拍子（${beats ?? '?'}/${type ?? '?'}）は対応していません`);
        const meter = `${beats}/${type}`;
        if (!METERS.includes(meter)) throw new Reject('J05', `${meter}拍子は対応していません`);
        const time = { beats: Number(beats), beatType: Number(type), symbol: a.getAttribute('symbol') || null };
        meas.time = time; st.time = time;
      } else if (name === 'clef') {
        if (pos) throw new Reject('J14', `${where}の途中で音部記号が変わっています（小節頭のみ対応）`);
        const clef = { sign: txt(child(a, 'sign')), line: txt(child(a, 'line')) ?? null, octave: txt(child(a, 'clef-octave-change')) ?? null };
        if (clef.sign === 'percussion' || clef.sign === 'TAB') throw new Reject('J14', '打楽器・TAB譜には対応していません');
        meas.clef = clef; st.clef = clef;
      } else if (!LAYOUT.has(name) && name !== 'instruments') {
        warn.add(`対応外の要素 <${name}>`, name, barNo);
      }
    }
  }

  function ticks(dur, st, where) {
    if (!st.divisions) throw new Reject('J09', 'divisionsがありません');
    const t = dur * TPQ / st.divisions;
    if (!Number.isInteger(t) || t < 0) throw new Reject('J06', `${where}の音価を正確に扱えません（960 Tickで割り切れません）`);
    return t;
  }

  function readNote(el, st, score, meas, pos, where, warn, barNo) {
    if (child(el, 'chord')) throw new Reject('J03', `${where}に和音があります（単旋律だけに対応しています）`);
    if (child(el, 'cue')) throw new Reject('J14', `${where}にキュー音符があります`);
    if (child(el, 'unpitched')) throw new Reject('J14', `${where}に音高のない音符（打楽器）があります`);
    const voice = txt(child(el, 'voice')) ?? '1';
    if (st.voice === null) st.voice = voice;
    else if (voice !== st.voice) throw new Reject('J02', `${where}に2つ目の声部があります（単旋律だけに対応しています）`);
    const graceEl = child(el, 'grace');
    const id = 'n' + (++st.nid);
    const restEl = child(el, 'rest');
    const ev = { id };
    const p = child(el, 'pitch');
    if (restEl) {
      ev.rest = true;
      if (restEl.getAttribute('measure') === 'yes') ev.measureRest = true;
      if (child(restEl, 'display-step')) { /* vertical placement only: layout */ }
    } else if (p) {
      ev.pitch = { step: txt(child(p, 'step')), alter: Number(txt(child(p, 'alter')) ?? 0), octave: Number(txt(child(p, 'octave'))) };
      if (!/^[A-G]$/.test(ev.pitch.step) || !Number.isInteger(ev.pitch.octave)) throw new Reject('J09', `${where}の音高が読めません`);
      if (!Number.isInteger(ev.pitch.alter)) throw new Reject('J14', `${where}に微分音があります`);
    } else throw new Reject('J09', `${where}の音符に音高も休符もありません`);
    const type = txt(child(el, 'type'));
    if (type) ev.type = type;
    const dots = kids(el, 'dot').length;
    if (dots) ev.dots = dots;
    const acc = child(el, 'accidental');
    if (acc) {
      ev.acc = { value: txt(acc) };
      for (const k of ['parentheses', 'bracket', 'cautionary', 'editorial']) if (acc.getAttribute(k) === 'yes') ev.acc[k] = true;
    }
    const tie = {};
    for (const t of kids(el, 'tie')) tie[t.getAttribute('type')] = true;
    const notations = kids(el, 'notations');
    for (const n of notations) for (const t of kids(n, 'tied')) if (t.getAttribute('type') === 'start' || t.getAttribute('type') === 'stop') tie[t.getAttribute('type')] = true;
    if (tie.start || tie.stop) ev.tie = { start: !!tie.start, stop: !!tie.stop };

    // notations: slurs, articulations, tuplets; everything else is warned
    let tupStart = false, tupStop = false;
    for (const n of notations) for (const c of elements(n)) {
      switch (c.nodeName) {
        case 'tied': break;
        case 'slur': {
          const num = c.getAttribute('number') || '1', type = c.getAttribute('type');
          if (type === 'start') st.slurOpen[num] = { from: id, bar: barNo };
          else if (type === 'stop') {
            const s = st.slurOpen[num];
            if (s) { score.slurs.push({ from: s.from, to: id }); delete st.slurOpen[num]; }
            else warn.add('始まりのないスラー', 'slur', barNo);
          }
          break;
        }
        case 'tuplet': {
          if (c.getAttribute('type') === 'start') tupStart = true;
          if (c.getAttribute('type') === 'stop') tupStop = true;
          break;
        }
        case 'articulations':
          for (const a of elements(c)) {
            if (ARTIC.includes(a.nodeName)) (ev.artic ||= []).push(a.nodeName);
            else warn.add(`対応外の奏法記号 <${a.nodeName}>`, a.nodeName, barNo);
          }
          break;
        case 'fermata': warn.add('フェルマータ', 'fermata', barNo); break;
        case 'ornaments': for (const a of elements(c)) warn.add(`装飾記号 <${a.nodeName}>`, a.nodeName, barNo); break;
        case 'technical': for (const a of elements(c)) warn.add(`奏法の指示 <${a.nodeName}>`, a.nodeName, barNo); break;
        case 'dynamics': warn.add('強弱記号', 'dynamics', barNo); break;
        case 'arpeggiate': case 'non-arpeggiate': case 'glissando': case 'slide': case 'accidental-mark': case 'other-notation':
          warn.add(`対応外の記号 <${c.nodeName}>`, c.nodeName, barNo); break;
        default: if (!LAYOUT.has(c.nodeName)) warn.add(`対応外の記号 <${c.nodeName}>`, c.nodeName, barNo);
      }
    }
    for (const l of kids(el, 'lyric')) warn.add('歌詞', 'lyric', barNo);
    for (const c of elements(el)) {
      if (!['chord', 'grace', 'cue', 'pitch', 'rest', 'unpitched', 'duration', 'tie', 'voice', 'type', 'dot', 'accidental',
        'time-modification', 'stem', 'notehead', 'notehead-text', 'staff', 'beam', 'notations', 'lyric', 'instrument', 'play', 'listen', 'footnote', 'level'].includes(c.nodeName))
        warn.add(`対応外の要素 <${c.nodeName}>`, c.nodeName, barNo);
    }

    const tm = child(el, 'time-modification');
    if (graceEl) {
      if (ev.rest) throw new Reject('J14', `${where}に休符の装飾音があります`);
      if (tm) throw new Reject('J14', `${where}に連符の装飾音があります`);
      if (graceEl.getAttribute('slash') === 'yes') ev.slash = true;
      if (graceEl.getAttribute('make-time') || graceEl.getAttribute('steal-time-following') || graceEl.getAttribute('steal-time-previous')) { /* playback */ }
      st.graces.push(ev);
      return pos;
    }
    // tuplets: one level only, membership from time-modification, start/stop from notations
    if (tm) {
      const actual = Number(txt(child(tm, 'actual-notes'))), normal = Number(txt(child(tm, 'normal-notes')));
      if (!(actual > 0 && normal > 0)) throw new Reject('J09', `${where}の連符の比が読めません`);
      if (st.tupletOpen && tupStart) throw new Reject('J14', `${where}に入れ子の連符があります`);
      if (!st.tupletOpen) st.tupletOpen = { group: 't' + (++st.tupletSeq), actual, normal };
      const g = st.tupletOpen;
      if (g.actual !== actual || g.normal !== normal) throw new Reject('J14', `${where}に入れ子または比の異なる連符があります`);
      ev.tuplet = { actual, normal, group: g.group };
      const nt = txt(child(tm, 'normal-type'));
      if (nt) ev.tuplet.normalType = nt;
      if (tupStop) { st.tupletOpen = null; }
    } else if (st.tupletOpen) {
      st.tupletOpen = null; // MuseScore always marks stop; tolerate missing stop
    }
    const dur = child(el, 'duration');
    if (!dur) throw new Reject('J09', `${where}の音符に長さ（duration）がありません`);
    ev.at = st.at + pos;
    ev.len = ticks(Number(txt(dur)), st, where);
    if (ev.len === 0) throw new Reject('J09', `${where}に長さ0の音符があります`);
    if (st.graces.length) { if (ev.rest) throw new Reject('J14', `${where}で装飾音の後が休符です`); ev.graces = st.graces; st.graces = []; }
    score.events.push(ev);
    return pos + ev.len;
  }

  function readHarmony(el, st, score, pos, where, warn, barNo) {
    const r = child(el, 'root');
    if (!r) { warn.add('ルートのないコード表記（機能和声・ローマ数字など）', 'harmony', barNo); return; }
    const off = child(el, 'offset');
    const offT = off ? Number(txt(off)) * TPQ / st.divisions : 0;
    if (!Number.isInteger(offT)) throw new Reject('J06', `${where}のコードの位置を正確に扱えません（960 Tickで割り切れません）`);
    const at = st.at + pos + offT;
    const k = child(el, 'kind');
    const ch = {
      at,
      root: { step: txt(child(r, 'root-step')), alter: Number(txt(child(r, 'root-alter')) ?? 0) },
      kind: txt(k) ?? 'none'
    };
    const kattrs = {};
    for (const a of ['text', 'use-symbols', 'parentheses-degrees', 'stack-degrees', 'bracket-degrees']) if (k && k.hasAttribute(a)) kattrs[a] = k.getAttribute(a);
    if (Object.keys(kattrs).length) ch.kindAttrs = kattrs;
    const degrees = kids(el, 'degree').map(d => {
      const out = { value: Number(txt(child(d, 'degree-value'))), alter: Number(txt(child(d, 'degree-alter')) ?? 0), type: txt(child(d, 'degree-type')) };
      const dt = child(d, 'degree-type');
      if (dt && dt.hasAttribute('text')) out.typeText = dt.getAttribute('text');
      const dv = child(d, 'degree-value');
      if (dv && dv.hasAttribute('text')) out.valueText = dv.getAttribute('text');
      if (d.getAttribute('print-object') === 'no') out.hidden = true;
      return out;
    });
    if (degrees.length) ch.degrees = degrees;
    const b = child(el, 'bass');
    if (b) {
      ch.bass = { step: txt(child(b, 'bass-step')), alter: Number(txt(child(b, 'bass-alter')) ?? 0) };
      const sep = child(b, 'bass-separator');
      if (sep) ch.bass.separator = txt(sep);
    }
    if (el.getAttribute('print-object') === 'no') ch.hidden = true;
    if (!/^[A-G]$/.test(ch.root.step || '')) throw new Reject('J09', `${where}のコードの根音が読めません`);
    for (const c of elements(el)) if (!['root', 'kind', 'degree', 'bass', 'offset', 'staff', 'frame', 'inversion', 'footnote', 'level'].includes(c.nodeName))
      warn.add(`コードの対応外の要素 <${c.nodeName}>`, c.nodeName, barNo);
    if (child(el, 'frame')) warn.add('コードダイアグラム', 'frame', barNo);
    if (child(el, 'inversion')) warn.add('コードの転回指定', 'inversion', barNo);
    score.chords.push(ch);
  }

  function readDirection(el, warn, barNo) {
    for (const dt of kids(el, 'direction-type')) for (const c of elements(dt)) warn.add(DIRECTION_NAMES[c.nodeName] || `対応外の指示 <${c.nodeName}>`, c.nodeName, barNo);
    if (child(el, 'sound')) warn.add('再生用の指定（テンポなど）', 'sound', barNo);
  }

  function readBarline(el, meas, warn, barNo) {
    const loc = el.getAttribute('location') || 'right';
    for (const c of elements(el)) {
      if (c.nodeName === 'bar-style') {
        if (loc === 'right') meas.barRight = txt(c);
        else if (txt(c) !== 'regular') warn.add('小節頭の縦線', 'bar-style', barNo);
      } else if (c.nodeName === 'repeat') warn.add('反復記号', 'repeat', barNo);
      else if (c.nodeName === 'ending') warn.add('反復のカッコ', 'ending', barNo);
      else if (c.nodeName === 'fermata') warn.add('フェルマータ', 'fermata', barNo);
      else if (c.nodeName === 'segno' || c.nodeName === 'coda') warn.add(DIRECTION_NAMES[c.nodeName], c.nodeName, barNo);
      else warn.add(`小節線の対応外の要素 <${c.nodeName}>`, c.nodeName, barNo);
    }
  }

  class Warnings {
    constructor() { this.map = new Map(); }
    // bar: 1-based position of the measure in the file (0 = score header); numbers: the file's own measure numbers
    add(label, element, bar) {
      const k = label + '\u0000' + element;
      if (!this.map.has(k)) this.map.set(k, { label, element, bars: [], numbers: [], count: 0 });
      const w = this.map.get(k); w.count++;
      if (!w.bars.includes(bar)) { w.bars.push(bar); w.numbers.push(bar ? (this.numberOf?.(bar) ?? String(bar)) : null); }
    }
    list() {
      return [...this.map.values()].map(w => ({ ...w, message: `${w.label} ${w.count}個（${w.numbers.map(n => n === null ? '曲情報' : `第${n}小節`).join('・')}）を読み込みませんでした` }));
    }
  }

  // ---------- score -> XML ----------
  const TYPES = [['maxima', 30720], ['long', 15360], ['breve', 7680], ['whole', 3840], ['half', 1920], ['quarter', 960], ['eighth', 480], ['16th', 240], ['32nd', 120], ['64th', 60], ['128th', 30]];

  function writeXml(score) {
    const doc = document.implementation.createDocument(null, 'score-partwise', null);
    const top = doc.documentElement;
    top.setAttribute('version', '4.0');
    const E = (parent, name, text, attrs) => {
      const e = doc.createElement(name);
      if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, String(v));
      if (text !== undefined && text !== null) e.textContent = String(text);
      parent.appendChild(e); return e;
    };
    if (score.title) E(E(top, 'work'), 'work-title', score.title);
    const ident = E(top, 'identification');
    const enc = E(ident, 'encoding');
    E(enc, 'software', 'Jazz Phrase Lab POC-04');
    const pl = E(top, 'part-list');
    const sp = E(pl, 'score-part', null, { id: 'P1' });
    E(sp, 'part-name', score.partName || 'Melody');
    const part = E(top, 'part', null, { id: 'P1' });

    const byId = new Map();
    for (const ev of score.events) { byId.set(ev.id, ev); for (const g of ev.graces || []) byId.set(g.id, g); }
    const slurStart = new Map(), slurStop = new Map();
    score.slurs.forEach((s, i) => { push(slurStart, s.from, i); push(slurStop, s.to, i); });
    // slur numbers: reuse the lowest free number, like MuseScore
    const slurNum = new Map(); { const open = new Set(); const order = [];
      for (const ev of score.events) { for (const g of ev.graces || []) order.push(g.id); order.push(ev.id); }
      for (const id of order) {
        for (const i of slurStop.get(id) || []) { if (slurNum.has(i)) open.delete(slurNum.get(i)); }
        for (const i of slurStart.get(id) || []) { let n = 1; while (open.has(n)) n++; open.add(n); slurNum.set(i, n); }
      }
    }
    // A slur may start and stop on the same... not allowed; stops processed before starts above only matter for numbering.
    const groupMembers = new Map();
    for (const ev of score.events) if (ev.tuplet) push(groupMembers, ev.tuplet.group, ev.id);

    let evi = 0;
    score.measures.forEach((m, mi) => {
      const me = E(part, 'measure', null, { number: m.number, implicit: m.implicit ? 'yes' : null });
      if (mi === 0 || m.time || m.key || m.clef) {
        const at = E(me, 'attributes');
        if (mi === 0) E(at, 'divisions', TPQ);
        if (m.key) { const k = E(at, 'key'); E(k, 'fifths', m.key.fifths); if (m.key.mode) E(k, 'mode', m.key.mode); }
        if (m.time) { const t = E(at, 'time', null, { symbol: m.time.symbol }); E(t, 'beats', m.time.beats); E(t, 'beat-type', m.time.beatType); }
        if (m.clef) { const c = E(at, 'clef'); E(c, 'sign', m.clef.sign); if (m.clef.line) E(c, 'line', m.clef.line); if (m.clef.octave) E(c, 'clef-octave-change', m.clef.octave); }
      }
      const end = m.at + m.len;
      const evs = [];
      while (evi < score.events.length && score.events[evi].at < end) evs.push(score.events[evi++]);
      const chords = score.chords.filter(c => c.at >= m.at && c.at < end).sort((a, b) => a.at - b.at);
      let ci = 0;
      for (const ev of evs) {
        // harmonies that start inside this event go before it, with offset from its start
        while (ci < chords.length && chords[ci].at < ev.at + ev.len) { writeHarmony(E, me, chords[ci], chords[ci].at - ev.at); ci++; }
        for (const g of ev.graces || []) writeNote(E, me, g, true, slurStart, slurStop, slurNum, groupMembers);
        writeNote(E, me, ev, false, slurStart, slurStop, slurNum, groupMembers);
      }
      if (m.barRight) { const b = E(me, 'barline', null, { location: 'right' }); E(b, 'bar-style', m.barRight); }
    });
    const xml = new XMLSerializer().serializeToString(doc);
    return '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' +
      '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' + pretty(xml);
  }

  function writeHarmony(E, me, ch, offset) {
    const h = E(me, 'harmony', null, { 'print-object': ch.hidden ? 'no' : null });
    const r = E(h, 'root'); E(r, 'root-step', ch.root.step); if (ch.root.alter) E(r, 'root-alter', ch.root.alter);
    E(h, 'kind', ch.kind, ch.kindAttrs);
    if (ch.bass) { const b = E(h, 'bass'); if (ch.bass.separator !== undefined) E(b, 'bass-separator', ch.bass.separator); E(b, 'bass-step', ch.bass.step); if (ch.bass.alter) E(b, 'bass-alter', ch.bass.alter); }
    for (const d of ch.degrees || []) {
      const de = E(h, 'degree', null, { 'print-object': d.hidden ? 'no' : null });
      E(de, 'degree-value', d.value, { text: d.valueText }); E(de, 'degree-alter', d.alter); E(de, 'degree-type', d.type, { text: d.typeText });
    }
    if (offset) E(h, 'offset', offset);
  }

  function writeNote(E, me, ev, grace, slurStart, slurStop, slurNum, groupMembers) {
    const n = E(me, 'note');
    if (grace) E(n, 'grace', null, { slash: ev.slash ? 'yes' : null });
    if (ev.rest) E(n, 'rest', null, { measure: ev.measureRest ? 'yes' : null });
    else { const p = E(n, 'pitch'); E(p, 'step', ev.pitch.step); if (ev.pitch.alter) E(p, 'alter', ev.pitch.alter); E(p, 'octave', ev.pitch.octave); }
    if (!grace) E(n, 'duration', ev.len);
    if (ev.tie?.stop) E(n, 'tie', null, { type: 'stop' });
    if (ev.tie?.start) E(n, 'tie', null, { type: 'start' });
    E(n, 'voice', 1);
    if (ev.type) E(n, 'type', ev.type);
    else if (!ev.rest) E(n, 'type', typeFor(ev.len, ev.dots));
    for (let i = 0; i < (ev.dots || 0); i++) E(n, 'dot');
    if (ev.acc) E(n, 'accidental', ev.acc.value, { parentheses: ev.acc.parentheses ? 'yes' : null, bracket: ev.acc.bracket ? 'yes' : null, cautionary: ev.acc.cautionary ? 'yes' : null, editorial: ev.acc.editorial ? 'yes' : null });
    if (ev.tuplet) { const tm = E(n, 'time-modification'); E(tm, 'actual-notes', ev.tuplet.actual); E(tm, 'normal-notes', ev.tuplet.normal); if (ev.tuplet.normalType) E(tm, 'normal-type', ev.tuplet.normalType); }
    const nots = [];
    const N = () => nots[0] || (nots[0] = E(n, 'notations'));
    if (ev.tie?.stop) E(N(), 'tied', null, { type: 'stop' });
    if (ev.tie?.start) E(N(), 'tied', null, { type: 'start' });
    if (ev.tuplet) {
      const members = groupMembers.get(ev.tuplet.group);
      if (members[0] === ev.id) E(N(), 'tuplet', null, { type: 'start', bracket: 'yes' });
      if (members[members.length - 1] === ev.id) E(N(), 'tuplet', null, { type: 'stop' });
    }
    for (const i of slurStop.get(ev.id) || []) E(N(), 'slur', null, { type: 'stop', number: slurNum.get(i) });
    for (const i of slurStart.get(ev.id) || []) E(N(), 'slur', null, { type: 'start', number: slurNum.get(i) });
    if (ev.artic?.length) { const a = E(N(), 'articulations'); for (const x of ev.artic) E(a, x); }
  }

  function typeFor(len, dots) {
    const base = len / (2 - 1 / 2 ** (dots || 0));
    const t = TYPES.find(([, l]) => l === base);
    return t ? t[0] : 'quarter';
  }

  function toMxl(xml, name = 'score.musicxml') {
    const fflate = root.fflate;
    const enc = new TextEncoder();
    const container = `<?xml version="1.0" encoding="UTF-8"?>\n<container>\n  <rootfiles>\n    <rootfile full-path="${name}" media-type="application/vnd.recordare.musicxml+xml"/>\n  </rootfiles>\n</container>\n`;
    return fflate.zipSync({
      mimetype: [enc.encode('application/vnd.recordare.musicxml'), { level: 0 }],
      'META-INF/container.xml': enc.encode(container),
      [name]: enc.encode(xml)
    });
  }

  // ---------- helpers ----------
  function pretty(xml) {
    // indent element-only content; keeps text nodes intact
    let out = '', depth = 0;
    const tokens = xml.replace(/>\s*</g, '><').split(/(?=<)|(?<=>)/);
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (!t) continue;
      if (t.startsWith('</')) { depth--; if (out.endsWith('>')) out += '\n' + '  '.repeat(depth); out += t; }
      else if (t.startsWith('<')) { if (out) out += '\n' + '  '.repeat(depth); out += t; if (!t.endsWith('/>') && !t.startsWith('<?') && !t.startsWith('<!')) depth++; }
      else out += t;
    }
    return out.replace(/>\n\s*([^<\n]+)\n\s*<\//g, '>$1</') + '\n';
  }
  function barLen(time) { return time.beats * 4 * TPQ / time.beatType; }
  function elements(el) { return el ? [...el.childNodes].filter(n => n.nodeType === 1) : []; }
  function kids(el, name) { return elements(el).filter(n => n.nodeName === name); }
  function child(el, name) { return el ? elements(el).find(n => n.nodeName === name) || null : null; }
  function txt(el) { return el ? el.textContent.trim() : null; }
  function push(map, k, v) { if (!map.has(k)) map.set(k, []); map.get(k).push(v); }
  function concat(chunks) { const n = chunks.reduce((s, c) => s + c.length, 0), out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out; }
  function kb(n) { return n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`; }
  function now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

  // unzip, rootfilePath and decode are exported for POC-05 (reading transposing-instrument parts); no change in behaviour.
  const api = { TPQ, LIMITS, METERS, Reject, readFile, readXml, writeXml, toMxl, unzip, rootfilePath, decode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PocMusicXML = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
