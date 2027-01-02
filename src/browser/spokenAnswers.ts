// The recorded spoken answers: one clip per character, and for letters one each for the
// letter name and the NATO word (made by scripts/spoken-answers.ts),
// imported as assets so they are in the build output and the service worker precaches them.
import { ALL_CHARACTERS, spokenAnswerFile } from '../core/forms';

const URLS = import.meta.glob<string>('./spoken-answers/*.mp3', { query: '?url', import: 'default', eager: true });

/** Every clip: letters have two, the other characters one. */
const FILES = [...new Set([true, false].flatMap((nato) => ALL_CHARACTERS.map((ch) => spokenAnswerFile(ch, nato))))];

/** Decoded clips by file name, once loaded: they stay decoded for the app's life. */
let clips: ReadonlyMap<string, AudioBuffer> | null = null;
let loading: Promise<void> | null = null;

async function load(ac: AudioContext): Promise<void> {
  const entries = await Promise.all(
    FILES.map(async (file) => {
      const url = URLS[`./spoken-answers/${file}`];
      if (!url) throw new Error(`No spoken-answer clip ${file}`);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      return [file, await ac.decodeAudioData(await res.arrayBuffer())] as const;
    }),
  );
  clips = new Map(entries);
}

/**
 * Fetch and decode every clip. Resolves at once if they already are. A failed load can be tried
 * again: the next call starts afresh.
 */
export function loadSpokenAnswers(ac: AudioContext): Promise<void> {
  if (clips) return Promise.resolve();
  loading ??= load(ac).finally(() => {
    loading = null;
  });
  return loading;
}

/** The decoded clip of a character's spoken answer, or undefined if the clips aren't loaded. */
export function spokenAnswerClip(ch: string, natoWords: boolean): AudioBuffer | undefined {
  return clips?.get(spokenAnswerFile(ch, natoWords));
}
