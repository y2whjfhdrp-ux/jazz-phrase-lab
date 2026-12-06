// X2：書き出したファイルを MuseScore 3（コマンドで動く版、Ubuntuの musescore3）で開けるか。
// 1. MuseScore 3 で開いて PNG にできる（開けないファイルはここで落ちる）
// 2. MuseScore 3 で開いて MusicXML に保存し直したものを、アプリで読み込むと元と同じ楽譜になる
//    （MuseScoreが「読み違えずに」開けたことの確かめ。MuseScoreが足す曲情報などの知らせは比べない）
//    MuseScore 3.2.3 は保存し直すときにコードの表示文字（kind の text）を一部書かない（sus4 の "4" など）。
//    これは元の MuseScore 4 のファイルを開いても同じなので、取り込んだファイルは
//    「元のファイルを MuseScore 3 で保存し直したもの」と比べる。
// 回し方：npm run test:musescore（mscore3 が無ければ全部飛ばす）
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Score } from '../../src/core/model/score';
import { exportMusicXml, type ExportSource } from '../../src/io/musicxml/export';
import { importMusicXml, type ImportOk } from '../../src/io/musicxml/import';

const repo = join(__dirname, '../../..');
const P4 = join(repo, 'poc-04/fixtures/musescore');
const P5 = join(repo, 'poc-05/fixtures/musescore');
const MS = ['mscore3', 'musescore3', 'mscore'].find((c) => {
  try {
    execFileSync('which', [c], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
});
const env = { ...process.env, QT_QPA_PLATFORM: 'offscreen' };
const out = join(tmpdir(), 'jpl-x2-musescore');
const NOW = new Date(2026, 11, 7, 3, 30);

interface Case { phrase: ExportSource; source?: string }
function imported(dir: string, file: string): Case {
  const r = importMusicXml(file, new Uint8Array(readFileSync(join(dir, file)))) as ImportOk;
  if (!r.ok) throw new Error(JSON.stringify(r));
  return { phrase: { title: r.title, score: r.score, origin: r.origin }, source: join(dir, file) };
}
/** MuseScore 3 で開いて MusicXML に保存し直し、アプリで読み込んだ楽譜 */
function viaMuseScore(file: string, tag: string): Score {
  const back = join(out, `${tag}-ms.musicxml`);
  execFileSync(MS!, ['-o', back, file], { env, stdio: 'pipe', timeout: 60_000 });
  const r = importMusicXml('back.musicxml', new Uint8Array(readFileSync(back)));
  expect(r.ok, `${tag}: ${JSON.stringify(r)}`).toBe(true);
  return (r as ImportOk).score;
}
const mine = (name: string): Case => {
  // アプリで作った楽譜のまね：書き方（type・付点）を持たない
  const s: Score = JSON.parse(readFileSync(join(__dirname, `../fixtures/scores/${name}.json`), 'utf8'));
  for (const e of s.events) { delete e.type; delete e.dots; }
  return { phrase: { title: `Mine ${name}`, score: s } };
};

const CASES: [string, () => Case][] = [
  ...['X01', 'X02', 'X03', 'X04', 'X05'].map((n): [string, () => Case] => [n, () => imported(P4, `${n}.musicxml`)]),
  ['T02（アルトサックスを実音に）', () => imported(P5, 'T02.musicxml')],
  ['アプリで作った X02', () => mine('X02')],
];

if (!MS && process.env.REQUIRE_MUSESCORE === '1') throw new Error('MuseScore 3（mscore3）が見つかりません');

describe.skipIf(!MS)(`MuseScore 3（${MS ?? 'なし'}）で開ける`, () => {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  it.each(CASES)('%s', (label, make) => {
    const { phrase: p, source } = make();
    const name = label.replace(/[^A-Za-z0-9]+/g, '_');
    const want = source ? viaMuseScore(source, `${name}-orig`) : p.score;
    for (const fmt of ['mxl', 'musicxml'] as const) {
      const f = exportMusicXml(p, fmt, { now: () => NOW });
      const tag = `${name}-${fmt}`;
      const file = join(out, `${tag}.${fmt}`);
      writeFileSync(file, f.bytes);
      // 1. PNGにする
      execFileSync(MS!, ['-o', join(out, `${tag}.png`), file], { env, stdio: 'pipe', timeout: 60_000 });
      expect(readdirSync(out).some((x) => x.startsWith(tag) && x.endsWith('.png')), `${tag} のPNG`).toBe(true);
      // 2. MuseScoreで保存し直したものを読み込む
      const got = viaMuseScore(file, tag);
      // アプリで作った楽譜：MuseScoreは書き方（type）・連符の normal-type を必ず書くので、元に無いものは比べない
      if (!source) {
        for (const [w, g] of want.events.map((e, i) => [e, got.events[i]] as const)) {
          if (!g) continue;
          if (w.type === undefined) { delete g.type; delete g.dots; }
          if (w.tuplet && g.tuplet && w.tuplet.normalType === undefined) delete g.tuplet.normalType;
        }
      }
      expect(got, tag).toEqual(want);
    }
  });
});
