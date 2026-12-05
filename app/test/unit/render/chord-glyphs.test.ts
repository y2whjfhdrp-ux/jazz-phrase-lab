// E2：楽譜の上のコード名は、△・♭・♯を図形で描く（iPadのダークで記号の文字が黒くなる対策）
import { describe, expect, it } from 'vitest';
import { SHAPES, splitChordText } from '../../../src/render/chord-glyphs';

describe('splitChordText', () => {
  it('記号のところで分け、記号は図形の名前を持つ。øは文字のまま、°は○の図形', () => {
    expect(splitChordText('B♭△7(♯11)')).toEqual([
      { text: 'B' },
      { text: '♭', shape: '♭' },
      { text: '△', shape: '△' },
      { text: '7(' },
      { text: '♯', shape: '♯' },
      { text: '11)' },
    ]);
    expect(splitChordText('Bø7')).toEqual([{ text: 'Bø7' }]);
    expect(splitChordText('C°7')).toEqual([{ text: 'C' }, { text: '°', shape: '°' }, { text: '7' }]);
  });
  it('ダブル♭・ダブル♯も図形で描ける', () => {
    expect(SHAPES['𝄫']!.paths).toHaveLength(4);
    expect(splitChordText('B𝄫')).toEqual([{ text: 'B' }, { text: '𝄫', shape: '𝄫' }]);
  });
});
