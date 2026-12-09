import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { preventPinchZoom } from './no-zoom';
import { startPerf } from './perf';
import { applyThemeChoice } from './screens/settings/theme';
import './ui/tokens.css';
import './styles.css';

applyThemeChoice();
preventPinchZoom();
startPerf();
// P1：?audiocheck のときだけ、音の間隔の測定を読み込む（自動テストが window.__jplAudioCheck を呼ぶ）
if (/[?&]audiocheck\b/.test(window.location.search + window.location.hash))
  void import('./audio/check').then((m) => {
    (window as unknown as { __jplAudioCheck: typeof m }).__jplAudioCheck = m;
  });

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
