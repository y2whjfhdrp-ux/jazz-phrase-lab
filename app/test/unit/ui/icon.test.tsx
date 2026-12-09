// @vitest-environment jsdom
// V2：アイコンの部品。名前で呼ぶと線の絵（SVG）が出る。飾りなので読み上げからは外す
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES, Icon } from '../../../src/ui/Icon';

describe('Icon', () => {
  it.each(ICON_NAMES)('%s は SVG を描く', (name) => {
    const { container } = render(<Icon name={name} />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('aria-hidden')).toBe('true');
    expect(svg!.querySelectorAll('path, rect, circle, line, polyline').length).toBeGreaterThan(0);
  });
  it('大きさを変えられる（ふだんは18px）', () => {
    const a = render(<Icon name="play" />).container.querySelector('svg')!;
    expect(a.getAttribute('width')).toBe('18');
    const b = render(<Icon name="play" size={24} />).container.querySelector('svg')!;
    expect(b.getAttribute('width')).toBe('24');
  });
  it('色は文字の色に従う（currentColor）', () => {
    const svg = render(<Icon name="trash" />).container.querySelector('svg')!;
    expect(svg.getAttribute('stroke')).toBe('currentColor');
  });
});
