// Generates the hand-made fixtures Y01–Y11 into poc-04/fixtures/generated/ and a manifest.
// The valid ones (Y09*) imitate MuseScore 4 output (same element order, divisions chosen per piece)
// so the converter can be exercised before the real MuseScore files arrive (spec §5.2).
// Usage: node poc-04/test/make-fixtures.mjs
import { createRequire } from 'node:module';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fflate = require(join(root, 'vendor', 'fflate.js'));
const out = join(root, 'fixtures', 'generated');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const enc = new TextEncoder();
const manifest = [];

// ---------- tiny MusicXML builder ----------
const TYPE = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd' };
const ALT = { '#': 1, '##': 2, 'b': -1, 'bb': -2, '': 0 };
// note('C#4', 8, {dots, tie:'start'|'stop'|'both', acc, tup:[3,2,'start'|'stop'|null], artic:[], slur:[['start',1]], grace, slash})
function note(p, t, o = {}, div) {
  const dotsF = o.dots ? 2 - 1 / 2 ** o.dots : 1;
  let dur = div * 4 / t * dotsF;
  if (o.tup) dur = dur * o.tup[1] / o.tup[0];
  if (!o.grace && !Number.isInteger(dur) && !o.rawDur) throw Error(`bad dur ${p} ${t} div=${div}`);
  if (o.rawDur) dur = o.rawDur;
  let x = '      <note>\n';
  if (o.grace) x += `        <grace${o.slash ? ' slash="yes"' : ''}/>\n`;
  if (o.chord) x += '        <chord/>\n';
  if (p === 'R') x += o.measure ? '        <rest measure="yes"/>\n' : '        <rest/>\n';
  else {
    const m = /^([A-G])(#{1,2}|b{1,2})?(\d)$/.exec(p);
    x += `        <pitch>\n          <step>${m[1]}</step>\n${ALT[m[2] || ''] ? `          <alter>${ALT[m[2]]}</alter>\n` : ''}          <octave>${m[3]}</octave>\n          </pitch>\n`;
  }
  if (!o.grace) x += `        <duration>${dur}</duration>\n`;
  const ties = o.tie === 'both' ? ['stop', 'start'] : o.tie ? [o.tie] : [];
  for (const k of ties) x += `        <tie type="${k}"/>\n`;
  x += `        <voice>${o.voice || 1}</voice>\n`;
  if (!o.measure) x += `        <type>${TYPE[t]}</type>\n`;
  for (let i = 0; i < (o.dots || 0); i++) x += '        <dot/>\n';
  if (o.acc) x += `        <accidental${o.cautionary ? ' cautionary="yes"' : ''}>${o.acc}</accidental>\n`;
  if (o.tup) x += `        <time-modification>\n          <actual-notes>${o.tup[0]}</actual-notes>\n          <normal-notes>${o.tup[1]}</normal-notes>\n          </time-modification>\n`;
  if (p !== 'R') x += '        <stem>up</stem>\n';
  const nots = [];
  for (const k of ties) nots.push(`<tied type="${k}"/>`);
  if (o.tup?.[2]) nots.push(`<tuplet type="${o.tup[2]}"${o.tup[2] === 'start' ? ' bracket="yes"' : ''}/>`);
  for (const [k, n] of o.slur || []) nots.push(`<slur type="${k}" number="${n}"/>`);
  if (o.artic?.length) nots.push(`<articulations>${o.artic.map(a => `<${a}/>`).join('')}</articulations>`);
  if (o.fermata) nots.push('<fermata type="upright"/>');
  if (nots.length) x += `        <notations>\n          ${nots.join('\n          ')}\n          </notations>\n`;
  return x + '        </note>\n';
}
function harmony(root, kind, text, o = {}) {
  const m = /^([A-G])(#|b)?$/.exec(root);
  let x = `      <harmony print-frame="no">\n        <root>\n          <root-step>${m[1]}</root-step>\n${m[2] ? `          <root-alter>${ALT[m[2]]}</root-alter>\n` : ''}          </root>\n`;
  x += `        <kind${text !== null ? ` text="${text}"` : ''}>${kind}</kind>\n`;
  if (o.bass) { const b = /^([A-G])(#|b)?$/.exec(o.bass); x += `        <bass>\n          <bass-step>${b[1]}</bass-step>\n${b[2] ? `          <bass-alter>${ALT[b[2]]}</bass-alter>\n` : ''}          </bass>\n`; }
  for (const [v, a, ty] of o.degrees || []) x += `        <degree>\n          <degree-value>${v}</degree-value>\n          <degree-alter>${a}</degree-alter>\n          <degree-type>${ty}</degree-type>\n          </degree>\n`;
  if (o.offset) x += `        <offset>${o.offset}</offset>\n`;
  return x + '        </harmony>\n';
}
function attrs({ div, key, mode, time, clef, extra = '' }) {
  let x = '      <attributes>\n';
  if (div) x += `        <divisions>${div}</divisions>\n`;
  if (key !== undefined) x += `        <key>\n          <fifths>${key}</fifths>\n${mode ? `          <mode>${mode}</mode>\n` : ''}          </key>\n`;
  if (time) x += `        <time>\n          <beats>${time[0]}</beats>\n          <beat-type>${time[1]}</beat-type>\n          </time>\n`;
  if (clef) x += `        <clef>\n          <sign>${clef[0]}</sign>\n          <line>${clef[1]}</line>\n          </clef>\n`;
  return x + extra + '        </attributes>\n';
}
const measure = (num, body, o = {}) => `    <measure number="${num}"${o.implicit ? ' implicit="yes"' : ''} width="200">\n${o.print ? '      <print new-system="yes"/>\n' : ''}${body}${o.final ? '      <barline location="right">\n        <bar-style>light-heavy</bar-style>\n        </barline>\n' : ''}    </measure>\n`;
function score(title, measures, { parts = 1, partBodies = null } = {}) {
  let pl = '';
  for (let i = 1; i <= parts; i++) pl += `    <score-part id="P${i}">\n      <part-name>Trombone</part-name>\n      <part-abbreviation>Tbn.</part-abbreviation>\n      <score-instrument id="P${i}-I1">\n        <instrument-name>Trombone</instrument-name>\n        </score-instrument>\n      </score-part>\n`;
  const body = (partBodies || [measures]).map((ms, i) => `  <part id="P${i + 1}">\n${ms.join('')}  </part>\n`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work>
    <work-title>${title}</work-title>
    </work>
  <identification>
    <encoding>
      <software>POC-04 fixture generator (MuseScore-like)</software>
      <encoding-date>2026-12-02</encoding-date>
      </encoding>
    </identification>
  <defaults>
    <scaling>
      <millimeters>6.99911</millimeters>
      <tenths>40</tenths>
      </scaling>
    </defaults>
  <part-list>
${pl}    </part-list>
${body}</score-partwise>
`;
}
function mxl(xml, name = 'score.musicxml', opts = {}) {
  const files = {};
  if (!opts.noMime) files.mimetype = [enc.encode('application/vnd.recordare.musicxml'), { level: 0 }];
  if (!opts.noContainer) files['META-INF/container.xml'] = enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<container>\n  <rootfiles>\n    <rootfile full-path="${opts.point || name}" media-type="application/vnd.recordare.musicxml+xml"/>\n    </rootfiles>\n  </container>\n`);
  files[name] = enc.encode(xml);
  return fflate.zipSync(files);
}
async function put(name, data, expect, note) {
  await writeFile(join(out, name), typeof data === 'string' ? enc.encode(data) : data);
  manifest.push({ file: name, expect, note });
}

// ---------- Y09a: like X01 — 4/4, pickup eighth + 16 bars, II–V–I, dots, rests, ties over barlines, off-beat chords ----------
{
  const d = 2; const N = (p, t, o) => note(p, t, o, d);
  const ms = [measure(0, attrs({ div: d, key: -2, time: [4, 4], clef: ['G', 2] }) + N('G3', 8), { implicit: true })];
  for (let b = 1; b <= 16; b++) {
    const ch = [['D', 'minor-seventh', '-7'], ['G', 'dominant', '7'], ['C', 'major-seventh', '△7'], ['C', 'major-seventh', '△7']][(b - 1) % 4];
    let body = harmony(ch[0], ch[1], ch[2]);
    if (b % 4 === 1) body += N('D4', 4) + N('F4', 8) + N('A4', 8) + harmony('A', 'dominant', '7', { offset: 1 }) + N('C5', 4, { dots: 1 }) + N('B4', 8, { tie: 'start' });
    else if (b % 4 === 2) body += N('B4', 4, { tie: 'stop' }) + N('R', 8) + N('G4', 8) + N('F4', 8) + N('E4', 8) + N('D4', 4);
    else if (b % 4 === 3) body += N('E4', 2, { dots: 1 }) + N('G4', 4, { tie: 'start' });
    else body += N('G4', 2, { tie: 'stop' }) + N('R', 2);
    ms.push(measure(b, body, { final: b === 16, print: b % 4 === 1 && b > 1 }));
  }
  const xml = score('Y09a II-V-I 16 bars', ms);
  await put('Y09a.musicxml', xml, 'ok', 'X01相当：弱起＋16小節、タイ、拍の途中のコード');
  await put('Y09a.mxl', mxl(xml), 'ok', 'Y09aの.mxl');
}

// ---------- Y09b: like X02 — all ten meters, one bar each, key changes twice ----------
{
  const d = 2; const N = (p, t, o) => note(p, t, o, d);
  const meters = [[2, 2], [2, 4], [3, 4], [4, 4], [5, 4], [7, 4], [6, 8], [7, 8], [9, 8], [12, 8]];
  const ms = meters.map(([n, t], i) => {
    const key = i === 0 ? 0 : i === 4 ? 3 : i === 7 ? -4 : undefined;
    const a = attrs({ div: i === 0 ? d : null, key, mode: key !== undefined ? 'major' : null, time: [n, t], clef: i === 0 ? ['G', 2] : null });
    let body = a;
    for (let k = 0; k < n; k++) body += N(['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4'][k % 7], t);
    return measure(i + 1, body, { final: i === meters.length - 1 });
  });
  const xml = score('Y09b ten meters', ms);
  await put('Y09b.musicxml', xml, 'ok', 'X02相当：10拍子と途中の調号変更');
  await put('Y09b.mxl', mxl(xml), 'ok', 'Y09bの.mxl');
}

// ---------- Y09c: like X03 — tuplets (with rest), 16th/32nd, D#/Eb, cautionary natural, graces 1 and 3, slurs, articulations ----------
{
  const d = 24; const N = (p, t, o) => note(p, t, o, d);
  const m1 = attrs({ div: d, key: 0, time: [4, 4], clef: ['G', 2] })
    + N('C4', 8, { tup: [3, 2, 'start'], slur: [['start', 1]], artic: ['accent'] }) + N('R', 8, { tup: [3, 2, null] }) + N('D4', 8, { tup: [3, 2, 'stop'] })
    + N('E4', 8, { dots: 1, acc: 'flat' }) + N('F4', 16, { slur: [['stop', 1]] })
    + N('G4', 4, { tup: [3, 2, 'start'], artic: ['tenuto'] }) + N('A4', 4, { tup: [3, 2, null] }) + N('B4', 4, { tup: [3, 2, 'stop'], artic: ['staccato'] });
  const m2 = N('D#4', 32, { acc: 'sharp' }) + N('Eb4', 32, { acc: 'flat' }) + N('R', 16) + N('R', 8) + N('C4', 2, { dots: 1 });
  const m3 = N('C#4', 8, { grace: true, slash: true, acc: 'sharp', slur: [['start', 1]] }) + N('D4', 4, { slur: [['stop', 1]] })
    + N('F#4', 16, { grace: true, acc: 'sharp' }) + N('F4', 16, { grace: true, acc: 'natural', cautionary: true }) + N('D#4', 16, { grace: true, acc: 'sharp' })
    + N('E4', 4, { artic: ['staccato', 'accent'] }) + N('F4', 4, { acc: 'natural', cautionary: true }) + N('G4', 8) + N('A4', 16) + N('B4', 16);
  const xml = score('Y09c notation', [measure(1, m1), measure(2, m2), measure(3, m3, { final: true })]);
  await put('Y09c.musicxml', xml, 'ok', 'X03相当：連符・前打音・スラー・奏法');
  await put('Y09c.mxl', mxl(xml), 'ok', 'Y09cの.mxl');
}

// ---------- Y09d: like X04 — chord symbol variety, chord at a 16th position, chord over a rest ----------
{
  const d = 4; const N = (p, t, o) => note(p, t, o, d);
  const m1 = attrs({ div: d, key: 0, time: [4, 4], clef: ['G', 2] })
    + harmony('C', 'major-seventh', '△7') + N('E4', 4) + harmony('D', 'minor-seventh', '-7') + N('F4', 4)
    + harmony('G', 'dominant', '7', { degrees: [[9, -1, 'add']] }) + N('G4', 4) + harmony('F', 'half-diminished', 'ø7') + N('A4', 4);
  const m2 = harmony('B', 'dominant', '7', { degrees: [[11, 1, 'add']] }) + N('R', 4) // B is Bb below
    + harmony('E', 'major', '', { bass: 'G' }) + N('G4', 2, { dots: 1 });
  const m3 = harmony('C', 'major-sixth', '6') + N('C5', 4, { tie: 'start' })
    + harmony('C', 'suspended-fourth', 'sus4', { offset: 1 }) + N('C5', 4, { tie: 'stop' }) + harmony('C', 'diminished-seventh', '°7') + N('Eb5', 2, { acc: 'flat' });
  // fix accidentals in roots: Bb7(#11), Eb/G, F#ø7
  let xml = score('Y09d chords', [measure(1, m1), measure(2, m2), measure(3, m3, { final: true })]);
  xml = xml.replace('<root-step>F</root-step>\n', '<root-step>F</root-step>\n          <root-alter>1</root-alter>\n')
    .replace('<root-step>B</root-step>\n', '<root-step>B</root-step>\n          <root-alter>-1</root-alter>\n')
    .replace('<root-step>E</root-step>\n', '<root-step>E</root-step>\n          <root-alter>-1</root-alter>\n');
  await put('Y09d.musicxml', xml, 'ok', 'X04相当：コードネームの種類と位置');
  await put('Y09d.mxl', mxl(xml), 'ok', 'Y09dの.mxl');
}

// ---------- Y09e: like X05 — dynamics, tempo, rehearsal, fermata, lyric -> warnings, nothing silent ----------
{
  const d = 1; const N = (p, t, o) => note(p, t, o, d);
  const dir = (inner, sound = '') => `      <direction placement="above">\n        <direction-type>\n          ${inner}\n          </direction-type>\n${sound}        </direction>\n`;
  const m1 = attrs({ div: d, key: 0, time: [4, 4], clef: ['G', 2] })
    + dir('<metronome parentheses="no"><beat-unit>quarter</beat-unit><per-minute>160</per-minute></metronome>', '        <sound tempo="160"/>\n')
    + dir('<rehearsal>A</rehearsal>') + dir('<dynamics><mf/></dynamics>', '        <sound dynamics="88.89"/>\n')
    + N('C4', 4) + N('D4', 4) + N('E4', 4) + N('F4', 4);
  const m2 = dir('<dynamics><p/></dynamics>') + N('G4', 2) + N('E4', 2, { fermata: true });
  let xml = score('Y09e warnings', [measure(1, m1), measure(2, m2, { final: true })]);
  xml = xml.replace('<type>quarter</type>\n', '<type>quarter</type>\n        <lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>\n');
  // lyric must come after notations/stem per schema; keep it at the end of the first note instead
  xml = xml.replace('        <lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>\n', '').replace('<stem>up</stem>\n        </note>', '<stem>up</stem>\n        <lyric number="1"><syllabic>single</syllabic><text>la</text></lyric>\n        </note>');
  await put('Y09e.musicxml', xml, 'ok', 'X05相当：強弱・テンポ・リハーサルマーク・フェルマータ・歌詞は警告');
}

// ---------- rejections ----------
const d1 = 1; const N1 = (p, t, o) => note(p, t, o, d1);
const okBar = (num, first) => measure(num, (first ? attrs({ div: d1, key: 0, time: [4, 4], clef: ['G', 2] }) : '') + N1('C4', 4) + N1('D4', 4) + N1('E4', 4) + N1('F4', 4));
const small = score('ok', [okBar(1, true), okBar(2)]);
await put('Y01.musicxml', small.slice(0, Math.floor(small.length * 0.6)), 'J09', '途中で切れたXML');
await put('Y02a.musicxml', '<?xml version="1.0"?>\n<score-timewise version="4.0"><part-list/><measure number="1"/></score-timewise>\n', 'J08', 'score-timewise');
await put('Y02b.xml', '<?xml version="1.0"?>\n<html><body>not a score</body></html>\n', 'J08', 'MusicXML以外のXML');
await put('Y03a.musicxml', score('17 bars', Array.from({ length: 17 }, (_, i) => okBar(i + 1, i === 0))), 'J04', '通常17小節');
await put('Y03b.musicxml', score('2 pickups', [measure(0, attrs({ div: d1, key: 0, time: [4, 4], clef: ['G', 2] }) + N1('C4', 4), { implicit: true }), measure(1, N1('D4', 4), { implicit: true }), okBar(2)]), 'J04', '弱起が2小節');
await put('Y04.musicxml', small.replace('<divisions>1</divisions>', '<divisions>7</divisions>').replace(/<duration>1<\/duration>/g, '<duration>7</duration>').replace('<duration>7</duration>', '<duration>1</duration>').replace('<duration>7</duration>', '<duration>13</duration>'), 'J06', 'divisions=7で960 Tickに割り切れない長さ');
const lol = '<?xml version="1.0"?>\n<!DOCTYPE lolz [\n<!ENTITY lol "lol">\n' + Array.from({ length: 9 }, (_, i) => `<!ENTITY lol${i + 1} "${`&lol${i || ''};`.repeat(10)}">`).join('\n') + '\n]>\n<score-partwise version="4.0"><work><work-title>&lol9;</work-title></work></score-partwise>\n';
await put('Y05.musicxml', lol, 'J12', 'Billion Laughs型の実体展開');
{
  const z = mxl(small); const broken = z.slice(0, 60);
  await put('Y06a.mxl', broken, 'J10', '途中で切れたZIP');
  await put('Y06b.mxl', mxl(small, 'score.musicxml', { point: 'missing.musicxml' }), 'J10', 'container.xmlの指す楽譜が無い');
  await put('Y06c.mxl', mxl(small, 'score.musicxml', { noContainer: true }), 'ok', 'container.xmlが無い（中の唯一の楽譜を使う）');
  await put('Y06d.mxl', small, 'J10', '拡張子.mxlだが中身は非圧縮XML');
}
{
  const big = new Uint8Array(6 << 20); // 6 MB of zeros compresses to a few KB
  await put('Y07a.mxl', fflate.zipSync({ 'META-INF/container.xml': enc.encode('<container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>'), 'score.musicxml': enc.encode(small), 'pad.bin': big }), 'J11', '展開すると5 MBを超えるZIP');
  const many = { 'score.musicxml': enc.encode(small) }; for (let i = 0; i < 51; i++) many[`f${i}.txt`] = enc.encode('x');
  await put('Y07b.mxl', fflate.zipSync(many), 'J11', 'ファイル数52のZIP');
  const huge = small.replace('</score-partwise>', `<!-- ${'x'.repeat(1100000)} -->\n</score-partwise>`);
  await put('Y07c.musicxml', huge, 'J11', '1 MBを超える.musicxml');
}
await put('Y08.musicxml', score('short bar', [okBar(1, true), measure(2, N1('C4', 4) + N1('D4', 4) + N1('E4', 4))]), 'J13', '小節の長さが拍子と合わない');
// X06 equivalents, so J01–J03, J07 are covered before the MuseScore files arrive
await put('Y10a.musicxml', score('two voices', [measure(1, attrs({ div: d1, key: 0, time: [4, 4], clef: ['G', 2] }) + N1('C5', 1) + '      <backup>\n        <duration>4</duration>\n        </backup>\n' + N1('C4', 1, { voice: 2 }))]), 'J02', '2声部');
await put('Y10b.musicxml', score('chord', [measure(1, attrs({ div: d1, key: 0, time: [4, 4], clef: ['G', 2] }) + N1('C4', 1) + N1('E4', 1, { chord: true }))]), 'J03', '和音');
await put('Y10c.musicxml', score('two parts', null, { parts: 2, partBodies: [[okBar(1, true)], [okBar(1, true)]] }), 'J01', '2パート');
await put('Y10d.musicxml', score('Bb trumpet', [measure(1, attrs({ div: d1, key: 2, time: [4, 4], clef: ['G', 2], extra: '        <transpose>\n          <diatonic>-1</diatonic>\n          <chromatic>-2</chromatic>\n          </transpose>\n' }) + N1('D4', 4) + N1('E4', 4) + N1('F#4', 4) + N1('G4', 4))]), 'J07', 'B♭トランペット（移調楽器）');
await put('Y11.musicxml', score('unsupported meter', [measure(1, attrs({ div: d1, key: 0, time: [5, 8], clef: ['G', 2] }) + note('C4', 8, {}, 2).replace('<duration>1</duration>', '<duration>1</duration>'))]).replace('<divisions>', '<divisions>').replace(/<duration>2<\/duration>/, '<duration>1</duration>'), 'J05', '5/8拍子（対応外）');

await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`${manifest.length} fixtures -> ${out}`);
