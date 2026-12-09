// E5：音色の直し（余韻・強弱の揺れ）の聴き比べの切り替え。URLに ?tone=… を付けたときだけ変わる
import { describe, expect, it } from 'vitest';
import { DEFAULT_TONE, toneFromUrl } from '../../../src/audio/tone-flag';

describe('toneFromUrl（?tone の読み取り）', () => {
  it('ふだんの音は「余韻＋強弱」（E5の聴き比べで決めた）', () => {
    expect(DEFAULT_TONE).toEqual({ release: true, dynamics: true });
  });
  it('付いていなければ既定（DEFAULT_TONE）', () => {
    expect(toneFromUrl('')).toEqual(DEFAULT_TONE);
    expect(toneFromUrl('?perf')).toEqual(DEFAULT_TONE);
    expect(toneFromUrl('#/phrase/abc/practice')).toEqual(DEFAULT_TONE);
  });
  it('all・release・dynamics・off の4つ', () => {
    expect(toneFromUrl('?tone=all')).toEqual({ release: true, dynamics: true });
    expect(toneFromUrl('?tone=release')).toEqual({ release: true, dynamics: false });
    expect(toneFromUrl('?tone=dynamics')).toEqual({ release: false, dynamics: true });
    expect(toneFromUrl('?tone=off')).toEqual({ release: false, dynamics: false });
  });
  it('ほかの指定と並んでいても、#の後ろに書かれていても読む', () => {
    expect(toneFromUrl('?perf&tone=release')).toEqual({ release: true, dynamics: false });
    expect(toneFromUrl('#/phrase/x/practice?tone=dynamics')).toEqual({ release: false, dynamics: true });
  });
  it('知らない値は既定のまま（打ち間違いで止まらない）', () => {
    expect(toneFromUrl('?tone=loud')).toEqual(DEFAULT_TONE);
    expect(toneFromUrl('?tones=all')).toEqual(DEFAULT_TONE);
  });
});
