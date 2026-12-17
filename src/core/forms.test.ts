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
});

describe('spoken answer file', () => {
  it.each([
    ['B', 'bravo.mp3'], ['X', 'x-ray.mp3'], ['9', 'nine.mp3'], ['?', 'question-mark.mp3'], ['/', 'slash.mp3'],
  ])('is named for the spoken answer: %s → %s', (ch, file) => {
    expect(spokenAnswerFile(ch)).toBe(file);
  });

  it('is different for every character', () => {
    expect(new Set(ALL_CHARACTERS.map(spokenAnswerFile)).size).toBe(ALL_CHARACTERS.length);
  });
});
