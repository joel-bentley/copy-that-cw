import { describe, expect, it, vi } from 'vitest';
import { createBrowserWakeLock, onAppBackgrounded } from './lifecycle';

function fakeWakeLockApi() {
  const sentinels: { released: boolean; release: () => Promise<void> }[] = [];
  let resolveRequest: (() => void) | null = null;
  let deferred = false;
  const request = vi.fn((_type: 'screen') => {
    const s = {
      released: false,
      release: vi.fn(async () => {
        s.released = true;
      }),
    };
    sentinels.push(s);
    if (!deferred) return Promise.resolve(s);
    return new Promise<typeof s>((resolve) => (resolveRequest = () => resolve(s)));
  });
  return {
    api: { request },
    request,
    sentinels,
    held: () => sentinels.filter((s) => !s.released).length,
    defer: () => (deferred = true),
    grant: () => resolveRequest?.(),
  };
}

describe('browser wake lock', () => {
  it('requests a screen wake lock on acquire and releases it on release', async () => {
    const f = fakeWakeLockApi();
    const lock = createBrowserWakeLock(f.api);
    await lock.acquire();
    expect(f.request).toHaveBeenCalledWith('screen');
    expect(f.held()).toBe(1);
    await lock.release();
    expect(f.held()).toBe(0);
  });

  it('does not stack locks on repeated acquire', async () => {
    const f = fakeWakeLockApi();
    const lock = createBrowserWakeLock(f.api);
    await lock.acquire();
    await lock.acquire();
    expect(f.request).toHaveBeenCalledTimes(1);
  });

  it('re-requests after the browser dropped the lock (e.g. the page was hidden)', async () => {
    const f = fakeWakeLockApi();
    const lock = createBrowserWakeLock(f.api);
    await lock.acquire();
    f.sentinels[0].released = true;
    await lock.acquire();
    expect(f.request).toHaveBeenCalledTimes(2);
  });

  it('a release while the request is pending drops the lock once it arrives', async () => {
    const f = fakeWakeLockApi();
    f.defer();
    const lock = createBrowserWakeLock(f.api);
    const acquiring = lock.acquire();
    await lock.release();
    f.grant();
    await acquiring;
    expect(f.held()).toBe(0);
  });

  it('is a quiet no-op where the API is missing or refuses', async () => {
    await expect(createBrowserWakeLock(undefined).acquire()).resolves.toBeUndefined();
    const refusing = createBrowserWakeLock({ request: () => Promise.reject(new Error('NotAllowedError')) });
    await expect(refusing.acquire()).resolves.toBeUndefined();
    await expect(refusing.release()).resolves.toBeUndefined();
  });
});

describe('onAppBackgrounded', () => {
  function fakePage() {
    const listeners: Record<string, (() => void)[]> = {};
    const target = {
      addEventListener: (type: string, l: () => void) => (listeners[type] ??= []).push(l),
      removeEventListener: (type: string, l: () => void) => {
        listeners[type] = (listeners[type] ?? []).filter((x) => x !== l);
      },
    };
    const doc = { ...target, visibilityState: 'visible' as DocumentVisibilityState };
    const win = { ...target };
    const fire = (type: string) => (listeners[type] ?? []).forEach((l) => l());
    return { doc, win, fire };
  }

  it('fires when the page is hidden or being left, not when it becomes visible', () => {
    const p = fakePage();
    const cb = vi.fn();
    onAppBackgrounded(cb, p.doc, p.win);
    p.fire('visibilitychange'); // still visible
    expect(cb).not.toHaveBeenCalled();
    p.doc.visibilityState = 'hidden';
    p.fire('visibilitychange');
    expect(cb).toHaveBeenCalledTimes(1);
    p.fire('pagehide');
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('stops listening when unsubscribed', () => {
    const p = fakePage();
    const cb = vi.fn();
    const off = onAppBackgrounded(cb, p.doc, p.win);
    off();
    p.doc.visibilityState = 'hidden';
    p.fire('visibilitychange');
    p.fire('pagehide');
    expect(cb).not.toHaveBeenCalled();
  });
});
