// Run: node --test poc-03/test/model.test.js  (Node 20+; no packages needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../model.js');

const view = s => s.notes.map(n => [n.pitch, n.at, n.len]);
const ok = s => assert.deepEqual(M.validate(s), []);
const quarters = (pitches, meters) => M.create({ meters, notes: pitches.map(p => [p, 960]) });

test('M01 overwrite into an empty bar leaves the remainder as rest', () => {
  const s = M.create({ meters: ['4/4'] });
  const { score } = M.overwrite(s, 960, 480, 'E5');
  assert.deepEqual(view(score), [['R', 0, 960], ['E5', 960, 480], ['R', 1440, 2400]]); ok(score);
});

test('M02 a note crossing the barline stays one event (renderer ties the fragments)', () => {
  const { score, id } = M.overwrite(M.create({ meters: ['4/4', '4/4'] }), 2880, 1920, 'B3');
  const n = score.notes.find(x => x.id === id);
  assert.deepEqual([n.at, n.len], [2880, 1920]); ok(score);
});

test('M03 overwriting inside a long note shortens it and rests the remainder', () => {
  const s = M.create({ meters: ['4/4'], notes: [['C4', 1920]] });
  const { score } = M.overwrite(s, 480, 480, 'D4');
  assert.deepEqual(view(score), [['C4', 0, 480], ['D4', 480, 480], ['R', 960, 2880]]); ok(score);
});

test('M04 overwrite past the end appends bars; past 16 bars it is refused', () => {
  const s = M.create({ meters: ['4/4'] });
  const { score } = M.overwrite(s, 3360, 960, 'G4');
  assert.equal(score.meters.length, 2); ok(score);
  const full = M.create({ meters: Array(16).fill('4/4') });
  assert.throws(() => M.overwrite(full, 61440 - 480, 960, 'G4'), e => e.code === 'limit');
});

test('M05 insert shifts later music and re-bars it; trailing rest absorbs the growth', () => {
  const s = quarters(['C4', 'D4', 'E4', 'F4'], ['4/4', '4/4']);
  const { score } = M.insert(s, 960, 480, 'G4');
  assert.deepEqual(view(score), [['C4', 0, 960], ['G4', 960, 480], ['D4', 1440, 960], ['E4', 2400, 960], ['F4', 3360, 960], ['R', 4320, 3360]]);
  assert.equal(score.meters.length, 2); ok(score);
});

test('M06 insert into a full phrase adds a bar', () => {
  const s = quarters(['C4', 'D4', 'E4', 'F4'], ['4/4']);
  const { score } = M.insert(s, 0, 960, 'B3');
  assert.equal(score.meters.length, 2);
  assert.deepEqual(view(score).at(-2), ['F4', 3840, 960]); ok(score);
});

test('M07 insert into a full 16-bar phrase is refused and the original is untouched', () => {
  const s = quarters(Array(64).fill('C4'), Array(16).fill('4/4'));
  const before = JSON.stringify(s);
  assert.throws(() => M.insert(s, 0, 480, 'D4'), e => e.code === 'limit');
  assert.equal(JSON.stringify(s), before);
});

test('M08 insert only at an onset', () => {
  const s = quarters(['C4'], ['4/4']);
  assert.throws(() => M.insert(s, 480, 480, 'D4'), e => e.code === 'position');
});

test('M09 delete: overwrite mode rests the note, insert mode closes the gap', () => {
  const s = quarters(['C4', 'D4', 'E4', 'F4', 'G4'], ['4/4', '4/4']);
  const d = s.notes[1].id;
  const a = M.remove(s, d, 'overwrite').score;
  assert.deepEqual(view(a).slice(0, 3), [['C4', 0, 960], ['R', 960, 960], ['E4', 1920, 960]]); ok(a);
  const b = M.remove(s, d, 'insert').score;
  assert.deepEqual(view(b), [['C4', 0, 960], ['E4', 960, 960], ['F4', 1920, 960], ['G4', 2880, 960], ['R', 3840, 3840]]); ok(b);
});

test('M10 insert-mode delete drops bars that became empty, never below the original count', () => {
  const s = quarters(['C4', 'D4', 'E4', 'F4', 'G4'], ['4/4']); // 2 bars after creation
  const grown = M.insert(s, 0, 960, 'A4').score; // now 6 quarters -> still 2 bars
  assert.equal(grown.meters.length, 2);
  const shrunk = M.remove(grown, grown.notes[0].id, 'insert').score;
  assert.equal(shrunk.meters.length, 2); ok(shrunk);
});

test('M11 setLength keeps the id; overwrite longer eats the next note, shorter leaves rest', () => {
  const s = quarters(['C4', 'D4', 'E4', 'F4'], ['4/4']);
  const id = s.notes[0].id;
  const longer = M.setLength(s, id, 1920).score;
  assert.deepEqual(view(longer), [['C4', 0, 1920], ['E4', 1920, 960], ['F4', 2880, 960]]);
  assert.equal(longer.notes[0].id, id); ok(longer);
  const shorter = M.setLength(s, id, 480).score;
  assert.deepEqual(view(shorter).slice(0, 3), [['C4', 0, 480], ['R', 480, 480], ['D4', 960, 960]]); ok(shorter);
  const ins = M.setLength(s, id, 1440, 'insert').score;
  assert.deepEqual(view(ins).slice(0, 2), [['C4', 0, 1440], ['D4', 1440, 960]]); assert.equal(ins.meters.length, 2); ok(ins);
});

test('M12 add/delete bars', () => {
  let s = M.create({ meters: Array(15).fill('4/4') });
  s = M.addBar(s).score; assert.equal(s.meters.length, 16);
  assert.throws(() => M.addBar(s), e => e.code === 'limit');
  const t = M.overwrite(M.create({ meters: ['4/4', '3/4', '4/4'] }), 2880, 3840, 'C5').score; // crosses bar 2 completely
  const d = M.deleteBar(t, 1).score;
  assert.deepEqual(d.meters, ['4/4', '4/4']);
  assert.deepEqual(view(d).find(x => x[0] === 'C5'), ['C5', 2880, 960]); ok(d);
});

test('M13 staff steps map to pitches for both clefs', () => {
  assert.equal(M.pitchForStep('treble', 0), 'F5');
  assert.equal(M.pitchForStep('treble', 8), 'E4');
  assert.equal(M.pitchForStep('treble', 10), 'C4');
  assert.equal(M.pitchForStep('treble', -6), 'E6');
  assert.equal(M.pitchForStep('treble', 15), 'E3');
  assert.equal(M.pitchForStep('bass', 0), 'A3');
  assert.equal(M.pitchForStep('bass', 8), 'G2');
  assert.equal(M.pitchForStep('treble', 4, '#'), 'B#4');
  for (let step = -7; step <= 15; step++) assert.equal(M.stepForPitch('treble', M.pitchForStep('treble', step, 'b')), step);
});

test('M14 edits never mutate their input (Undo relies on this)', () => {
  const s = quarters(['C4', 'D4'], ['4/4', '4/4']);
  const before = JSON.stringify(s);
  M.overwrite(s, 0, 1920, 'E4'); M.insert(s, 0, 480, 'E4'); M.remove(s, s.notes[0].id, 'insert');
  M.setLength(s, s.notes[0].id, 3840, 'insert'); M.deleteBar(s, 0); M.addBar(s); M.setPitch(s, s.notes[0].id, 'G4');
  assert.equal(JSON.stringify(s), before);
});

test('M15 500 random edits keep the score valid', () => {
  let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const lens = [3840, 1920, 1440, 960, 720, 480, 240, 120], pitches = ['C4', 'E5', 'A3', 'G#4', 'Bb5', 'R'];
  let s = M.create({ meters: ['4/4', '3/4', '7/8', '4/4'] }), refused = 0;
  for (let i = 0; i < 500; i++) {
    const op = rnd(6), n = s.notes[rnd(s.notes.length)], len = lens[rnd(lens.length)], p = pitches[rnd(pitches.length)];
    try {
      if (op === 0) s = M.overwrite(s, Math.floor(rnd(M.total(s)) / 120) * 120, len, p).score;
      else if (op === 1) s = M.insert(s, n.at, len, p).score;
      else if (op === 2) s = M.remove(s, n.id, rnd(2) ? 'insert' : 'overwrite').score;
      else if (op === 3) s = M.setLength(s, n.id, len, rnd(2) ? 'insert' : 'overwrite').score;
      else if (op === 4) s = rnd(2) ? M.addBar(s).score : M.deleteBar(s, rnd(s.meters.length)).score;
      else s = M.setPitch(s, n.id, p).score;
    } catch (e) { if (!(e instanceof M.EditError)) throw e; refused++; }
    assert.deepEqual(M.validate(s), [], 'after op ' + i);
  }
  assert.ok(refused < 500);
});

test('M16 semitone steps for the up/down buttons', () => {
  const up = ['C4'], down = ['C5'];
  for (let i = 0; i < 12; i++) { up.push(M.semitone(up.at(-1), 1)); down.push(M.semitone(down.at(-1), -1)); }
  assert.deepEqual(up, ['C4', 'C#4', 'D4', 'D#4', 'E4', 'F4', 'F#4', 'G4', 'G#4', 'A4', 'A#4', 'B4', 'C5']);
  assert.deepEqual(down, ['C5', 'B4', 'Bb4', 'A4', 'Ab4', 'G4', 'Gb4', 'F4', 'E4', 'Eb4', 'D4', 'Db4', 'C4']);
  for (const p of up) assert.equal(M.midi(M.semitone(p, 1)), M.midi(p) + 1);
  assert.equal(M.semitone('Bb4', 1), 'B4'); assert.equal(M.semitone('C#4', -1), 'C4'); assert.equal(M.semitone('Fn4', 1), 'F#4');
});
