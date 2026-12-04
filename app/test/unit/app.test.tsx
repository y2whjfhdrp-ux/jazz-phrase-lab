// @vitest-environment jsdom
// 画面の組み立て（最初の表示だけ）。楽譜の描画・保存・再生のつながりは Playwright（test/e2e/path.spec.ts）で確かめる
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { App } from '../../src/App';

describe('最初の画面', () => {
  it('開いた直後は「読み込み中」と版を表示する', () => {
    render(<App />);
    expect(screen.getByTestId('save-status').textContent).toBe('読み込み中…');
    expect(screen.getByTestId('build-info').textContent).toContain('版 0.0.1');
  });
});
