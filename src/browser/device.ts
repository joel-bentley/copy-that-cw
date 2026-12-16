// Assembles the browser Device. Audio, recognizer, mic level, clock, random and storage are real so far;
// wake lock is a placeholder filled in by a later ticket.
import type { Device } from '../core/device';
import { createBrowserAudio } from './audio';
import { createBrowserMic } from './mic';
import { createBrowserRecognizer } from './recognizer';

const STORAGE_KEY = 'copyThat.state';

export function createBrowserDevice(): Device {
  return {
    audio: createBrowserAudio(),
    recognizer: createBrowserRecognizer(),
    mic: createBrowserMic(),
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
