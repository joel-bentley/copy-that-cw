// Assembles the browser Device. Every part is real: audio, recognizer (with word hints), mic level, clock, random,
// storage and wake lock.
import type { Device } from '../core/device';
import { ALL_CHARACTERS, answerForms } from '../core/forms';
import { createBrowserAudio } from './audio';
import { createBrowserWakeLock } from './lifecycle';
import { createBrowserMic } from './mic';
import { createBrowserRecognizer } from './recognizer';

const STORAGE_KEY = 'copyThat.state';

/**
 * Word hints for the recognizer: every accepted spoken form (not bare digits/symbols), and "right",
 * which overturns a miss. Aliases are left out: they are words the recognizer mishears, not words to favour.
 */
const PHRASES = [...new Set([...ALL_CHARACTERS.flatMap(answerForms), 'right'])].filter((p) => /[a-z]/i.test(p));

export function createBrowserDevice(): Device {
  return {
    audio: createBrowserAudio(),
    recognizer: createBrowserRecognizer({ phrases: PHRASES }),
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
