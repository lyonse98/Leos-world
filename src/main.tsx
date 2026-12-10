import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Route background render (Dec 10, 2026): the service worker
// carries Web Push ("Your route is ready") and cache-first
// serving for pre-loaded episode audio. Registration failure
// (old browser, non-secure context) is silent — route mode
// degrades to the on-device build exactly as before.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* push/pre-load unavailable; the app itself is unaffected */
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
