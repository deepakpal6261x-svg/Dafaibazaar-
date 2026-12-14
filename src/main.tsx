import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initTapSoundListener } from './utils/tapSound';

initTapSoundListener();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Non-fatal in preview environments where SW scope is restricted
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
