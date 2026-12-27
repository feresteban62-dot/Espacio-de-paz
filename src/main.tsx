import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/theme.css';
import { initEarlyInstallPromptCapture } from './utils/platform';

// Garantizar captura temprana de beforeinstallprompt incluso si el script inline no corrió
initEarlyInstallPromptCapture();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Registrar Service Worker para lectura bíblica offline tras la primera carga
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Continuar con normalidad si el navegador bloquea Service Workers
    });
  });
}
