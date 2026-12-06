// @vitest-environment jsdom
// X2 MusicXML書き出し：読込→書出→読込の往復、POC-04の比較640項目、アプリで作った楽譜、ファイル名・パート名の規則。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { Score } from '../../../src/core/model/score';
import * as C from '../../../src/io/musicxml/compare';
import { exportBaseName, exportMusicXml, exportPartName, type ExportSource } from '../../../src/io/musicxml/export';
import { importMusicXml, type ImportOk } from '../../../src/io/musicxml/import';
import { readFile } from '../../../src/io/musicxml/read';
import { writeMusicXml } from '../../../src/io/musicxml/write';

const repo = join(__dirname, '../../../..');
const P4 = join(repo, 'poc-04/fixtures');
const P5 = join(repo, 'poc-05/fixtures');
const bytesOf = (path: string) => new Uint8Array(readFileSync(path));
const scoreFixture = (name: string): Score => JSON.parse(readFileSync(join(__dirname, `../../fixtures/scores/${name}.json`), 'utf8'));
const NOW = new Date(2026, 11, 7, 3, 30);
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const NAMES = ['X01', 'X02', 'X03', 'X04', 'X05'];

/** 取り込んだ結果を「書き出すフレーズ」にする（保存するときと同じ名前・出どころ） */
const asPhrase = (r: ImportOk): ExportSource => ({ title: r.title, score: r.score, origin: r.origin });

describe('読込→書出→読込で、アプリの楽譜データが完全に一致する', () => {
  for (const name of NAMES) {
    for (const ext of ['musicxml', 'mxl']) {
      for (const fmt of ['musicxml', 'mxl'] as const) {
        it(`${name}.${ext} → .${fmt}`, () => {
          const a = importMusicXml(`${name}.${ext}`, bytesOf(join(P4, `musescore/${name}.${ext}`))) as ImportOk;
          expect(a.ok).toBe(true);
          const f = exportMusicXml(asPhrase(a), fmt, { now: () => NOW });
          const b = importMusicXml(f.fileName, f.bytes) as ImportOk;
          expect(b.ok, JSON.stringify(b)).toBe(true);
          expect(b.score).toEqual(a.score);
          expect(b.title).toBe(a.title);
          expect(b.warnings).toEqual([]);
        });
      }
    }
  }
});

describe('POC-04の比較（640項目）：元のファイルと書き出したファイル', () => {
  it('X01〜X05（.musicxml・.mxl の10ファイル）で640項目すべて一致', () => {
    let compared = 0;
    for (const name of NAMES) {
      for (const ext of ['musicxml', 'mxl']) {
        const file = `${name}.${ext}`;
        const src = readFile(file, bytesOf(join(P4, `musescore/${file}`)));
        const a = importMusicXml(file, bytesOf(join(P4, `musescore/${file}`))) as ImportOk;
        const out = exportMusicXml(asPhrase(a), 'musicxml', { now: () => NOW });
        const d = C.diff(C.extract(src.sourceText!), C.extract(text(out.bytes)));
        expect(d.mismatches, file).toEqual([]);
        compared += d.compared;
      }
    }
    expect(compared).toBe(640);
  });

  it('書き出したファイルに、読み込まない記号は1つも無い', () => {
    for (const name of NAMES) {
      const a = importMusicXml(`${name}.musicxml`, bytesOf(join(P4, `musescore/${name}.musicxml`))) as ImportOk;
      const out = exportMusicXml(asPhrase(a), 'musicxml', { now: () => NOW });
      expect(C.extract(text(out.bytes)).unsupported, name).toEqual([]);
    }
  });
});

describe('アプリで作った楽譜（書き方の type・付点を持たない音符）', () => {
  const strip = (s: Score): Score => {
    const c = structuredClone(s);
    for (const e of c.events) {
      delete e.type;
      delete e.dots;
      if (e.tuplet) delete e.tuplet.normalType;
      for (const g of e.graces ?? []) delete g.type;
    }
    return c;
  };
  it.each(NAMES)('%s：長さから決めた書き方が、MuseScoreの書き方と同じになる', (name) => {
    const fixture = scoreFixture(name);
    const f = exportMusicXml({ title: 'Mine', score: strip(fixture) }, 'musicxml', { now: () => NOW });
    const b = importMusicXml(f.fileName, f.bytes) as ImportOk;
    expect(b.ok, JSON.stringify(b)).toBe(true);
    // 前打音の書き方は長さを持たないので決められない（8分音符で書く）。連符の normal-type はデータになければ書かない
    const want = structuredClone(fixture);
    const got = structuredClone(b.score);
    for (const s of [want, got]) for (const e of s.events) { if (e.tuplet) delete e.tuplet.normalType; for (const g of e.graces ?? []) delete g.type; }
    expect(got).toEqual(want);
  });

  it('アプリだけの情報（基準キー・分析用調性・連桁のまとめ方）は書き出さない', () => {
    const s = structuredClone(scoreFixture('X03'));
    s.referenceKey = { tonic: { step: 'F', alter: 0 }, mode: 'major' };
    s.analysisKeys = [{ measure: 0, key: { tonic: { step: 'D', alter: 0 }, mode: 'minor' } }];
    s.measures[0]!.beams = [s.measures[0]!.len];
    const b = importMusicXml('x.musicxml', exportMusicXml({ title: 'x', score: s }, 'musicxml').bytes) as ImportOk;
    expect(b.score).toEqual(scoreFixture('X03'));
  });

  it('ヘ音記号・調号の変更・拍子の変更・複縦線（データにあるときだけ）', () => {
    const s = structuredClone(scoreFixture('X03'));
    s.clef = 'bass';
    for (const e of s.events) if (e.pitch) e.pitch.octave -= 2;
    const xml = writeMusicXml(s, { title: '', partName: '', software: 'test' });
    expect(xml).toContain('<sign>F</sign>');
    expect(xml).toContain('<line>4</line>');
    const b = importMusicXml('x.musicxml', new TextEncoder().encode(xml)) as ImportOk;
    expect(b.score).toEqual(s);
    // 複縦線はデータの barRight の数だけ（勝手に足さない）
    const bars = scoreFixture('X01').measures.filter((m) => m.barRight).length;
    const x01 = writeMusicXml(scoreFixture('X01'), { title: '', partName: '', software: 'test' });
    expect((x01.match(/<barline /g) ?? []).length).toBe(bars);
  });
});

describe('ファイルの中身', () => {
  const a = () => importMusicXml('X01.musicxml', bytesOf(join(P4, 'musescore/X01.musicxml'))) as ImportOk;
  it('.musicxml：UTF-8と明記、曲名・パート名・ソフト名', () => {
    const f = exportMusicXml(asPhrase(a()), 'musicxml', { now: () => NOW });
    const xml = text(f.bytes);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"')).toBe(true);
    expect(xml).toContain(`<work-title>${a().title}</work-title>`);
    expect(xml).toContain('<software>Jazz Phrase Lab</software>');
    expect(xml).toContain('<encoding-date>2026-12-07</encoding-date>');
    expect(f.mime).toBe('application/vnd.recordare.musicxml+xml');
  });
  it('.mxl：mimetype が先頭・無圧縮、container.xml が中のファイルを指す、中身は .musicxml と同じ', () => {
    const p = asPhrase(a());
    const z = exportMusicXml(p, 'mxl', { now: () => NOW });
    const x = exportMusicXml(p, 'musicxml', { now: () => NOW });
    const files = unzipSync(z.bytes);
    expect(Object.keys(files)[0]).toBe('mimetype');
    expect(text(files.mimetype!)).toBe('application/vnd.recordare.musicxml');
    const inner = `${z.fileName.replace(/\.mxl$/, '')}.musicxml`;
    expect(text(files['META-INF/container.xml']!)).toContain(`full-path="${inner}"`);
    expect(text(files[inner]!)).toBe(text(x.bytes));
    expect(z.mime).toBe('application/vnd.recordare.musicxml');
  });
  it('日本語の曲名も UTF-8 で書けて、読み直せる', () => {
    const f = exportMusicXml({ title: '枯葉のリック', score: scoreFixture('X03') }, 'mxl', { now: () => NOW });
    const b = importMusicXml(f.fileName, f.bytes) as ImportOk;
    expect(b.title).toBe('枯葉のリック');
    expect(f.fileName).toBe('phrase-20261207-0330.mxl');
  });
});

describe('ファイル名（英数字）', () => {
  it.each([
    ['Autumn Leaves lick', 'Autumn-Leaves-lick'],
    ['My Lick #2', 'My-Lick-2'],
    ['ii-V_1', 'ii-V_1'],
    ['  Blues  ', 'Blues'],
    ['枯葉', 'phrase-20261207-0330'],
    ['Lick 枯葉', 'phrase-20261207-0330'],
    ['!!!', 'phrase-20261207-0330'],
    ['', 'phrase-20261207-0330'],
    ['a'.repeat(80), 'a'.repeat(60)],
  ])('%s → %s', (title, want) => {
    expect(exportBaseName(title, NOW)).toBe(want);
  });
});

describe('パート名', () => {
  it('アプリで作ったフレーズは空', () => {
    expect(exportPartName({})).toBe('');
  });
  it('取り込んだフレーズは元のパート名（X04：Trombone）', () => {
    const a = importMusicXml('X04.musicxml', bytesOf(join(P4, 'musescore/X04.musicxml'))) as ImportOk;
    expect(exportPartName(a)).toBe('Trombone');
  });
  it('移調楽器を実音にして取り込んだものは「(in C)」付き、書き出しは実音のまま', () => {
    const a = importMusicXml('T02.musicxml', bytesOf(join(P5, 'musescore/T02.musicxml'))) as ImportOk;
    const name = exportPartName(a);
    expect(name).toBe(`${a.origin.partName} (in C)`);
    const f = exportMusicXml(asPhrase(a), 'musicxml', { now: () => NOW });
    expect(text(f.bytes)).toContain(`<part-name>${name}</part-name>`);
    expect(text(f.bytes)).not.toContain('<transpose>');
    const b = importMusicXml(f.fileName, f.bytes) as ImportOk;
    expect(b.concertMessage).toBeNull();
    expect(b.score).toEqual(a.score);
  });
  it('元のパート名が無い移調楽器は、呼び名＋(in C)', () => {
    expect(exportPartName({ origin: { kind: 'musicxml', fileName: 'a', partName: '', software: '', transpose: { diatonic: -1, chromatic: -2, octaveChange: 0 }, instrument: 'B♭管' } })).toBe('B♭管 (in C)');
  });
});
