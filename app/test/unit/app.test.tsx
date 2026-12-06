// @vitest-environment jsdom
// 画面の組み立て（最初の表示だけ）。楽譜の描画・保存・再生のつながりは Playwright（test/e2e/path.spec.ts・library.spec.ts）で確かめる
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { App } from '../../src/App';
import { LAST_USER_KEY } from '../../src/auth/auth';

describe('最初の画面', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('一度もログインしていない端末は、ログイン画面から始める（F1）', async () => {
    render(<App />);
    expect(screen.getByTestId('screen-login')).toBeTruthy();
    expect(screen.getByTestId('login-google').textContent).toContain('Googleでログイン');
    expect(screen.queryByTestId('library')).toBeNull();
  });

  it('ログインしたことのある端末は、ログインの確認を待たずに一覧（D1）と版を表示する', async () => {
    localStorage.setItem(LAST_USER_KEY, '00000000-0000-4000-8000-00000000000a');
    render(<App />);
    expect(screen.getByTestId('library')).toBeTruthy();
    expect(screen.getByTestId('library-new').textContent).toContain('新規作成');
    expect(screen.getByTestId('build-info').textContent).toContain('版 0.0.1');
    expect(await screen.findByTestId('library-empty')).toBeTruthy();
  });
});
