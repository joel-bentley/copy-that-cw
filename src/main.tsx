import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserDevice } from './browser/device';
import { registerServiceWorker } from './browser/serviceWorker';
import { App } from './ui/App';
import './ui/app.css';

const device = createBrowserDevice();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App device={device} />
  </StrictMode>,
);

// Only in the deployed build: in dev the service worker's cache would hide edits.
if (import.meta.env.PROD) {
  registerServiceWorker(import.meta.env.BASE_URL).catch((err) => console.warn('Service worker not registered', err));
}
