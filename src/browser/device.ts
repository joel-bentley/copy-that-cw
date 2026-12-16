// Assembles the browser Device. Audio, recognizer, clock, random and storage are real so far;
// mic level and wake lock are placeholders filled in by later tickets.
import type { Device } from '../core/device';
import { createBrowserAudio } from './audio';
import { createBrowserRecognizer } from './recognizer';

const STORAGE_KEY = 'copyThat.state';

function notYet(what: string): never {
  throw new Error(`${what} is not implemented in the browser adapter yet`);
}

export function createBrowserDevice(): Device {
  return {
    audio: createBrowserAudio(),
    recognizer: createBrowserRecognizer(),
    mic: {
      start: () => notYet('mic.start'),
      stop: () => {},
      onVoiceOnset: () => () => {},
    },
    clock: {
      now: () => performance.now(),
      setTimeout: (cb, ms) => window.setTimeout(cb, ms),
      clearTimeout: (id) => window.clearTimeout(id),
    },
    random: { next: () => Math.random() },
    storage: {
      load() {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw === null ? null : (JSON.parse(raw) as unknown);
      },
      save(doc) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(doc));
      },
    },
    wakeLock: {
      acquire: async () => {},
      release: async () => {},
    },
  };
}
