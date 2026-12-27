import type { Unsubscribe } from '../core/device';

export type Screen = 'home' | 'stats' | 'settings';

export interface ScreenHistory {
  current(): Screen;
  subscribe(listener: () => void): Unsubscribe;
  /** Opens Stats or Settings from Home. */
  open(screen: Exclude<Screen, 'home'>): void;
  /** Returns to Home, just as the system's own back gesture does. */
  back(): void;
}

interface HistoryWindow {
  history: Pick<History, 'state' | 'pushState' | 'back'>;
  addEventListener(type: 'popstate', listener: () => void): void;
}

/**
 * Keeps the open screen in the browser history, so the iOS edge swipe, Android back and a browser's
 * back button all return to Home. The address doesn't change, and a reload stays on the same screen.
 */
export function createScreenHistory(win: HistoryWindow = window): ScreenHistory {
  const read = (): Screen => {
    const screen = win.history.state?.screen;
    return screen === 'stats' || screen === 'settings' ? screen : 'home';
  };
  const listeners = new Set<() => void>();
  let screen = read();
  // history.back() takes effect later: without this, a double tap would go back twice and leave the app.
  let goingBack = false;
  const update = () => {
    screen = read();
    goingBack = false;
    listeners.forEach((l) => l());
  };
  win.addEventListener('popstate', update);

  return {
    current: () => screen,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    open(next) {
      if (screen !== 'home') return;
      win.history.pushState({ screen: next }, '');
      update();
    },
    back() {
      if (screen === 'home' || goingBack) return;
      goingBack = true;
      win.history.back();
    },
  };
}
