import { describe, expect, it } from 'vitest';
import { BUILTIN_ALIASES } from './forms';
import { charactersNamedBy, matchAnswer, saysRight } from './matcher';

// Seam 2: the answer matcher, table-driven. Cases come from the spec and the Step 0 iPhone runs.
type Expected = 'correct' | 'none' | { other: string };

const cases: [heard: string, played: string, expected: Expected][] = [
  // NATO words
  ['Bravo', 'B', 'correct'],
  ['bravo', 'B', 'correct'],
  ['Alpha', 'A', 'correct'],
  ['Alfa', 'A', 'correct'],
  ['X-ray', 'X', 'correct'],
  ['X ray', 'X', 'correct'],
  ['Xray', 'X', 'correct'],
  ['Juliett', 'J', 'correct'],
  ['Whisky', 'W', 'correct'],
  ['Fox trot', 'F', 'correct'],
  ['Kilo.', 'K', 'correct'],
  // letter names and homophones
  ['bee', 'B', 'correct'],
  ['B', 'B', 'correct'],
  ['be', 'B', 'correct'],
  ['see', 'C', 'correct'],
  ['Sea', 'C', 'correct'],
  ['why', 'Y', 'correct'],
  ['You', 'U', 'correct'],
  ['are', 'R', 'correct'],
  ['Okay', 'K', 'correct'],
  ['zed', 'Z', 'correct'],
  ['double you', 'W', 'correct'],
  ['aitch', 'H', 'correct'],
  // numbers: ordinary words, NATO pronunciation and digits
  ['niner', '9', 'correct'],
  ['nine', '9', 'correct'],
  ['9', '9', 'correct'],
  ['9.', '9', 'correct'],
  ['tree', '3', 'correct'],
  ['three', '3', 'correct'],
  ['fower', '4', 'correct'],
  ['fife', '5', 'correct'],
  ['wun', '1', 'correct'],
  ['ait', '8', 'correct'],
  ['zero', '0', 'correct'],
  // punctuation names and raw symbols
  ['?', '?', 'correct'],
  ['Question mark?', '?', 'correct'],
  ['question', '?', 'correct'],
  ['query', '?', 'correct'],
  ['Full stop.', '.', 'correct'],
  ['period', '.', 'correct'],
  ['stop', '.', 'correct'],
  ['.', '.', 'correct'],
  ['comma', ',', 'correct'],
  [',', ',', 'correct'],
  ['slash', '/', 'correct'],
  ['stroke', '/', 'correct'],
  ['/', '/', 'correct'],
  // ambiguous words count for every character they name
  ['oh', 'O', 'correct'],
  ['oh', '0', 'correct'],
  ['Oh.', '0', 'correct'],
  // the last 1–2 words count
  ['um delta', 'D', 'correct'],
  ['Um, Delta.', 'D', 'correct'],
  ['I think question mark', '?', 'correct'],
  ['um ?', '?', 'correct'],
  // built-in aliases from Step 0
  ['sticks', '6', 'correct'],
  ['fist', '5', 'correct'],
  ['feist', '5', 'correct'],
  ['ice', '5', 'correct'],
  ['flash', '/', 'correct'],
  ['lash', '/', 'correct'],
  ['Stephen', '7', 'correct'],
  ['Steuben', '7', 'correct'],
  ['Tengo', 'T', 'correct'],
  ['diner', '9', 'correct'],
  ['deal', 'D', 'correct'],
  ['or', '4', 'correct'],
  // another character
  ['Bravo', 'D', { other: 'B' }],
  ['Z', 'V', { other: 'Z' }],
  ['Zulu', 'V', { other: 'Z' }],
  ['um delta', 'B', { other: 'D' }],
  ['9', '8', { other: '9' }],
  ['?', '/', { other: '?' }],
  ['sticks', '7', { other: '6' }],
  // prosigns, by name only
  ['end of message', '<AR>', 'correct'],
  ['End of text.', '<AR>', 'correct'],
  ['end of contact', '<SK>', 'correct'],
  ['End of call', '<SK>', 'correct'],
  ['new paragraph', '<BT>', 'correct'],
  ['equals', '<BT>', 'correct'],
  ['Equals sign', '<BT>', 'correct'],
  ['break', '<BK>', 'correct'],
  ['Break.', '<BK>', 'correct'],
  // a three-word name after filler words
  ['uh, end of message', '<AR>', 'correct'],
  ['um I think end of contact', '<SK>', 'correct'],
  // another prosign
  ['end of message', '<SK>', { other: '<AR>' }],
  ['break', '<BT>', { other: '<BK>' }],
  ['uh end of call', '<AR>', { other: '<SK>' }],
  // nothing yet
  ['banana', 'B', 'none'],
  ['How', 'L', 'none'],
  ['', 'A', 'none'],
  ['   ', 'A', 'none'],
  ['um', 'D', 'none'],
];

describe('matchAnswer', () => {
  it.each(cases)('"%s" when %s was played → %o', (heard, played, expected) => {
    const result = matchAnswer(heard, played);
    if (expected === 'correct') expect(result).toEqual({ kind: 'correct' });
    else if (expected === 'none') expect(result).toEqual({ kind: 'none' });
    else expect(result).toEqual({ kind: 'other', character: expected.other });
  });

  it('uses the active alias list instead of the built-in one when given', () => {
    expect(matchAnswer('sticks', '6', {})).toEqual({ kind: 'none' });
    expect(matchAnswer('deal', 'D', {})).toEqual({ kind: 'none' });
    expect(matchAnswer('wobble', 'W', { W: ['wobble'] })).toEqual({ kind: 'correct' });
    expect(matchAnswer('wobble', 'K', { W: ['wobble'] })).toEqual({ kind: 'other', character: 'W' });
  });
});

const PROSIGNS = ['<AR>', '<SK>', '<BT>', '<BK>'];

describe('prosigns', () => {
  it.each(['A R', 'Alfa Romeo', 'end of transmission', 'S K', 'Sierra Kilo', 'B T', 'B K'])(
    '"%s" is accepted for no prosign',
    (heard) => {
      for (const p of PROSIGNS) expect(matchAnswer(heard, p)).not.toEqual({ kind: 'correct' });
    },
  );

  it.each([
    ['end', []], ['of', []], ['message', []], ['text', []], ['contact', []], ['call', []],
    ['new', []], ['paragraph', []], ['sign', []], ['equals', ['<BT>']], ['break', ['<BK>']],
  ])('the word "%s" names no character but its own prosign, so a partial name can\'t end the trial as a miss', (word, named) => {
    expect(charactersNamedBy(word, BUILTIN_ALIASES)).toEqual(named);
  });

  it.each(['end of', 'end of mess', 'new', 'equal'])('the start of a name, "%s", is nothing yet', (heard) => {
    expect(matchAnswer(heard, '<AR>')).toEqual({ kind: 'none' });
  });
});

describe('saysRight', () => {
  it('finds "right" as a word anywhere, whatever the case and punctuation', () => {
    for (const said of ['right', 'Right.', 'I was right', "That's right!", 'Bravo right', 'all right']) {
      expect(saysRight(said)).toBe(true);
    }
  });

  it('nothing else counts', () => {
    for (const said of ['', 'Romeo', 'write', 'rite', 'alright', 'wait', 'righteous', 'R']) {
      expect(saysRight(said)).toBe(false);
    }
  });
});
