import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { preventPinchZoom } from './no-zoom';
import { startPerf } from './perf';
import { applyThemeChoice } from './screens/settings/theme';
import './styles.css';

applyThemeChoice();
preventPinchZoom();
startPerf();

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
