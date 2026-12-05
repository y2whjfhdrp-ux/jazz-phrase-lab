// E2：楽譜に描くコード名の記号には「文字として描いて」の印（U+FE0E）を付ける（iPadのダークで記号が黒くなる対策）
import { describe, expect, it } from 'vitest';
import { forDrawing, withoutTextStyle } from '../../../src/render/chord-text';

describe('forDrawing', () => {
  it('♭・♯・△の後ろにだけ印を付け、外せば元に戻る', () => {
    const s = forDrawing('B♭△7(♯11)');
    expect(s).toBe('B♭︎△︎7(♯︎11)');
    expect(withoutTextStyle(s)).toBe('B♭△7(♯11)');
  });
  it('2回通しても印は1つ。記号のない文字は変えない', () => {
    expect(forDrawing(forDrawing('E♭-7'))).toBe('E♭︎-7');
    expect(forDrawing('G7')).toBe('G7');
  });
});
