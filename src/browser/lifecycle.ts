// Page lifecycle adapters: the screen wake lock, and noticing when the app leaves the foreground.
import type { Unsubscribe, WakeLock } from '../core/device';

interface Sentinel {
  readonly released: boolean;
  release(): Promise<void>;
}
interface WakeLockApi {
  request(type: 'screen'): Promise<Sentinel>;
}

/**
 * Screen Wake Lock. Best effort: where the API is missing (older iOS) or refuses
 * (page not visible), acquire quietly does nothing. The browser drops the lock when the
 * page is hidden; the engine pauses then, and Play acquires it again.
 */
export function createBrowserWakeLock(
  api: WakeLockApi | undefined = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock,
): WakeLock {
  let sentinel: Sentinel | null = null;
  let wanted = false;
  let pending: Promise<void> | null = null;

  async function request() {
    try {
      const s = await api!.request('screen');
      if (wanted) sentinel = s;
      else await s.release();
    } catch {
      // refused or unsupported: the session runs without it
    }
  }

  return {
    async acquire() {
      wanted = true;
      if (!api) return;
      if (pending) return pending;
      if (sentinel && !sentinel.released) return;
      pending = request().finally(() => (pending = null));
      return pending;
    },
    async release() {
      wanted = false;
      const s = sentinel;
      sentinel = null;
      if (s && !s.released) {
        try {
          await s.release();
        } catch {
          // already gone
        }
      }
    },
  };
}

interface EventSource {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/**
 * Calls `callback` when the app goes to the background or the screen turns off
 * (visibilitychange → hidden), or the page is being left (pagehide).
 */
export function onAppBackgrounded(
  callback: () => void,
  doc: EventSource & { visibilityState: DocumentVisibilityState } = document,
  win: EventSource = window,
): Unsubscribe {
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') callback();
  };
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pagehide', callback);
  return () => {
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pagehide', callback);
  };
}
