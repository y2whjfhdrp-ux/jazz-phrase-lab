// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { App } from '../../src/App';

describe('空の画面', () => {
  it('タイトルと版を表示する', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Jazz Phrase Lab' })).toBeTruthy();
    expect(screen.getByTestId('build-info').textContent).toContain('版 0.0.1');
  });
});
