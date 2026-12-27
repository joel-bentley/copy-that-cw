import { describe, expect, it, vi } from 'vitest';
import { createScreenHistory } from './screenHistory';

/** A browser history whose back() takes effect only when `settle` is called, as in a real browser. */
function fakeWindow(entries: unknown[] = [null]) {
  let index = entries.length - 1;
  let pending = 0;
  let onPop = () => {};
  const go = (by: number) => {
    index += by;
    onPop();
  };
  return {
    history: {
      get state() {
        return entries[index];
      },
      pushState(state: unknown) {
        entries.splice(++index, Infinity, state);
      },
      back: () => void pending++,
    },
    addEventListener: (_type: 'popstate', l: () => void) => void (onPop = l),
    go,
    settle() {
      const by = -pending;
      pending = 0;
      go(by);
    },
    index: () => index,
  };
}

describe('createScreenHistory', () => {
  it('opens a screen as a history entry, and back returns to Home', () => {
    const win = fakeWindow();
    const screens = createScreenHistory(win);
    const listener = vi.fn();
    screens.subscribe(listener);
    expect(screens.current()).toBe('home');
    screens.open('stats');
    expect(screens.current()).toBe('stats');
    expect(win.index()).toBe(1);
    screens.back();
    win.settle();
    expect(screens.current()).toBe('home');
    expect(win.index()).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('follows the system back and forward gestures', () => {
    const win = fakeWindow();
    const screens = createScreenHistory(win);
    screens.open('settings');
    win.go(-1);
    expect(screens.current()).toBe('home');
    win.go(1);
    expect(screens.current()).toBe('settings');
  });

  it('goes back once on a double tap, and works again the next time', () => {
    const win = fakeWindow();
    const screens = createScreenHistory(win);
    for (let i = 0; i < 2; i++) {
      screens.open('stats');
      screens.back();
      screens.back();
      win.settle();
      expect(win.index()).toBe(0);
    }
  });

  it('stays on the same screen after a reload, and can still go back', () => {
    const win = fakeWindow([null, { screen: 'settings' }]);
    const screens = createScreenHistory(win);
    expect(screens.current()).toBe('settings');
    screens.back();
    win.settle();
    expect(screens.current()).toBe('home');
  });

  it('never leaves the app from Home', () => {
    const win = fakeWindow(['another page', null]);
    createScreenHistory(win).back();
    win.settle();
    expect(win.index()).toBe(1);
  });
});
