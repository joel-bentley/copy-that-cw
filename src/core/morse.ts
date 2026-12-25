// Morse code table and timing. Pure: no browser or React imports.

const CODES: Readonly<Record<string, string>> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-',
  '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.',
  '.': '.-.-.-', ',': '--..--', '/': '-..-.', '?': '..--..',
  // Prosigns: letters run together, played as one character.
  '<AR>': '.-.-.', '<SK>': '...-.-', '<BT>': '-...-', '<BK>': '-...-.-',
};

/** The dot/dash code for a character, e.g. 'B' → '-...'. Throws for unknown characters. */
export function morseCode(ch: string): string {
  const code = CODES[ch];
  if (code === undefined) throw new Error(`No Morse code for ${JSON.stringify(ch)}`);
  return code;
}

/** Length of one dit in milliseconds at a given character speed. */
export function ditMs(wpm: number): number {
  return 1200 / wpm;
}

export interface Tone {
  /** Offset from the start of the character. */
  startMs: number;
  durationMs: number;
}

export interface ToneSchedule {
  tones: Tone[];
  /** From the start of the first element to the end of the last (no trailing gap). */
  totalMs: number;
}

/** When each element of a character sounds: dah = 3 dits, gap between elements = 1 dit. */
export function toneSchedule(ch: string, wpm: number): ToneSchedule {
  const dit = ditMs(wpm);
  const tones: Tone[] = [];
  let t = 0;
  for (const el of morseCode(ch)) {
    if (tones.length > 0) t += dit;
    const durationMs = el === '.' ? dit : 3 * dit;
    tones.push({ startMs: t, durationMs });
    t += durationMs;
  }
  return { tones, totalMs: t };
}
