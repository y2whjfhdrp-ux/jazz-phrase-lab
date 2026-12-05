// @vitest-environment jsdom
// 画面の組み立て（最初の表示だけ）。楽譜の描画・保存・再生のつながりは Playwright（test/e2e/path.spec.ts・library.spec.ts）で確かめる
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { App } from '../../src/App';

describe('最初の画面', () => {
  it('開いた直後は一覧（D1）と版を表示する', async () => {
    render(<App />);
    expect(screen.getByTestId('library')).toBeTruthy();
    expect(screen.getByTestId('library-new').textContent).toContain('新規作成');
    expect(screen.getByTestId('build-info').textContent).toContain('版 0.0.1');
    expect(await screen.findByTestId('library-empty')).toBeTruthy();
  });
});
