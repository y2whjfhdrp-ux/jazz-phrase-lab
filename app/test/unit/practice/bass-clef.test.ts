// 練習タブで低い音域だけヘ音記号で見せる（Phase 5の作業表外の追加、2026-12-10 守谷さん了解）。
// - 移調・オクターブを動かしているとき、元がト音記号で、見せる楽譜の高さ（一番低い音と一番高い音の真ん中）が C4 より低ければヘ音記号
// - 正本・上書きのコマンド・別名保存の楽譜の記号は変えない
// - 加線4本以上の知らせは、見せる記号で数える
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { parseScore } from '../../../src/core/model/check';
import type { Score } from '../../../src/core/model/score';
import { ledgerNotices } from '../../../src/core/transpose';
import type { TransposeSetting } from '../../../src/practice/settings';
import { displayClef, NO_TRANSPOSE, overwriteCommand, saveTransposedCopy, transposeView } from '../../../src/practice/transpose-view';
import { createLocalStore } from '../../../src/storage/local';
import { phrase as makePhrase } from '../storage/helpers';
import { emptyScore, P } from '../core/fixtures';

function line(pitches: string[], clef: Score['clef'] = 'treble'): Score {
  const bars = Math.ceil(pitches.length / 4);
  const s = emptyScore('4/4', bars);
  s.clef = clef;
  s.events = pitches.map((p, i) => ({ id: `n${i}`, at: i * 960, len: 960, pitch: P(p) }));
  for (let i = pitches.length; i < bars * 4; i++) s.events.push({ id: `r${i}`, at: i * 960, len: 960, rest: true });
  const r = parseScore(s);
  if (!r.ok) throw new Error(JSON.stringify(r.problems));
  return r.score;
}
const oct = (octave: number, t: Partial<TransposeSetting> = {}): TransposeSetting => ({ ...NO_TRANSPOSE, octave, ...t });
const shown = (s: Score, t: TransposeSetting) => {
  const v = transposeView(s, t);
  if (!v.ok) throw new Error(v.message);
  return v;
};

describe('見せる記号の決まり displayClef', () => {
  it('ト音記号で、真ん中が C4 より低ければヘ音記号', () => {
    expect(displayClef(line(['C3', 'G3']))).toBe('bass'); // 真ん中 51.5
    expect(displayClef(line(['B3', 'C4']))).toBe('bass'); // 真ん中 59.5
    expect(displayClef(line(['C4', 'C4']))).toBe('treble'); // 真ん中 60 ちょうどはト音のまま
    expect(displayClef(line(['C4', 'E5']))).toBe('treble');
  });
  it('ヘ音記号の楽譜は高くてもヘ音のまま（逆向きはしない）。音がなければ元のまま', () => {
    expect(displayClef(line(['C5', 'G5'], 'bass'))).toBe('bass');
    expect(displayClef(emptyScore('4/4', 1))).toBe('treble');
  });
});

describe('練習タブの楽譜 transposeView', () => {
  const phrase = line(['C5', 'E5', 'G5', 'C6']); // サックスで吹くような高さ

  it('2オクターブ下げて C4 より低くなったらヘ音記号で見せる。正本は変えない', () => {
    const v = shown(phrase, oct(-2));
    expect(v.score!.clef).toBe('bass');
    expect(phrase.clef).toBe('treble');
  });
  it('1オクターブ下げても C4 以上ならト音記号のまま', () => {
    expect(shown(phrase, oct(-1)).score!.clef).toBe('treble');
  });
  it('移調していないときは、低くても元の記号のまま（編集タブと同じ見た目）', () => {
    const low = line(['C3', 'E3', 'G3']);
    expect(shown(low, NO_TRANSPOSE).score).toBeNull();
    // 半音でも動かせば、低いのでヘ音記号
    expect(shown(low, oct(0, { semitones: -1 })).score!.clef).toBe('bass');
  });
  it('上書きのコマンドは記号を含まない（正本の記号は変わらない）', () => {
    expect(overwriteCommand(phrase, oct(-2))).toEqual({ type: 'score.transpose', interval: { steps: 0, semitones: 0 }, octave: -2 });
  });
  it('別名保存は元の記号（ト音）のまま。音の高さは見せた楽譜と同じ', async () => {
    const store = createLocalStore(`bass-clef-${Date.now()}`);
    const src = makePhrase('src', '2026-12-10T00:00:00.000Z', phrase);
    await store.save(src);
    const v = shown(phrase, oct(-2));
    await saveTransposedCopy(store, src, v.score!, 'copy', { newId: () => 'copy1' });
    const got = (await store.get('copy1'))!.phrase;
    expect(got.score.clef).toBe('treble');
    expect(got.score.events).toEqual(v.score!.events);
    expect(v.score!.clef).toBe('bass'); // 見せた楽譜は変えない
    store.close();
  });
  it('加線の知らせは見せる記号で数える：ヘ音記号にしたら「下に加線が多い」は出ない', () => {
    // C5〜C6 を2オクターブ下げると C3〜C4。ト音記号なら C3 は加線4本以上（D3以下）だが、ヘ音記号なら加線なし
    const v = shown(phrase, oct(-2));
    expect(v.notices.filter((n) => n.kind === 'ledger-lines')).toEqual([]);
  });
  it('ヘ音記号でも加線4本以上なら知らせる（とても低い音）', () => {
    const v = shown(line(['E2', 'G2', 'C3']), oct(-2)); // E0〜C1
    const n = v.notices.find((x) => x.kind === 'ledger-lines');
    expect(v.score!.clef).toBe('bass');
    expect(n).toMatchObject({ kind: 'ledger-lines', dir: 'down' });
  });
});

describe('加線の知らせ ledgerNotices', () => {
  it('楽譜の記号で数える', () => {
    const s = line(['C3', 'D3', 'E3']);
    expect(ledgerNotices(s)).toEqual([{ kind: 'ledger-lines', ids: ['n0', 'n1'], dir: 'down' }]);
    expect(ledgerNotices({ ...s, clef: 'bass' })).toEqual([]);
  });
});
