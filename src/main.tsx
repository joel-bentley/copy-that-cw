import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserDevice } from './browser/device';
import { App } from './ui/App';
import './ui/app.css';

const device = createBrowserDevice();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App device={device} />
  </StrictMode>,
);
