// @vitest-environment jsdom
// X1 MusicXML読込：POC-04・05の元のコードと同じ結果になるか（違いを比べる試験）と、アプリの楽譜データへの写し方。
// 元のコード（poc-04/musicxml.js・compare.js、poc-05/transpose.js・concert.js）は比べる相手としてだけ使う。
import 'fake-indexeddb/auto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import * as C from '../../../src/io/musicxml/compare';
import { readConcert } from '../../../src/io/musicxml/concert';
import { baseName, importMusicXml, saveImported, type ImportOk } from '../../../src/io/musicxml/import';
import { readFile } from '../../../src/io/musicxml/read';
import { createLocalStore } from '../../../src/storage/local';

const repo = join(__dirname, '../../../..');
const P4 = join(repo, 'poc-04/fixtures');
const P5 = join(repo, 'poc-05/fixtures');
const bytesOf = (path: string) => new Uint8Array(readFileSync(path));
const manifest = (dir: string): { file: string; expect: string; code?: string }[] => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const scoreFixture = (name: string) => JSON.parse(readFileSync(join(__dirname, `../../fixtures/scores/${name}.json`), 'utf8'));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let X: any, T: any, CC: any, PC: any;
beforeAll(() => {
  const require = createRequire(import.meta.url);
  X = require(join(repo, 'poc-04/musicxml.js'));
  PC = require(join(repo, 'poc-04/compare.js'));
  T = require(join(repo, 'poc-05/transpose.js'));
  const g = globalThis as Record<string, unknown>;
  g.PocMusicXML = X;
  g.PocTranspose = T;
  CC = require(join(repo, 'poc-05/concert.js'));
});

/** 結果を「読めた：楽譜と警告」か「断った：IDと理由」にそろえる */
function outcome(fn: () => { score: unknown; warnings: unknown }) {
  try {
    const r = fn();
    return { ok: JSON.parse(JSON.stringify({ score: r.score, warnings: r.warnings })) };
  } catch (e) {
    const err = e as { code?: string; message: string };
    return { reject: err.code, message: err.message };
  }
}

const P4_FILES = [
  ...readdirSync(join(P4, 'generated')).filter((f) => f !== 'manifest.json').map((f) => join(P4, 'generated', f)),
  ...readdirSync(join(P4, 'musescore')).filter((f) => f !== 'manifest.json').map((f) => join(P4, 'musescore', f)),
];
const P5_FILES = [
  ...readdirSync(join(P5, 'generated')).filter((f) => f !== 'manifest.json').map((f) => join(P5, 'generated', f)),
  ...readdirSync(join(P5, 'musescore')).filter((f) => f !== 'manifest.json').map((f) => join(P5, 'musescore', f)),
];

describe('POC-04の読み込みと同じ結果（全ファイル）', () => {
  it.each(P4_FILES.map((p) => [p.slice(P4.length + 1), p]))('%s', (_, path) => {
    const name = path.split('/').pop()!;
    const bytes = bytesOf(path);
    const mine = outcome(() => readFile(name, bytes));
    const poc = outcome(() => X.readFile(name, bytes));
    expect(mine).toEqual(poc);
  });
});

describe('POC-05の実音変換と同じ結果（全ファイル）', () => {
  it.each([...P4_FILES, ...P5_FILES].map((p) => [p.slice(repo.length + 1), p]))('%s', (_, path) => {
    const name = path.split('/').pop()!;
    const bytes = bytesOf(path);
    const strip = (r: { score: Record<string, unknown>; warnings: unknown; concert?: unknown }) => {
      const { baseKey: _b, analysisKeys: _a, ...score } = r.score;
      return { score, warnings: r.warnings, concert: r.concert && JSON.parse(JSON.stringify(r.concert)) };
    };
    const mine = outcome(() => strip(readConcert(name, bytes) as never));
    const poc = outcome(() => strip(CC.readConcert(name, bytes)));
    expect(mine).toEqual(poc);
  });
});

describe('拒否の一覧（POC-04 Y01〜Y11・X06a〜d、POC-05 Z06〜Z09）', () => {
  const cases = [
    ...manifest(join(P4, 'generated')).map((m) => ({ dir: join(P4, 'generated'), file: m.file, want: m.expect })),
    ...manifest(join(P4, 'musescore')).map((m) => ({ dir: join(P4, 'musescore'), file: m.file, want: m.expect === 'reject' ? m.code! : m.expect })),
    ...manifest(join(P5, 'generated')).map((m) => ({ dir: join(P5, 'generated'), file: m.file, want: m.expect === 'reject' ? m.code! : m.expect })),
  ].filter((c) => existsSync(join(c.dir, c.file)));

  it('拒否の件数', () => {
    // POC-04の拒否29件はY01〜Y11（大きいY07cはテストのたびに作るので含めない）とX06a〜c。X06dは移調楽器なのでX1では読める
    expect(cases.filter((c) => c.want !== 'ok').length).toBeGreaterThanOrEqual(25);
  });

  it.each(cases.map((c) => [c.file, c]))('%s', (_, c) => {
    const r = importMusicXml(c.file, bytesOf(join(c.dir, c.file)));
    if (c.want === 'ok') expect(r.ok, r.ok ? '' : (r as { message: string }).message).toBe(true);
    // POC-04では断った移調楽器（B♭トランペット）。POC-05以降は実音にして読む
    else if (c.file === 'X06d.musicxml' || c.file === 'Y10d.musicxml') expect(r).toMatchObject({ ok: true, concertMessage: expect.stringMatching(/B♭管/) });
    else expect(r).toMatchObject({ ok: false, code: c.want });
  });

  it('1 MBを超える.musicxml（Y07c相当）は J11', () => {
    const big = new Uint8Array((1 << 20) + 1).fill(0x20);
    expect(importMusicXml('big.musicxml', big)).toMatchObject({ ok: false, code: 'J11' });
  });

  it('複合拍子（2+2+3/8）は J05 で断る（設計§9）', () => {
    const text = readFileSync(join(P4, 'musescore/X03.musicxml'), 'utf8').replace(/<beats>\d+<\/beats>\s*<beat-type>\d+<\/beat-type>/, '<beats>2+2+3</beats><beat-type>8</beat-type>');
    expect(importMusicXml('x.musicxml', new TextEncoder().encode(text))).toMatchObject({ ok: false, code: 'J05' });
  });
});

describe('アプリの楽譜データへの写し方', () => {
  for (const name of ['X01', 'X02', 'X03', 'X04', 'X05']) {
    for (const ext of ['musicxml', 'mxl']) {
      it(`${name}.${ext} が Phase 1 のテスト用の楽譜データと同じ`, () => {
        const r = importMusicXml(`${name}.${ext}`, bytesOf(join(P4, `musescore/${name}.${ext}`)));
        expect(r.ok).toBe(true);
        expect((r as ImportOk).score).toEqual(scoreFixture(name));
      });
    }
  }

  it('移調楽器（Z01〜Z05・MuseScoreのT01〜T03）を実音にすると X01 と同じ音・コード・調号になる', () => {
    const x01 = scoreFixture('X01');
    const pick = (s: Record<string, unknown>) => ({ keys: s.keys, chords: s.chords, events: s.events, measures: s.measures, slurs: s.slurs });
    for (const [dir, f] of [['generated', 'Z01_trumpet_Bb'], ['generated', 'Z02_alto_Eb'], ['generated', 'Z03_tenor_Bb'], ['generated', 'Z04_bari_Eb'], ['generated', 'Z05_horn_F'], ['musescore', 'T01'], ['musescore', 'T02'], ['musescore', 'T03']]) {
      const r = importMusicXml(`${f}.musicxml`, bytesOf(join(P5, `${dir}/${f}.musicxml`)));
      expect(r.ok, f).toBe(true);
      const ok = r as ImportOk;
      expect(pick(ok.score), f).toEqual(pick(x01));
      expect(ok.concertMessage, f).toMatch(/管のパートを実音（コンサートピッチ）に変換しました/);
      expect(ok.origin.transpose, f).toBeDefined();
    }
  });

  it('アルトサックス：出どころに元のパート名・E♭管・transpose を残す', () => {
    const r = importMusicXml('T02.musicxml', bytesOf(join(P5, 'musescore/T02.musicxml'))) as ImportOk;
    expect(r.origin).toMatchObject({ kind: 'musicxml', fileName: 'T02.musicxml', instrument: 'E♭管', transpose: { diatonic: -5, chromatic: -9, octaveChange: 0 } });
    expect(r.origin.partName).not.toBe('');
    expect(r.origin.software).toMatch(/MuseScore/);
  });

  it('名前は曲名、なければファイル名（二重の拡張子も外す）。曲名は「出典曲」', () => {
    const x05 = importMusicXml('X05.musicxml', bytesOf(join(P4, 'musescore/X05.musicxml'))) as ImportOk;
    const text = readFileSync(join(P4, 'musescore/X01.musicxml'), 'utf8').replace(/<work>[\s\S]*?<\/work>/, '').replace(/<movement-title>[\s\S]*?<\/movement-title>/, '');
    const noTitle = importMusicXml('My Lick.mxl.mxl', zipSync({ 'a.musicxml': new TextEncoder().encode(text) })) as ImportOk;
    expect(noTitle.ok).toBe(true);
    expect(noTitle.title).toBe('My Lick');
    expect(noTitle.song).toBe('');
    expect(x05.song).toBe(x05.title);
    expect(baseName('C:\\a\\b.musicxml')).toBe('b');
  });

  it('X05：強弱・テンポなど読み込まない記号を一覧で知らせる', () => {
    const r = importMusicXml('X05.musicxml', bytesOf(join(P4, 'musescore/X05.musicxml'))) as ImportOk;
    const labels = r.warnings.map((w) => w.label);
    for (const l of ['強弱記号', 'メトロノーム記号', 'リハーサルマーク', 'フェルマータ']) expect(labels).toContain(l);
    expect(r.warnings.every((w) => /を読み込みませんでした$/.test(w.message))).toBe(true);
  });

  const x01 = () => readFileSync(join(P4, 'musescore/X01.musicxml'), 'utf8');
  const clefOf = (text: string, sign: string, line: string, extra = '') =>
    text.replace(/<clef>[\s\S]*?<\/clef>/, `<clef><sign>${sign}</sign><line>${line}</line>${extra}</clef>`);
  it.each([
    ['ハ音記号', clefOf(x01(), 'C', '3')],
    ['ト音記号8vb', clefOf(x01(), 'G', '2', '<clef-octave-change>-1</clef-octave-change>')],
    ['途中の音部記号の変更', x01().replace(/(<measure number="3"[^>]*>)/, '$1<attributes><clef><sign>G</sign><line>2</line></clef></attributes>')],
  ])('%s は J15 で断る', (_, text) => {
    const r = importMusicXml('x.musicxml', new TextEncoder().encode(text));
    expect(r).toMatchObject({ ok: false, code: 'J15' });
    expect((r as { message: string }).message).toMatch(/記号/);
  });

  it('拍子記号 C（common）は数字で表示すると知らせる', () => {
    const text = x01().replace('<time>', '<time symbol="common">');
    const r = importMusicXml('x.musicxml', new TextEncoder().encode(text)) as ImportOk;
    expect(r.ok).toBe(true);
    expect(r.warnings.at(-1)!.message).toMatch(/拍子記号の書き方（C）1個（第\d+小節）は数字の拍子で表示します/);
  });
});

describe('比較の道具（POC-04 R1 640項目・感度79通り）', () => {
  // B（書き出し）はPOC-04の書き出しを使う（X2で本番の書き出しに置き換える）
  it('X01〜X05（.musicxml・.mxl の10ファイル）：A と B が640項目で一致、黙って落とした記号0', () => {
    let compared = 0;
    for (const name of ['X01', 'X02', 'X03', 'X04', 'X05']) {
      for (const ext of ['musicxml', 'mxl']) {
        const res = readFile(`${name}.${ext}`, bytesOf(join(P4, `musescore/${name}.${ext}`)));
        const eA = C.extract(res.sourceText!);
        const d = C.diff(eA, C.extract(X.writeXml(res.score)));
        expect(d.mismatches, `${name}.${ext}`).toEqual([]);
        expect(C.silentDrops(eA, res.warnings)).toEqual([]);
        // 移した比較の道具がPOC-04の元と同じ事実を取り出す
        expect(eA).toEqual(JSON.parse(JSON.stringify(PC.extract(res.sourceText))));
        compared += d.compared;
      }
    }
    expect(compared).toBe(640);
  });

  it('わざと1か所ずつ変えた79通りを、すべて「不一致」と見抜く', () => {
    const textMut: [string, (s: string) => string][] = [
      ['音高', (s) => s.replace('<step>D</step>', '<step>E</step>')],
      ['変化記号', (s) => s.replace('<alter>-1</alter>', '<alter>1</alter>')],
      ['オクターブ', (s) => s.replace('<octave>4</octave>', '<octave>5</octave>')],
      ['長さ', (s) => s.replace(/<duration>(\d+)<\/duration>/, (_m, d) => `<duration>${d * 2}</duration>`)],
      ['付点', (s) => s.replace('<dot/>', '')],
      ['タイ', (s) => s.replace('<tie type="start"/>', '')],
      ['連符', (s) => s.replace('<actual-notes>3</actual-notes>', '<actual-notes>5</actual-notes>')],
      ['奏法', (s) => s.replace(/<(staccato|accent|tenuto)\/>/, '')],
      ['スラー', (s) => s.replace(/<slur type="stop"[^>]*\/>/, '')],
      ['前打音の斜線', (s) => s.replace('<grace slash="yes"/>', '<grace/>')],
      ['臨時記号の表示', (s) => s.replace(/<accidental>[a-z-]+<\/accidental>/, '')],
      ['コードの種類', (s) => s.replace(/<kind([^>]*)>dominant<\/kind>/, '<kind$1>major</kind>')],
      ['コードの記号表示', (s) => s.replace(' use-symbols="yes"', '')],
      ['コードの表示文字', (s) => s.replace(/<kind text="[^"]*"/, '<kind text="X"')],
      ['コードの位置', (s) => s.replace(/<offset>(\d+)<\/offset>/, (_m, d) => `<offset>${d * 2}</offset>`)],
      ['テンション', (s) => s.replace('<degree-alter>-1</degree-alter>', '<degree-alter>0</degree-alter>')],
      ['分数コード', (s) => s.replace(/<bass>[\s\S]*?<\/bass>/, '')],
      ['拍子', (s) => s.replace('<beats>4</beats>', '<beats>3</beats>')],
      ['調号', (s) => s.replace(/<fifths>(-?\d+)<\/fifths>/, (_m, d) => `<fifths>${+d + 1}</fifths>`)],
      ['弱起', (s) => s.replace(' implicit="yes"', '')],
    ];
    const results: { file: string; label: string; detected: boolean }[] = [];
    for (const f of ['generated/Y09a.musicxml', 'generated/Y09c.musicxml', 'generated/Y09d.musicxml', 'musescore/X01.musicxml', 'musescore/X03.musicxml', 'musescore/X04.musicxml']) {
      const res = readFile(f, bytesOf(join(P4, f)));
      const eA = C.extract(res.sourceText!);
      const xmlB: string = X.writeXml(res.score);
      for (const [label, fn] of textMut) {
        const mutated = fn(xmlB);
        if (mutated === xmlB) continue;
        results.push({ file: f, label, detected: C.diff(eA, C.extract(mutated)).mismatches.length > 0 });
      }
      const s2 = structuredClone(res.score);
      if (s2.chords.length) { s2.chords.splice(1, 1); results.push({ file: f, label: 'コードを1つ落とす', detected: C.diff(eA, C.extract(X.writeXml(s2))).mismatches.length > 0 }); }
      const s3 = structuredClone(res.score);
      const gEv = s3.events.find((e) => e.graces);
      if (gEv) { gEv.graces!.pop(); results.push({ file: f, label: '前打音を1つ落とす', detected: C.diff(eA, C.extract(X.writeXml(s3))).mismatches.length > 0 }); }
    }
    expect(results.filter((r) => !r.detected)).toEqual([]);
    expect(results).toHaveLength(79);
  });
});

describe('新しいフレーズとして保存する', () => {
  it('出典曲・出どころ付きで保存され、読み直しても残る', async () => {
    const store = createLocalStore('x1-save', { legacy: null });
    const r = importMusicXml('T02.musicxml', bytesOf(join(P5, 'musescore/T02.musicxml'))) as ImportOk;
    const saved = await saveImported(store, r, { now: () => new Date('2026-12-07T00:00:00Z'), newId: () => 'imp1' });
    const back = await store.get('imp1');
    expect(back?.phrase.title).toBe(r.title);
    expect(back?.phrase.meta.song).toBe(r.song);
    expect(back?.phrase.origin).toEqual(r.origin);
    expect(back?.phrase.score).toEqual(r.score);
    expect(saved.sync.dirty).toBe(true);
    store.close();
  });
});
