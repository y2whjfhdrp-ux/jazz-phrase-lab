// Phase 3 T2：移調の画面の計算（設計§4.2〜4.5）と、上書きのコマンド score.transpose。
// 移調の計算そのもの（綴り・調号）はT1の transpose.test.ts が確かめている。ここは「設定 → 練習タブの楽譜」「上書き」「別名保存」。
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import { checkScore, parseScore } from '../../../src/core/model/check';
import type { KeyName, Score } from '../../../src/core/model/score';
import { referenceKeyOf } from '../../../src/core/transpose';
import { DEFAULT_PRACTICE } from '../../../src/practice/settings';
import {
  copyTitle,
  intervalOf,
  keyLabel,
  NO_TRANSPOSE,
  noticeText,
  overwriteCommand,
  respellChoices,
  saveTransposedCopy,
  targetKeys,
  transposeView,
  withRespell,
} from '../../../src/practice/transpose-view';
import { createLocalStore } from '../../../src/storage/local';
import { emptyMeta } from '../../../src/storage/types';
import { emptyScore, loadFixture, P } from '../core/fixtures';
import { phrase } from '../storage/helpers';

const K = (s: string): KeyName => {
  const minor = s.endsWith('m');
  const t = minor ? s.slice(0, -1) : s;
  return { tonic: { step: t[0] as 'C', alter: t[1] === '#' ? 1 : t[1] === 'b' ? -1 : 0 }, mode: minor ? 'minor' : 'major' };
};
const fixture = (name: 'X01' | 'X02' | 'X03' | 'X04' | 'X05'): Score => {
  const r = parseScore(loadFixture(name));
  if (!r.ok) throw new Error('譜例が読めません');
  return r.score;
};
/** F長調（調号♭1）、1小節目に F4 A4 C5 B♭4、コード F7 */
function inF(referenceKey: KeyName | null = null): Score {
  const s = emptyScore('4/4', 2);
  s.keys = [{ measure: 0, fifths: -1 }];
  s.referenceKey = referenceKey;
  s.events = [
    { id: 'a', at: 0, len: 960, pitch: P('F4') },
    { id: 'b', at: 960, len: 960, pitch: P('A4') },
    { id: 'c', at: 1920, len: 960, pitch: P('C5') },
    { id: 'd', at: 2880, len: 960, pitch: P('Bb4') },
    { id: 'e', at: 3840, len: 3840, rest: true, measureRest: true },
  ];
  s.chords = [{ id: 'c1', at: 0, root: { step: 'F', alter: 0 }, kind: 'dominant' } as Score['chords'][number]];
  const r = parseScore(s);
  if (!r.ok) throw new Error(JSON.stringify(r.problems));
  return r.score;
}
const names = (s: Score) => s.events.filter((e) => e.pitch).map((e) => `${e.pitch!.step}${e.pitch!.alter === 1 ? '#' : e.pitch!.alter === -1 ? 'b' : ''}${e.pitch!.octave}`);

describe('移調先に選べるキー（§4.2）', () => {
  it('長調は調号7個以内の15キー。C から半音ずつ上、異名同音は並べる', () => {
    expect(targetKeys('major').map(keyLabel)).toEqual(['C', 'C♯', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B', 'C♭']);
  });
  it('短調も15キー（G♯m・D♯m・A♯m を含む）', () => {
    const ks = targetKeys('minor').map(keyLabel);
    expect(ks).toHaveLength(15);
    expect(ks).toEqual(expect.arrayContaining(['Am', 'G♯m', 'A♭m', 'D♯m', 'E♭m', 'A♯m', 'B♭m']));
  });
});

describe('一時移調の楽譜（§4.3）', () => {
  it('元のままなら楽譜は作らない（正本をそのまま見せる）', () => {
    const v = transposeView(inF(), NO_TRANSPOSE);
    expect(v).toMatchObject({ ok: true, score: null, key: K('F') });
  });

  it('基準キーF → B♭ は完全4度上。音符・コード・調号・基準キーがそろって動き、正本は変わらない', () => {
    const s = inF(K('F'));
    const before = structuredClone(s);
    const v = transposeView(s, { key: K('Bb'), semitones: 0, octave: 0 });
    if (!v.ok || !v.score) throw new Error('移調できません');
    expect(v.interval).toEqual({ steps: 3, semitones: 5 });
    expect(names(v.score)).toEqual(['Bb4', 'D5', 'F5', 'Eb5']);
    expect(v.score.chords[0]!.root).toEqual({ step: 'B', alter: -1 });
    expect(v.score.keys).toEqual([{ measure: 0, fifths: -2 }]);
    expect(v.score.referenceKey).toEqual(K('Bb'));
    expect(v.key).toEqual(K('Bb'));
    expect(v.score.events.map((e) => e.id)).toEqual(s.events.map((e) => e.id));
    expect(s).toEqual(before);
  });

  it('基準キーが未設定なら最初の調号の長調から（F）。未設定のまま、移った先のキーは調号から分かる', () => {
    const v = transposeView(inF(), { key: K('G'), semitones: 0, octave: 0 });
    if (!v.ok || !v.score) throw new Error('移調できません');
    expect(v.interval).toEqual({ steps: 1, semitones: 2 });
    expect(v.score.referenceKey).toBeNull();
    expect(v.key).toEqual(K('G'));
  });

  it('AT-32：調号（F）と違う基準キー（Dm）でも、基準キーから移調する', () => {
    const v = transposeView(inF(K('Dm')), { key: K('Em'), semitones: 0, octave: 0 });
    if (!v.ok || !v.score) throw new Error('移調できません');
    expect(v.interval).toEqual({ steps: 1, semitones: 2 });
    expect(v.score.referenceKey).toEqual(K('Em'));
    expect(v.score.keys[0]!.fifths).toBe(1);
  });

  it('AT-06：全12キーへ。基準キーと調号が選んだキーになり、近いほうへ動く（−5〜＋6半音）', () => {
    const s = inF(K('F'));
    const seen = new Set<number>();
    for (const k of targetKeys('major')) {
      const v = transposeView(s, { key: k, semitones: 0, octave: 0 });
      if (!v.ok) throw new Error(v.message);
      expect(v.key).toEqual(k);
      if (v.score) {
        expect(v.score.referenceKey).toEqual(k);
        expect(checkScore(v.score)).toEqual([]);
      }
      expect(v.interval.semitones).toBeGreaterThanOrEqual(-5);
      expect(v.interval.semitones).toBeLessThanOrEqual(6);
      seen.add((((v.interval.semitones % 12) + 12) % 12));
    }
    expect(seen.size).toBe(12);
  });

  it('半音の数でも選べる（＋2＝G、−1＝E）。0なら元のまま', () => {
    const s = inF();
    expect(transposeView(s, { key: null, semitones: 2, octave: 0 })).toMatchObject({ ok: true, key: K('G') });
    expect(transposeView(s, { key: null, semitones: -1, octave: 0 })).toMatchObject({ ok: true, key: K('E') });
    expect(intervalOf(s, NO_TRANSPOSE)).toEqual({ steps: 0, semitones: 0 });
  });

  it('オクターブ（§4.4）：キーはそのまま、音だけ1オクターブ上', () => {
    const v = transposeView(inF(), { key: null, semitones: 0, octave: 1 });
    if (!v.ok || !v.score) throw new Error('移調できません');
    expect(names(v.score)).toEqual(['F5', 'A5', 'C6', 'Bb5']);
    expect(v.key).toEqual(K('F'));
  });

  it('加線4本以上になると知らせる（オクターブを動かせます）', () => {
    const v = transposeView(inF(), { key: null, semitones: 0, octave: 2 });
    if (!v.ok) throw new Error(v.message);
    const n = v.notices.find((x) => x.kind === 'ledger-lines');
    expect(n).toBeTruthy();
    expect(noticeText(n!)).toMatch(/オクターブを下げられます/);
  });

  it('楽譜に書けない高さなら、断って理由を返す（楽譜は作らない）', () => {
    const s = inF();
    s.events[0]!.pitch = P('C8');
    const v = transposeView(s, { key: null, semitones: 0, octave: 2 });
    expect(v).toMatchObject({ ok: false, message: expect.stringMatching(/書けない高さ/) });
  });

  it('移調は常に正本から：E → F♯ → G を順に選んでも、正本から G を選んだのと同じ', () => {
    const s = fixture('X01');
    const direct = transposeView(s, { key: K('G'), semitones: 0, octave: 0 });
    transposeView(s, { key: K('E'), semitones: 0, octave: 0 });
    transposeView(s, { key: K('F#'), semitones: 0, octave: 0 });
    expect(transposeView(s, { key: K('G'), semitones: 0, octave: 0 })).toEqual(direct);
  });
});

describe('一時の綴り直し（§4.5、AT-33）', () => {
  it('候補は同じ高さのほかの書き方', () => {
    expect(respellChoices(P('Eb5'))).toEqual([P('D#5'), { step: 'F', alter: -2, octave: 5 }]);
  });

  it('移調した楽譜の上で綴りだけ変える。高さは同じ、正本は変わらない。同じ音の手直しは置き換え', () => {
    const s = inF(K('F'));
    const t = { key: K('Bb'), semitones: 0, octave: 0 };
    let list = withRespell([], { id: 'd', pitch: P('C5') });
    list = withRespell(list, { id: 'd', pitch: P('D#5') });
    expect(list).toEqual([{ id: 'd', pitch: P('D#5') }]);
    const v = transposeView(s, t, list);
    if (!v.ok || !v.score) throw new Error('移調できません');
    expect(names(v.score)).toEqual(['Bb4', 'D5', 'F5', 'D#5']);
    expect(names(s)).toEqual(['F4', 'A4', 'C5', 'Bb4']);
  });

  it('移調しないままでも綴り直しはできる（元のキーで A♯4）', () => {
    const v = transposeView(inF(), NO_TRANSPOSE, [{ id: 'd', pitch: P('A#4') }]);
    if (!v.ok || !v.score) throw new Error('楽譜が作れません');
    expect(names(v.score)).toEqual(['F4', 'A4', 'C5', 'A#4']);
  });

  it('高さの違う手直しは断る', () => {
    const v = transposeView(inF(), NO_TRANSPOSE, [{ id: 'd', pitch: P('B4') }]);
    expect(v.ok).toBe(false);
  });
});

describe('上書き score.transpose（§4.3）', () => {
  it('一時移調と綴り直しをそのまま正本にする（練習タブで見ていた楽譜と同じ）', () => {
    const s = inF(K('F'));
    const t = { key: K('Bb'), semitones: 0, octave: -1 };
    const respell = [{ id: 'd', pitch: P('D#4') }];
    const v = transposeView(s, t, respell);
    if (!v.ok || !v.score) throw new Error('移調できません');
    const cmd = overwriteCommand(s, t, respell);
    expect(cmd).toEqual({ type: 'score.transpose', interval: { steps: 3, semitones: 5 }, octave: -1, respell });
    const r = apply(s, cmd);
    if (!r.ok) throw new Error(r.message);
    expect(r.score).toEqual(v.score);
    expect(r.selection).toEqual({ kind: 'cursor', at: 0 });
  });

  it('上書きした後は、その楽譜が新しい正本。元のキーへの一時移調はもう要らない', () => {
    const s = inF(K('F'));
    const r = apply(s, overwriteCommand(s, { key: K('Eb'), semitones: 0, octave: 0 }));
    if (!r.ok) throw new Error(r.message);
    expect(referenceKeyOf(r.score).key).toEqual(K('Eb'));
    expect(transposeView(r.score, NO_TRANSPOSE)).toMatchObject({ ok: true, score: null, key: K('Eb') });
  });

  it('X01〜X05を12キーへ上書きしても、楽譜の約束を破らない', () => {
    for (const name of ['X01', 'X02', 'X03', 'X04', 'X05'] as const) {
      const s = fixture(name);
      for (let semi = -5; semi <= 6; semi++) {
        const r = apply(s, overwriteCommand(s, { key: null, semitones: semi, octave: 0 }));
        if (!r.ok) throw new Error(`${name} ${semi}: ${r.message}`);
        expect(checkScore(r.score)).toEqual([]);
      }
    }
  });

  it('音程として書けない組（2度なのに7半音下 など）は断る（乱数テストで見つけた）', () => {
    const r = apply(inF(), { type: 'score.transpose', interval: { steps: 1, semitones: -7 }, octave: 1 });
    expect(r).toMatchObject({ ok: false, code: 'transpose' });
  });

  it('移調できないときは断り、楽譜は変えない', () => {
    const s = inF();
    s.events[0]!.pitch = P('C8');
    const r = apply(s, overwriteCommand(s, { key: null, semitones: 0, octave: 2 }));
    expect(r).toMatchObject({ ok: false, code: 'transpose' });
  });
});

describe('別名保存（§4.3）', () => {
  it('名前の候補は「元の名前（B♭）」。前に付けたキーは付け替える', () => {
    expect(copyTitle('Donna Lee 2-5', K('Bb'))).toBe('Donna Lee 2-5（B♭）');
    expect(copyTitle('Donna Lee 2-5（B♭）', K('F#m'))).toBe('Donna Lee 2-5（F♯m）');
  });

  it('移調した楽譜で新しいフレーズを作る。メタデータ・タグ・参考音源を写し、同期は送信待ち。元は変えない', async () => {
    const store = createLocalStore(`t2-${Date.now()}`);
    const src = phrase('src', '2026-12-08T00:00:00.000Z', inF(K('F')));
    src.meta = { ...emptyMeta(), performer: 'Charlie Parker', tags: ['ii-V'], references: [{ url: 'https://example.com/a', start: 12, note: '' }] } as typeof src.meta;
    src.sync = { rev: 5, dirty: false, pendingOp: null, conflict: false };
    await store.save(src);
    const v = transposeView(src.score, { key: K('Bb'), semitones: 0, octave: 0 });
    if (!v.ok || !v.score) throw new Error('移調できません');
    const made = await saveTransposedCopy(store, src, v.score, copyTitle(src.title, v.key), { newId: () => 'copy1', now: () => new Date('2026-12-09T00:00:00Z') });
    const got = (await store.get('copy1'))!.phrase;
    expect(made.id).toBe('copy1');
    expect(got.title).toBe('フレーズ src（B♭）');
    expect(got.score).toEqual(v.score);
    expect(got.meta.performer).toBe('Charlie Parker');
    expect(got.meta.tags).toEqual(['ii-V']);
    expect(got.meta.references).toEqual(src.meta.references);
    expect(got.sync).toMatchObject({ rev: 0, dirty: true });
    expect(got.createdAt).toBe('2026-12-09T00:00:00.000Z');
    expect((await store.get('src'))!.phrase.score).toEqual(src.score);
    store.close();
  });
});

describe('一時移調の設定の形（practice/settings.ts、P2が覚える）', () => {
  it('既定は元のまま', () => {
    expect(DEFAULT_PRACTICE.transpose).toEqual(NO_TRANSPOSE);
  });
});
