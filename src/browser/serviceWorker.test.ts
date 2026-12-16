import { describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from './serviceWorker';

function fakeBrowser() {
  const update = vi.fn(async () => {});
  const register = vi.fn(async (_url: string, _options?: RegistrationOptions) => ({ update }));
  const listeners: (() => void)[] = [];
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_type: 'visibilitychange', l: () => void) => listeners.push(l),
  };
  const show = (state: DocumentVisibilityState) => {
    doc.visibilityState = state;
    listeners.forEach((l) => l());
  };
  return { container: { register }, doc, register, update, show };
}

describe('registerServiceWorker', () => {
  it('registers sw.js for the whole app, always checking the network for a new version', async () => {
    const b = fakeBrowser();
    await registerServiceWorker('/copy-that-cw/', b.container, b.doc);
    expect(b.register).toHaveBeenCalledWith('/copy-that-cw/sw.js', { scope: '/copy-that-cw/', updateViaCache: 'none' });
  });

  it('checks for a new deploy when the app comes back to the foreground', async () => {
    const b = fakeBrowser();
    await registerServiceWorker('/copy-that-cw/', b.container, b.doc);
    b.show('hidden');
    expect(b.update).not.toHaveBeenCalled();
    b.show('visible');
    expect(b.update).toHaveBeenCalledTimes(1);
  });

  it('does nothing where service workers are unsupported', async () => {
    const b = fakeBrowser();
    await expect(registerServiceWorker('/copy-that-cw/', undefined, b.doc)).resolves.toBeUndefined();
  });
});
