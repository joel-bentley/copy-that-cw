// Assembles the browser Device. Every part is real: audio, recognizer, mic level, clock, random,
// storage and wake lock.
import type { Device } from '../core/device';
import { createBrowserAudio } from './audio';
import { createBrowserWakeLock } from './lifecycle';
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
      wallMs: () => Date.now(),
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
    wakeLock: createBrowserWakeLock(),
  };
}
