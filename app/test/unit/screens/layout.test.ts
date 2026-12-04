// C3：右パネル・下のシートの文と、表示設定の読み書き
import { describe, expect, it } from 'vitest';
import { newScore } from '../../../src/core/model/new-score';
import type { Score } from '../../../src/core/model/score';
import { describeSelection, placeName } from '../../../src/screens/selection-info';
import { defaultView, readView } from '../../../src/screens/view-settings';

const withNotes = (): Score => {
  const s = newScore();
  s.events = [
    { id: 'a', at: 0, len: 960, pitch: { step: 'E', alter: -1, octave: 4 } },
    { id: 'b', at: 960, len: 480, rest: true },
    { id: 'c', at: 1440, len: 2400, pitch: { step: 'C', alter: 0, octave: 5 }, tie: { start: true, stop: false } },
    { id: 'd', at: 3840, len: 480, pitch: { step: 'C', alter: 0, octave: 5 }, tie: { start: false, stop: true } },
    ...s.events.slice(1).map((e) => (e.at === 3840 ? { ...e, id: 'r2', at: 4320, len: 3360, measureRest: undefined } : e)),
  ];
  return s;
};

describe('選んでいる場所の文', () => {
  it('小節と拍（4/4）', () => {
    const s = newScore();
    expect(placeName(s, 0)).toBe('1小節 1拍');
    expect(placeName(s, 960 * 2)).toBe('1小節 3拍');
    expect(placeName(s, 3840 + 480)).toBe('2小節 1.5拍');
  });
  it('8分の拍子は8分で数える', () => {
    expect(placeName(newScore('6/8'), 480 * 4)).toBe('1小節 5拍');
  });
  it('弱起は「弱起」、次の小節が1小節目。拍は小節の終わりに寄せて数える', () => {
    const s = newScore();
    s.measures = [{ at: 0, len: 960, time: '4/4', pickup: true }, ...s.measures.map((m) => ({ ...m, at: m.at + 960 }))];
    expect(placeName(s, 0)).toBe('弱起 4拍');
    expect(placeName(s, 960)).toBe('1小節 1拍');
  });
  it('選んだ音：音名・長さ（タイは合わせた長さ）・場所', () => {
    const s = withNotes();
    expect(describeSelection(s, { kind: 'items', ids: ['a'] })).toEqual({ title: '選んだ音', lines: ['E♭4・4分（1小節 1拍）'] });
    expect(describeSelection(s, { kind: 'items', ids: ['c', 'b'] }).lines).toEqual([
      'C5・付点2分（1小節 2.5拍）',
      '休符・8分（1小節 2拍）',
    ]);
  });
  it('カーソルと区間', () => {
    const s = newScore();
    expect(describeSelection(s, { kind: 'cursor', at: 960 })).toEqual({ title: '入力カーソル', lines: ['1小節 2拍'] });
    expect(describeSelection(s, { kind: 'range', from: 0, to: 3840 }).lines).toEqual(['1小節 1拍 から', '2小節 1拍 の前まで']);
  });
});

describe('表示設定', () => {
  const mem = (v: string | null) => ({ getItem: () => v });
  it('最初の値：iPadは150%・鍵盤を開く、PCは100%・鍵盤を閉じる', () => {
    expect(defaultView(true)).toEqual({ layout: 'wrap', zoom: 1.5, pianoOpen: true });
    expect(defaultView(false)).toEqual({ layout: 'wrap', zoom: 1, pianoOpen: false });
  });
  it('覚えた値を読む。おかしな値・壊れた文字は最初の値にする', () => {
    expect(readView(false, mem('{"layout":"line","zoom":0.75,"pianoOpen":true}'))).toEqual({ layout: 'line', zoom: 0.75, pianoOpen: true });
    expect(readView(true, mem('{"layout":"x","zoom":3}'))).toEqual(defaultView(true));
    expect(readView(true, mem('{壊れた'))).toEqual(defaultView(true));
    expect(readView(false, mem(null))).toEqual(defaultView(false));
  });
});
