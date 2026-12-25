import { describe, expect, it } from 'vitest';
import { ALL_CHARACTERS, spokenAnswer, spokenAnswerFile } from './forms';

describe('spoken answer', () => {
  it.each([
    ['0', 'Zero'], ['1', 'One'], ['2', 'Two'], ['3', 'Three'], ['4', 'Four'],
    ['5', 'Five'], ['6', 'Six'], ['7', 'Seven'], ['8', 'Eight'], ['9', 'Nine'],
  ])('a number is said by its plain name: %s → "%s"', (ch, spoken) => {
    expect(spokenAnswer(ch)).toBe(spoken);
  });

  it.each([
    ['A', 'Alfa'], ['B', 'Bravo'], ['J', 'Juliet'], ['W', 'Whiskey'], ['X', 'X-ray'], ['Z', 'Zulu'],
    ['.', 'Period'], [',', 'Comma'], ['/', 'Slash'], ['?', 'Question mark'],
  ])('a letter is said by its NATO word, a symbol by its name: %s → "%s"', (ch, spoken) => {
    expect(spokenAnswer(ch)).toBe(spoken);
  });

  it.each([
    ['<AR>', 'End of message'], ['<SK>', 'End of contact'], ['<BT>', 'New paragraph'], ['<BK>', 'Break'],
  ])('a prosign is said by its name: %s → "%s"', (ch, spoken) => {
    expect(spokenAnswer(ch)).toBe(spoken);
  });
});

describe('character table', () => {
  it('lists letters, then numbers, then symbols, then the prosigns', () => {
    expect(ALL_CHARACTERS.slice(-6)).toEqual(['/', '?', '<AR>', '<SK>', '<BT>', '<BK>']);
    expect(ALL_CHARACTERS).toHaveLength(44);
  });
});

describe('spoken answer file', () => {
  it.each([
    ['B', 'bravo.mp3'], ['X', 'x-ray.mp3'], ['9', 'nine.mp3'], ['?', 'question-mark.mp3'], ['/', 'slash.mp3'],
    ['<AR>', 'end-of-message.mp3'], ['<SK>', 'end-of-contact.mp3'], ['<BT>', 'new-paragraph.mp3'], ['<BK>', 'break.mp3'],
  ])('is named for the spoken answer: %s → %s', (ch, file) => {
    expect(spokenAnswerFile(ch)).toBe(file);
  });

  it('is different for every character', () => {
    expect(new Set(ALL_CHARACTERS.map(spokenAnswerFile)).size).toBe(ALL_CHARACTERS.length);
  });
});
