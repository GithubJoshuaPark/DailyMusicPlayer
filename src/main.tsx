import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/dmp.css';
import './styles/font-size.css';
import './styles/font-select.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}

// Service Worker 등록 — 프로덕션(GitHub Pages)과 localhost/127.0.0.1 에서만
if ('serviceWorker' in navigator) {
  const host = window.location.hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  if (import.meta.env.PROD || isLocal) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
        .catch(() => {
          /* SW 미지원 · 등록 실패는 조용히 무시 */
        });
    });
  }
}
