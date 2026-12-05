import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { preventPinchZoom } from './no-zoom';
import { startPerf } from './perf';
import './styles.css';

preventPinchZoom();
startPerf();

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
