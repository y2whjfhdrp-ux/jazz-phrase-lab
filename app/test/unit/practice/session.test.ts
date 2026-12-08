// P2：練習タブの小さな状態（設定・一時移調した楽譜・選んだ音）と、再生の設定への読み替え
import { describe, expect, it } from 'vitest';
import { createPracticeSession } from '../../../src/practice/session';
import { beatUnitName, loopRange, measureLabels, playOptions, rangeFromSelection } from '../../../src/practice/play';
import { DEFAULT_PRACTICE, loadPractice } from '../../../src/practice/settings';
import { emptyScore } from '../core/fixtures';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

describe('練習タブの状態（session）', () => {
  it('開くとそのフレーズの設定を読み、変えると端末に覚える', () => {
    const mem = new MemoryStorage();
    const s = createPracticeSession(mem);
    s.getState().open('p1');
    expect(s.getState()).toMatchObject({ phraseId: 'p1', settings: DEFAULT_PRACTICE, view: null, picked: null });
    s.getState().setSettings({ bpm: 90, swing: 0.67 });
    expect(s.getState().settings).toMatchObject({ bpm: 90, swing: 0.67 });
    expect(loadPractice('p1', mem)).toMatchObject({ bpm: 90, swing: 0.67 });
    // 範囲の外は端に寄せる
    s.getState().setSettings({ bpm: 1000 });
    expect(s.getState().settings.bpm).toBe(320);
  });
  it('開き直すと、一時移調した楽譜・選んだ音は空に戻る（楽譜が編集タブで変わっているかもしれないので）', () => {
    const s = createPracticeSession(new MemoryStorage());
    s.getState().open('p1');
    s.getState().setView(emptyScore());
    s.getState().pick('n1');
    s.getState().open('p1');
    expect(s.getState()).toMatchObject({ view: null, picked: null });
  });
  it('開く前に設定を変えても、どこにも覚えない', () => {
    const mem = new MemoryStorage();
    const s = createPracticeSession(mem);
    s.getState().setSettings({ bpm: 77 });
    expect(mem.data.size).toBe(0);
  });
});

describe('ループの区間（小節→Tick）', () => {
  const score = emptyScore('4/4', 4, 960); // 弱起1拍＋4小節
  it('なし・全体・区間', () => {
    expect(loopRange(score, { kind: 'off' })).toBeNull();
    expect(loopRange(score, { kind: 'all' })).toEqual({ from: 0, to: 960 + 4 * 3840 });
    expect(loopRange(score, { kind: 'range', fromMeasure: 1, toMeasure: 2 })).toEqual({ from: 960, to: 960 + 2 * 3840 });
  });
  it('楽譜の小節が減っていたら、ある小節までに縮める', () => {
    expect(loopRange(score, { kind: 'range', fromMeasure: 3, toMeasure: 9 })).toEqual({ from: 960 + 2 * 3840, to: 960 + 4 * 3840 });
    expect(loopRange(score, { kind: 'range', fromMeasure: 7, toMeasure: 9 })).toEqual({ from: 960 + 3 * 3840, to: 960 + 4 * 3840 });
  });
  it('小節の呼び名：弱起は「弱起」、ほかは1から', () => {
    expect(measureLabels(score)).toEqual(['弱起', '1', '2', '3', '4']);
    expect(measureLabels(emptyScore('3/4', 2))).toEqual(['1', '2']);
  });
  it('編集タブで選んだ区間を、含む小節の範囲にする。何も選んでいなければ使えない', () => {
    expect(rangeFromSelection(score, { kind: 'range', from: 960 + 100, to: 960 + 3840 + 10 })).toEqual({ kind: 'range', fromMeasure: 1, toMeasure: 2 });
    expect(rangeFromSelection(score, { kind: 'range', from: 960, to: 960 + 3840 })).toEqual({ kind: 'range', fromMeasure: 1, toMeasure: 1 });
    expect(rangeFromSelection(score, { kind: 'cursor', at: 960 })).toBeNull();
    expect(rangeFromSelection(score, { kind: 'items', ids: [] })).toBeNull();
  });
});

describe('再生の設定への読み替え', () => {
  const score = emptyScore('4/4', 4);
  const s = { ...DEFAULT_PRACTICE, bpm: 150, swing: 0.62, metronome: false, countIn: 2 as const, loop: { kind: 'range' as const, fromMeasure: 1, toMeasure: 1 } };
  it('練習タブ：全部の設定を使う（区間ループは区間の頭から鳴る：予定係の決まり）', () => {
    expect(playOptions(score, s, 'practice')).toEqual({ bpm: 150, swing: 0.62, metronome: false, countIn: 2, loop: { from: 3840, to: 7680 } });
    expect(playOptions(score, { ...s, loop: { kind: 'off' } }, 'practice')).toEqual({ bpm: 150, swing: 0.62, metronome: false, countIn: 2, loop: null });
  });
  it('編集タブ：BPM・Swing・メトロノームだけ。カウントイン・ループは使わない', () => {
    expect(playOptions(score, s, 'edit')).toEqual({ bpm: 150, swing: 0.62, metronome: false, countIn: 0, loop: null });
  });
  it('BPMの拍の単位（POC-06）：x/4は四分、2/2は二分、6/8・9/8・12/8は付点四分、7/8は八分', () => {
    expect(beatUnitName('4/4')).toBe('四分音符');
    expect(beatUnitName('2/2')).toBe('二分音符');
    expect(beatUnitName('6/8')).toBe('付点四分音符');
    expect(beatUnitName('12/8')).toBe('付点四分音符');
    expect(beatUnitName('7/8')).toBe('八分音符');
  });
});
