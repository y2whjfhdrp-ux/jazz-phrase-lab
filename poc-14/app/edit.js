// POC-14 editing prototype (spec §3, design doc §4.3). Works in the browser (window.PocEdit, after
// poc-03 model.js and poc-05 transpose.js) and in Node (require).
//
// The score (POC-04 form) keeps notes as written: a note that crosses a barline is two events tied.
// POC-03's editing rules work on "sounding" notes (one note = one event, may cross barlines).
// So an edit runs in three steps:
//   ① toSounding : join tied fragments into one sounding note (its id = the first fragment's id)
//   ② POC-03     : overwrite / insert / remove / setPitch / addBar on the sounding notes (model.js, unchanged)
//   ③ rebuild    : only bars whose sounding content changed are written again (split at barlines and beats,
//                  tied); every other bar keeps its original events untouched (ids, dots, tuplets, accidentals).
// Anything the prototype cannot write (part of a tuplet, a length that is not a plain note value) is refused
// with EditError and the score given in is never changed.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('../../poc-03/model.js') : root.JPLModel;
  const T = isNode ? require('../../poc-05/transpose.js') : root.PocTranspose;

  const TPQ = 960;
  const BASE = { whole: 3840, half: 1920, quarter: 960, eighth: 480, '16th': 240, '32nd': 120 };
  const TYPES = Object.keys(BASE);
  // plain note values we may write: [ticks, type, dots], longest first
  const PLAIN = [];
  for (const t of TYPES) { PLAIN.push([BASE[t], t, 0]); if (t !== '32nd') PLAIN.push([BASE[t] * 1.5, t, 1]); }
  PLAIN.sort((a, b) => b[0] - a[0]);
  const PLAIN_LEN = new Map(PLAIN.map(p => [p[0], p]));

  class EditError extends Error { constructor(code, message) { super(message); this.code = code; } }

  const ACC = { '-2': 'bb', '-1': 'b', 0: '', 1: '#', 2: '##' };
  const token = p => p ? p.step + ACC[p.alter || 0] + p.octave : 'R';
  function fromToken(s) {
    const m = /^([A-G])(##|#|bb|b|n)?(-?\d+)$/.exec(s);
    if (!m) throw new EditError('pitch', '音名が読めません: ' + s);
    return { step: m[1], alter: { '##': 2, '#': 1, bb: -2, b: -1, n: 0 }[m[2]] || 0, octave: Number(m[3]) };
  }
  const meterOf = t => `${t.beats}/${t.beatType}`;
  const barLen = t => t.beats * 4 * TPQ / t.beatType;
  function beatOf(t) {               // same beat units as POC-06 (timeline.js beatTicks)
    const k = meterOf(t);
    if (k === '2/2') return 2 * TPQ;
    if (k === '6/8' || k === '9/8' || k === '12/8') return 1.5 * TPQ;
    if (k === '7/8') return TPQ / 2;
    return TPQ * 4 / t.beatType;
  }
  const clone = x => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));

  // measure list with the time signature in force
  function barsOf(score) {
    let time = null;
    return score.measures.map((m, i) => { time = m.time || time; return { i, at: m.at, len: m.len, end: m.at + m.len, time }; });
  }
  function pickupOf(score) {
    const b = barsOf(score)[0];
    return b && b.len !== barLen(b.time) ? b.len : 0;
  }

  // ---------- ① score -> sounding notes ----------
  function toSounding(score) {
    const notes = [], owner = new Map();   // fragment id -> sounding id
    let open = null;
    for (const e of score.events) {
      if (open && e.pitch && e.tie && e.tie.stop && T.midi(open.pitchObj) === T.midi(e.pitch) && open.at + open.len === e.at) {
        open.len += e.len; open.frags.push(e.id); owner.set(e.id, open.id);
      } else {
        open = { id: e.id, pitch: token(e.pitch), pitchObj: e.pitch || null, at: e.at, len: e.len, frags: [e.id] };
        notes.push(open); owner.set(e.id, e.id);
      }
      if (!(e.pitch && e.tie && e.tie.start)) open = null;
    }
    return { notes, owner };
  }
  function toModel(score) {
    const bars = barsOf(score);
    const { notes, owner } = toSounding(score);
    let max = 0;
    for (const e of allIds(score)) { const m = /^e(\d+)$/.exec(e); if (m) max = Math.max(max, Number(m[1])); }
    return {
      model: { meters: bars.map(b => meterOf(b.time)), clef: 'treble', pickup: pickupOf(score),
        notes: notes.map(n => ({ id: n.id, pitch: n.pitch, at: n.at, len: n.len })), nextId: max + 1 },
      owner, sounding: notes
    };
  }
  function allIds(score) {
    const out = [];
    for (const e of score.events) { out.push(e.id); for (const g of e.graces || []) out.push(g.id); }
    return out;
  }

  // per-bar description of the sounding content, used to find the bars an edit changed
  function barSig(notes, bar) {
    const parts = [];
    for (const n of notes) {
      const s = Math.max(n.at, bar.at), e = Math.min(n.at + n.len, bar.end);
      if (e <= s) continue;
      const rest = n.pitch === 'R';
      const last = parts.at(-1);
      if (rest && last && last.rest && last.e === s) { last.e = e; continue; }   // POC-03 merges rests
      parts.push({ s, e, rest, p: n.pitch, id: rest ? null : n.id, from: !rest && n.at < bar.at, into: !rest && n.at + n.len > bar.end });
    }
    return JSON.stringify(parts);
  }

  // ---------- ③ rebuild ----------
  function plainPieces(s, e, bar) {
    // split [s, e) at beats until every piece is a plain note value
    const out = [];
    const beat = beatOf(bar.time);
    const origin = bar.end - barLen(bar.time);           // a pickup counts its beats back from the barline
    let p = s;
    while (p < e) {
      const rel = p - origin;
      const onBeat = rel % beat === 0;
      const nextBeat = origin + (Math.floor(rel / beat) + 1) * beat;
      const whole = e - p;
      if (onBeat && PLAIN_LEN.has(whole) && ((e - origin) % beat === 0 || whole < beat)) { out.push([p, whole]); break; }
      let lim = Math.min(e, nextBeat) - p;                // off the beat: up to the next beat
      if (onBeat) {                                        // on the beat: whole beats if possible
        const lastBeat = e - ((e - origin) % beat);
        if (lastBeat > p) lim = lastBeat - p;
      }
      const piece = PLAIN.find(x => x[0] <= lim && x[0] <= whole);
      if (!piece) throw new EditError('value', `書けない長さになります（${whole} Tick。連符をずらす・一部だけ変える編集はこの試作では未対応）`);
      out.push([p, piece[0]]); p += piece[0];
    }
    return out;
  }

  function rebuild(orig, before, after, model, opts = {}) {
    const bars = barsOf(orig);
    // bars added by the edit (POC-03 appends bars copying the last meter) / removed
    const newBars = M.bars(model).map((b, i) => {
      const old = bars[i];
      if (old && old.at === b.start && old.end === b.end) return old;
      const [beats, beatType] = b.meter.split('/').map(Number);
      return { i, at: b.start, len: b.end - b.start, end: b.end, time: { beats, beatType, symbol: null }, added: !old };
    });
    if (newBars.some((b, i) => bars[i] && !b.added && b !== bars[i])) throw new EditError('bars', '小節の位置が変わる編集は未対応です');
    const byId = new Map();
    for (const e of orig.events) byId.set(e.id, e);
    const origSounding = new Map(before.map(n => [n.id, n]));
    const changed = new Set();
    newBars.forEach((b, i) => { if (b.added || !bars[i] || barSig(before, b) !== barSig(after, b) || (opts.mut && opts.mut.has('rebuildAll'))) changed.add(i); });

    const events = [];
    const pieceOf = new Map();          // sounding id -> [events]
    // ids written in bars we keep as they are must not be given to anything else
    const reserved = new Set();
    newBars.forEach((b, i) => { if (!changed.has(i)) for (const e of orig.events) if (e.at >= b.at && e.at < b.end) { reserved.add(e.id); for (const g of e.graces || []) reserved.add(g.id); } });
    const usedIds = new Set(reserved), reusedGroups = new Map();
    let nextId = model.nextId;
    const fresh = () => { let id; do { id = 'e' + (nextId++); } while (usedIds.has(id) || byId.has(id)); return id; };
    function tileRests(s, e) {
      const out = []; let p = s;
      while (p < e) {
        const x = orig.events.find(q => q.at === p && q.at + q.len <= e);
        if (!x) return null;
        const ev = { id: null, at: x.at, len: x.len, type: x.type, rest: true };
        if (x.dots) ev.dots = x.dots;
        if (x.tuplet) ev.tuplet = clone(x.tuplet);
        out.push(ev); p += x.len;
      }
      for (const ev of out) if (ev.tuplet) reusedGroups.set(ev.tuplet.group, (reusedGroups.get(ev.tuplet.group) || 0) + 1);
      return out;
    }
    newBars.forEach((b, i) => {
      if (!changed.has(i)) {
        for (const e of orig.events) if (e.at >= b.at && e.at < b.end) {
          const c = clone(e); events.push(c); usedIds.add(c.id);
          const sid = before.find(n => n.frags.includes(e.id)).id;
          if (!pieceOf.has(sid)) pieceOf.set(sid, []); pieceOf.get(sid).push(c);
        }
        return;
      }
      for (const n of after) {
        const s = Math.max(n.at, b.at), e = Math.min(n.at + n.len, b.end);
        if (e <= s) continue;
        const o = origSounding.get(n.id);
        // reuse the original event written at exactly this place for the same sounding note
        // (a pitch change keeps the written form: dots, tuplet, graces; the pitch and accidental are set again below)
        const same = o && (o.pitch === 'R') === (n.pitch === 'R') ? o.frags.map(f => byId.get(f)).find(x => x.at === s && x.at + x.len === e) : null;
        let made;
        if (same && !usedIds.has(same.id) && !(opts.mut && opts.mut.has('rebuildAll'))) {
          made = [clone(same)];
          if (same.tuplet) reusedGroups.set(same.tuplet.group, (reusedGroups.get(same.tuplet.group) || 0) + 1);
        } else if (n.pitch === 'R' && (made = tileRests(s, e))) {
          // a rest keeps the rhythm written there before (so a note of a tuplet can become a rest)
        } else {
          made = plainPieces(s, e, b).map(([at, len]) => {
            const [, type, dots] = PLAIN_LEN.get(len);
            const ev = { id: null, at, len, type };
            if (dots) ev.dots = dots;
            if (n.pitch === 'R') ev.rest = true; else ev.pitch = fromToken(n.pitch);
            return ev;
          });
        }
        for (const ev of made) {
          if (!ev.id || usedIds.has(ev.id)) {
            // the first piece of a note keeps the note's id (an old note keeps its own id; a new one gets POC-03's)
            const first = !pieceOf.has(n.id) && made.indexOf(ev) === 0;
            const mine = o || !byId.has(n.id);
            ev.id = first && mine && !usedIds.has(n.id) ? n.id : fresh();
          }
          usedIds.add(ev.id); events.push(ev);
          if (!pieceOf.has(n.id)) pieceOf.set(n.id, []); pieceOf.get(n.id).push(ev);
        }
      }
    });
    // tuplets: a group survives only whole
    const groupSize = new Map();
    for (const e of orig.events) if (e.tuplet) groupSize.set(e.tuplet.group, (groupSize.get(e.tuplet.group) || 0) + 1);
    for (const [g, n] of reusedGroups) {
      const kept = events.filter(e => e.tuplet && e.tuplet.group === g).length;
      if (kept !== groupSize.get(g)) throw new EditError('tuplet', '連符の一部だけを変える編集は未対応です');
    }
    for (const e of events) if (e.tuplet && !groupSize.has(e.tuplet.group)) delete e.tuplet;
    // the first piece of a sounding note keeps the note-level marks (grace notes, articulations)
    const firstOrig = new Map(before.map(n => [n.id, byId.get(n.frags[0])]));
    for (const [sid, pieces] of pieceOf) {
      const src = firstOrig.get(sid), note = after.find(n => n.id === sid);
      if (!note || note.pitch === 'R') {                                // became a rest: rests carry no marks
        for (const p of pieces) { delete p.graces; delete p.artic; delete p.tie; delete p.acc; delete p.pitch; p.rest = true; }
        continue;
      }
      pieces.forEach((p, k) => {
        if (k === 0 && src && src.pitch && !p.graces && src.graces) p.graces = clone(src.graces);
        if (k === 0 && src && src.pitch && !p.artic && src.artic) p.artic = clone(src.artic);
        if (k > 0) { delete p.graces; }
        const start = k < pieces.length - 1, stop = k > 0;
        if ((start || stop) && !(opts.mut && opts.mut.has('dropTies'))) p.tie = { start, stop }; else delete p.tie;
        p.pitch = fromToken(note.pitch); delete p.rest;
      });
    }
    events.sort((a, b) => a.at - b.at);
    const measures = newBars.map((b, i) => {
      if (!b.added) return clone(orig.measures[i]);
      return { number: String(Number(orig.measures.at(-1).number || orig.measures.length) + (i - orig.measures.length + 1)), implicit: false,
        at: b.at, len: b.len, time: null, key: null, clef: null, barRight: null };
    });
    if (measures.length > orig.measures.length) {               // the final barline moves to the new last bar
      const fin = orig.measures.at(-1).barRight;
      measures[orig.measures.length - 1].barRight = null; measures.at(-1).barRight = fin;
    }
    const out = { ...clone(orig), measures, events };
    // accidentals as written: recompute in the edited bars only (POC-05 rules), keep them elsewhere
    const resp = clone(out); T.respellAccidentals(resp, orig);
    const respBy = new Map(); for (const e of resp.events) { respBy.set(e.id, e); for (const g of e.graces || []) respBy.set(g.id, g); }
    for (const e of out.events) {
      if (!changed.has(barIndex(newBars, e.at))) continue;
      const r = respBy.get(e.id);
      if (r && r.acc) e.acc = r.acc; else delete e.acc;
      for (const g of e.graces || []) { const rg = respBy.get(g.id); if (rg && rg.acc) g.acc = rg.acc; else delete g.acc; }
    }
    // slurs follow their notes; a slur whose note is gone is dropped and reported
    const idsNow = new Set(allIds(out)), dropped = [];
    const ownerNow = new Map(); for (const [sid, ps] of pieceOf) for (const p of ps) ownerNow.set(p.id, sid);
    out.slurs = (orig.slurs || []).map(sl => {
      const fix = (id, last) => {
        if (idsNow.has(id)) return id;
        const sid = before.find(n => n.frags.includes(id));
        const ps = sid && pieceOf.get(sid.id);
        return ps && ps.length && ps[0].pitch ? (last ? ps.at(-1).id : ps[0].id) : null;
      };
      const from = fix(sl.from, false), to = fix(sl.to, true);
      if (!from || !to) { dropped.push(sl); return null; }
      const at = id => { for (const e of out.events) { if (e.id === id) return e.at; for (const g of e.graces || []) if (g.id === id) return e.at - 1; } return -1; };
      if (at(from) >= at(to)) { dropped.push(sl); return null; }
      return { ...sl, from, to };
    }).filter(Boolean);
    return { score: out, changedBars: [...changed].sort((a, b) => a - b), droppedSlurs: dropped };
  }
  function barIndex(bars, at) { let k = 0; bars.forEach((b, i) => { if (b.at <= at) k = i; }); return k; }

  // ---------- commands ----------
  // cmd: {op:'overwrite'|'insert', at, len, pitch:{step,alter,octave}|null} | {op:'remove', id, mode} |
  //      {op:'setPitch', id, pitch} | {op:'addBar'}
  // ids may name any written fragment of a sounding note.
  function apply(score, cmd, opts = {}) {
    const { model, owner, sounding } = toModel(score);
    let r;
    try {
      const sid = cmd.id ? owner.get(cmd.id) : null;
      if (cmd.id && !sid) throw new EditError('missing', '対象がありません');
      switch (cmd.op) {
        case 'overwrite': r = M.overwrite(model, cmd.at, cmd.len, token(cmd.pitch)); break;
        case 'insert': r = M.insert(model, cmd.at, cmd.len, token(cmd.pitch)); break;
        case 'remove': r = M.remove(model, sid, cmd.mode || 'overwrite'); break;
        case 'setPitch': r = M.setPitch(model, sid, token(cmd.pitch)); break;
        case 'addBar': r = M.addBar(model); break;
        default: throw new EditError('op', '知らない操作です: ' + cmd.op);
      }
    } catch (e) {
      if (e instanceof M.EditError) throw new EditError(e.code, e.message);
      throw e;
    }
    const after = r.score.notes.map(n => ({ ...n }));
    const res = rebuild(score, sounding, after, r.score, opts);
    const errs = check(res.score);
    if (errs.length) throw new EditError('check', '編集後の楽譜が不正です: ' + errs.slice(0, 3).join(' / '));
    return { ...res, id: r.id || null };
  }

  // ---------- C4: the written score is well formed ----------
  function lenOf(e) {
    let l = BASE[e.type];
    if (e.dots === 1) l *= 1.5; else if (e.dots === 2) l *= 1.75;
    if (e.tuplet) l = l * e.tuplet.normal / e.tuplet.actual;
    return l;
  }
  function check(score) {
    const errs = [], ids = new Set();
    const bars = barsOf(score);
    let at = 0;
    bars.forEach((b, i) => { if (b.at !== at) errs.push(`小節${i + 1}の開始位置`); at = b.end; if (i > 0 && b.len !== barLen(b.time)) errs.push(`小節${i + 1}の長さ`); });
    const normal = bars.length - (pickupOf(score) ? 1 : 0);
    if (normal > M.MAX_BARS) errs.push('通常小節が16を超える');
    let t = 0;
    score.events.forEach((e, k) => {
      if (e.at !== t) errs.push(`${e.id}の位置（${e.at}、期待${t}）`);
      t = e.at + e.len;
      if (lenOf(e) !== e.len) errs.push(`${e.id}の音価と長さが合わない`);
      const b = bars.find(x => x.at <= e.at && e.at < x.end);
      if (!b || e.at + e.len > b.end) errs.push(`${e.id}が小節線をまたぐ`);
      for (const id of [e.id, ...(e.graces || []).map(g => g.id)]) { if (ids.has(id)) errs.push(`IDの重複 ${id}`); ids.add(id); }
      if (e.tie && e.tie.start) {
        const n = score.events[k + 1];
        if (!n || !n.pitch || !e.pitch || T.midi(n.pitch) !== T.midi(e.pitch) || !(n.tie && n.tie.stop)) errs.push(`${e.id}のタイの相手`);
      }
      if (e.tie && e.tie.stop) {
        const p = score.events[k - 1];
        if (!p || !(p.tie && p.tie.start)) errs.push(`${e.id}のタイの始まり`);
      }
      if (e.rest && (e.tie || e.graces)) errs.push(`${e.id}は休符なのにタイ・前打音を持つ`);
    });
    if (bars.length && t !== bars.at(-1).end) errs.push('最後の小節が埋まっていない');
    for (const s of score.slurs || []) if (!ids.has(s.from) || !ids.has(s.to)) errs.push('スラーの相手がない');
    return errs;
  }

  const api = { apply, check, toSounding, toModel, plainPieces, barsOf, token, fromToken, EditError, PLAIN };
  if (isNode) module.exports = api; else root.PocEdit = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
