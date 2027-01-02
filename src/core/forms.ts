// The characters and the words that name them. Pure: no browser or React imports.

/**
 * The kind of character: a classification used for table order and answer forms, not a setting.
 * Which characters are played is chosen by Carousel lesson (lessons.ts).
 */
export type Group = 'letters' | 'numbers' | 'symbols' | 'prosigns';

export const GROUPS: Readonly<Record<Group, readonly string[]>> = {
  letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  numbers: '0123456789'.split(''),
  symbols: ['.', ',', '/', '?'],
  // The LICW Beginners' Carousel prosigns. The id is the letters in angle brackets.
  prosigns: ['<AR>', '<SK>', '<BT>', '<BK>'],
};

/** Character → alias words that count as that character. */
export type AliasList = Readonly<Record<string, readonly string[]>>;

/** NATO words (letters), NATO pronunciations (numbers) and punctuation names. */
const NATO: Readonly<Record<string, readonly string[]>> = {
  A: ['alfa', 'alpha'], B: ['bravo'], C: ['charlie'], D: ['delta'], E: ['echo'], F: ['foxtrot', 'fox trot'],
  G: ['golf'], H: ['hotel'], I: ['india'], J: ['juliet', 'juliett'], K: ['kilo'], L: ['lima'], M: ['mike'],
  N: ['november'], O: ['oscar'], P: ['papa'], Q: ['quebec'], R: ['romeo'], S: ['sierra'], T: ['tango'],
  U: ['uniform'], V: ['victor'], W: ['whiskey', 'whisky'], X: ['x-ray', 'xray', 'x ray'], Y: ['yankee'],
  Z: ['zulu'],
  '0': ['zero'], '1': ['wun'], '2': ['too'], '3': ['tree'], '4': ['fower'],
  '5': ['fife'], '6': ['six'], '7': ['seven'], '8': ['ait'], '9': ['niner'],
  '.': ['period', 'stop', 'full stop'], ',': ['comma'], '/': ['slash', 'stroke'],
  '?': ['question mark', 'question', 'query'],
};

/** Letter names with the homophones recognizers return, ordinary number words, and the raw characters. */
const PLAIN: Readonly<Record<string, readonly string[]>> = {
  A: ['a', 'ay', 'eh'], B: ['b', 'bee', 'be'], C: ['c', 'see', 'sea'], D: ['d', 'dee'], E: ['e'],
  F: ['f', 'ef', 'eff'], G: ['g', 'gee'], H: ['h', 'aitch', 'age'], I: ['i', 'eye', 'aye'], J: ['j', 'jay'],
  K: ['k', 'kay', 'okay'], L: ['l', 'el', 'elle'], M: ['m', 'em'], N: ['n', 'en'], O: ['o', 'oh'],
  P: ['p', 'pee', 'pea'], Q: ['q', 'queue', 'cue'], R: ['r', 'are', 'our'], S: ['s', 'es', 'ess'],
  T: ['t', 'tee', 'tea'], U: ['u', 'you'], V: ['v', 'vee'], W: ['w', 'double u', 'double you'], X: ['x', 'ex'],
  Y: ['y', 'why'], Z: ['z', 'zee', 'zed'],
  '0': ['0', 'oh'], '1': ['1', 'one', 'won'], '2': ['2', 'two', 'to'], '3': ['3', 'three'],
  '4': ['4', 'four', 'for'], '5': ['5', 'five'], '6': ['6'], '7': ['7'], '8': ['8', 'eight', 'ate'],
  '9': ['9', 'nine'],
  '.': ['.', 'dot'], ',': [','], '/': ['/'], '?': ['?'],
};

/**
 * Prosigns are answered by name only: no letter pairs ("A R"), and no "end of transmission",
 * which people use for both <AR> and <SK>. No word in these names is another character's form.
 */
const PROSIGN_NAMES: Readonly<Record<string, readonly string[]>> = {
  '<AR>': ['end of message', 'end of text'],
  '<SK>': ['end of contact', 'end of call'],
  '<BT>': ['new paragraph', 'equals', 'equals sign'],
  '<BK>': ['break'],
};

/** Mishearings found in the Step 0 iPhone runs. None is another character's answer. */
export const BUILTIN_ALIASES: AliasList = {
  '6': ['sticks'],
  '5': ['fist', 'feist', 'ice'],
  '/': ['flash', 'lash'],
  '7': ['stephen', 'steuben'],
  T: ['tengo'],
  '9': ['diner'],
  D: ['deal'],
  '4': ['or'],
};

/** Every built-in way of saying a character (not including aliases). */
export function answerForms(ch: string): readonly string[] {
  return [...(NATO[ch] ?? []), ...(PLAIN[ch] ?? []), ...(PROSIGN_NAMES[ch] ?? [])];
}

/** All characters, in table order. */
export const ALL_CHARACTERS: readonly string[] = [
  ...GROUPS.letters, ...GROUPS.numbers, ...GROUPS.symbols, ...GROUPS.prosigns,
];

const SPOKEN: Readonly<Record<string, string>> = {
  // Plain names for numbers: NATO number words ("Niner", "Fower") are still accepted, but not said.
  '0': 'Zero', '1': 'One', '2': 'Two', '3': 'Three', '4': 'Four',
  '5': 'Five', '6': 'Six', '7': 'Seven', '8': 'Eight', '9': 'Nine',
  '.': 'Period', ',': 'Comma', '/': 'Slash', '?': 'Question mark',
  '<AR>': 'End of message', '<SK>': 'End of contact', '<BT>': 'New paragraph', '<BK>': 'Break',
};

/**
 * The spoken answer after a miss: for a letter, its NATO word or its letter name ("K"), by
 * `natoWords`; plain names for numbers, and names for symbols and prosigns, either way.
 */
export function spokenAnswer(ch: string, natoWords: boolean): string {
  const spoken = SPOKEN[ch];
  if (spoken) return spoken;
  const nato = NATO[ch]?.[0];
  if (!nato) throw new Error(`Unknown character ${JSON.stringify(ch)}`);
  return natoWords ? nato[0].toUpperCase() + nato.slice(1) : ch;
}

/**
 * The file name of a character's spoken-answer clip, from its spoken answer: "Question mark" →
 * "question-mark.mp3". A letter name's has a prefix: "K" → "letter-k.mp3".
 */
export function spokenAnswerFile(ch: string, natoWords: boolean): string {
  const spoken = spokenAnswer(ch, natoWords);
  const prefix = spoken === ch ? 'letter-' : '';
  return `${prefix}${spoken.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.mp3`;
}
