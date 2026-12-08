// 編集の芯への乱数テスト（Phase 1コードレビューで使ったものを常設にした。Phase 2設計§1）。
// 全種類（Phase 1の27種類＋Phase 3の score.transpose）のコマンドを、でたらめな引数でX01〜X05と空の楽譜に当て続け、次の約束が破られないかを見る。
//   ・apply は例外を投げない（断るときは ok: false と理由）
//   ・成功した結果は楽譜の約束（checkScore）に通り、通常小節は16以下
//   ・元の楽譜は書き換えない（断ったときも成功したときも）
//   ・返した区間は楽譜の中を指す
// 乱数は種（seed）から決まった順に出るので、失敗したら同じ手順で再現できる。合計で約4秒。
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import { OWNER, type Command } from '../../../src/core/edit/commands';
import { copyClip } from '../../../src/core/edit/handlers/a5-clip';
import { checkScore, parseScore } from '../../../src/core/model/check';
import type { Pitch, Score } from '../../../src/core/model/score';
import { METERS } from '../../../src/core/model/tick';
import { FIXTURE_NAMES, emptyScore, loadFixture } from './fixtures';

const ALL_TYPES = Object.values(OWNER).flat();
// 画面で選べる音価（付点を含む）。連符は tuplet.make で作る
const LENS = [3840, 2880, 1920, 1440, 960, 720, 480, 360, 240, 180, 120];
const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const KINDS = ['major-seventh', 'minor-seventh', 'dominant', 'half-diminished', 'diminished-seventh', 'major', 'none'];

/** 決まった順に出る乱数（mulberry32） */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T,>(xs: readonly T[]): T => xs[int(xs.length)]!;
  return { int, pick, bool: () => next() < 0.5 };
}
type Rng = ReturnType<typeof rng>;

function randomCommand(s: Score, r: Rng, clip: ReturnType<typeof copyClip> | null): Command {
  const total = s.measures.at(-1)!.at + s.measures.at(-1)!.len;
  const notes = s.events;
  const pitched = notes.filter((e) => e.pitch);
  const anyId = () => (r.int(10) === 0 ? 'nothing' : (r.pick(notes)?.id ?? 'nothing'));
  const pitchId = () => (pitched.length ? r.pick(pitched).id : anyId());
  const pitch = (): Pitch => ({ step: r.pick(STEPS), alter: r.int(5) - 2, octave: 2 + r.int(5) });
  // 位置は画面で選べるところ：音の頭・終わり、または32分音符（120）の格子。ときどき楽譜の外も
  const edges = [...new Set(notes.flatMap((e) => [e.at, e.at + e.len]))];
  const at = () => (r.int(3) ? r.pick(edges) : r.int(Math.floor((total + 960) / 120)) * 120);
  const mode = (): 'insert' | 'overwrite' => (r.bool() ? 'insert' : 'overwrite');
  const mi = () => r.int(s.measures.length + 1);
  const key = () => ({ tonic: { step: r.pick(STEPS), alter: r.int(3) - 1 }, mode: r.bool() ? 'major' : 'minor' }) as const;
  const type = r.pick(ALL_TYPES);
  switch (type) {
    case 'note.enter':
      return { type, at: at(), len: r.pick(LENS), pitch: r.int(4) ? pitch() : null, mode: mode() };
    case 'note.delete':
      return { type, ids: [anyId()], mode: mode() };
    case 'note.setPitch':
      return { type, id: anyId(), pitch: pitch() };
    case 'note.shift':
      return { type, ids: [pitchId()], by: r.bool() ? 'semitone' : 'octave', dir: r.bool() ? 1 : -1 };
    case 'note.setLength':
      return { type, id: anyId(), len: r.pick(LENS), mode: mode() };
    case 'measure.add':
      return { type, after: r.int(s.measures.length + 1) - 1, count: 1 + r.int(2) };
    case 'measure.delete':
      return { type, index: mi() };
    case 'tie.toggle':
      return { type, id: pitchId() };
    case 'tuplet.make':
      return { type, at: at(), unit: r.pick([480, 240, 960]), actual: r.pick([3, 5, 6]), normal: r.pick([2, 4]) };
    case 'tuplet.remove': {
      const g = notes.find((e) => e.tuplet)?.tuplet?.group;
      return { type, group: g && r.int(4) ? g : 'nothing' };
    }
    case 'grace.add':
      return { type, id: pitchId(), pitch: pitch(), slash: r.bool() };
    case 'grace.remove': {
      const g = notes.flatMap((e) => e.graces ?? []);
      return { type, graceId: g.length && r.int(4) ? r.pick(g).id : 'nothing' };
    }
    case 'artic.toggle':
      return { type, ids: [pitchId()], artic: r.pick(['accent', 'staccato', 'tenuto'] as const) };
    case 'slur.add':
      return { type, from: pitchId(), to: pitchId() };
    case 'slur.remove': {
      const sl = s.slurs.length && r.int(4) ? r.pick(s.slurs) : { from: pitchId(), to: pitchId() };
      return { type, from: sl.from, to: sl.to };
    }
    case 'note.respell':
      return { type, id: pitchId(), pitch: pitch() };
    case 'measure.setTime':
      return { type, index: mi(), time: r.pick(METERS) };
    case 'measure.setKey':
      return { type, index: mi(), fifths: r.int(15) - 7 };
    case 'measure.setBeams':
      return { type, index: mi(), beams: r.bool() ? null : [r.pick([960, 1440, 480]), r.pick([960, 1440, 480])] };
    case 'score.setPickup':
      return { type, len: r.int(3) ? r.pick([480, 960, 1440, 1920, 4000]) : null };
    case 'score.setClef':
      return { type, clef: r.bool() ? 'treble' : 'bass' };
    case 'measure.setAnalysisKey':
      return { type, index: mi(), key: r.int(4) ? key() : null };
    case 'score.setReferenceKey':
      return { type, key: r.int(4) ? key() : null };
    case 'chord.set':
      return { type, at: at(), chord: { root: { step: r.pick(STEPS), alter: r.int(3) - 1 }, kind: r.pick(KINDS) } };
    case 'chord.delete':
      return { type, id: s.chords.length && r.int(4) ? r.pick(s.chords).id : 'nothing' };
    case 'range.delete': {
      // 区間は画面では音の端から端（selectionSpan）
      const [a, b] = [r.pick(edges), r.pick(edges)].sort((x, y) => x - y);
      return { type, from: a!, to: b!, mode: mode() };
    }
    case 'score.transpose':
      // Phase 3 T2（でたらめな音程。書けない高さなら断る）
      return { type, interval: { steps: r.int(13) - 6, semitones: r.int(23) - 11 }, octave: r.int(5) - 2 };
    case 'clip.paste':
      // コピーできていればそれを、なければ1音だけのクリップ
      return { type, at: at(), mode: mode(), clip: clip && !('ok' in clip) ? clip : { len: 960, notes: [{ at: 0, len: 960, pitch: pitch() }], chords: [] } };
  }
}

function idsIn(s: Score) {
  return new Set([...s.events.flatMap((e) => [e.id, ...(e.graces ?? []).map((g) => g.id)]), ...s.chords.map((c) => c.id)]);
}

function run(start: Score, seed: number, steps: number) {
  const r = rng(seed);
  let s = start;
  let clip: ReturnType<typeof copyClip> | null = null;
  let ok = 0;
  let stale = 0;
  const seen = new Set<string>();
  for (let i = 0; i < steps; i++) {
    const c = randomCommand(s, r, clip);
    seen.add(c.type);
    const before = JSON.stringify(s);
    const where = `seed ${seed} 手${i} ${JSON.stringify(c).slice(0, 300)}`;
    let res: ReturnType<typeof apply>;
    try {
      res = apply(s, c);
    } catch (e) {
      throw new Error(`例外：${where}：${(e as Error).stack}`);
    }
    if (JSON.stringify(s) !== before) throw new Error(`元の楽譜を書き換えた：${where}`);
    if (!res.ok) {
      if (!res.message) throw new Error(`理由のない断り：${where}`);
      continue;
    }
    const problems = checkScore(res.score);
    if (problems.length) throw new Error(`約束破り：${where}：${problems[0]!.message}`);
    if (res.score.measures.filter((m) => !m.pickup).length > 16) throw new Error(`17小節以上：${where}`);
    const sel = res.selection;
    const total = res.score.measures.at(-1)!.at + res.score.measures.at(-1)!.len;
    if (sel.kind === 'range' && (sel.from < 0 || sel.to > total || sel.from > sel.to)) throw new Error(`区間が楽譜の外：${where}`);
    // F0で見つけた小さな食い違い（楽譜は壊れないので、ここでは数えるだけ。直すかは後で決める）：
    //   ・音を選んだ選択（items）が、長さを変える・タイで音が分け直されたあと、もう無い音のIDを指すことがある
    //   ・楽譜の終わりで挿入すると（はみ出した分は消える）、カーソルが楽譜の終わりより後ろになる
    if (sel.kind === 'items' && sel.ids.some((id) => !idsIn(res.score).has(id))) stale++;
    if (sel.kind === 'cursor' && (sel.at < 0 || sel.at > total)) stale++;
    s = res.score;
    ok++;
    // ときどきコピーしておく（貼り付けに使う）
    if (r.int(8) === 0) {
      const e = s.events.map((x) => [x.at, x.at + x.len]).flat();
      const [a, b] = [r.pick(e), r.pick(e)].sort((x, y) => x - y);
      if (a! < b!) clip = copyClip(s, a!, b!);
    }
  }
  return { ok, seen, stale };
}

describe('編集の芯への乱数テスト（常設）', () => {
  const starts: [string, () => Score][] = [
    ['空の4/4', () => emptyScore('4/4', 4)],
    ['空の7/8・弱起', () => emptyScore('7/8', 3, 1440)],
    ...FIXTURE_NAMES.map((nm): [string, () => Score] => [
      nm,
      () => {
        const p = parseScore(loadFixture(nm));
        if (!p.ok) throw new Error(nm);
        return p.score;
      },
    ]),
  ];
  it.each(starts)('%s：3つの種で約1,000手ずつ、約束を破らない', (_, make) => {
    const types = new Set<string>();
    for (const seed of [1, 2, 3]) {
      const { ok, seen } = run(make(), seed, 1000);
      seen.forEach((t) => types.add(t));
      expect(ok).toBeGreaterThan(100);
    }
    // 27種類すべてを試している
    expect([...ALL_TYPES].filter((t) => !types.has(t))).toEqual([]);
  });
});
