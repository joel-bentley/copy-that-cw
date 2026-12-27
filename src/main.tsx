import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserDevice } from './browser/device';
import { onAppBackgrounded } from './browser/lifecycle';
import { createScreenHistory } from './browser/screenHistory';
import { registerServiceWorker } from './browser/serviceWorker';
import { createCore } from './core/app';
import { App } from './ui/App';
import './ui/app.css';

const { engine, progress } = createCore({ device: createBrowserDevice() });
const screens = createScreenHistory();
// Leaving the app (or the screen turning off) pauses a running session.
onAppBackgrounded(() => engine.appBackgrounded());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App engine={engine} progress={progress} screens={screens} />
  </StrictMode>,
);

// Only in the deployed build: in dev the service worker's cache would hide edits.
if (import.meta.env.PROD) {
  registerServiceWorker(import.meta.env.BASE_URL).catch((err) => console.warn('Service worker not registered', err));
}
