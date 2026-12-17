import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_CHARACTERS, spokenAnswerFile } from '../core/forms';

// The recorded spoken answers, made by scripts/spoken-answers.ts and committed.
const dir = join(import.meta.dirname, 'spoken-answers');
const characters = ALL_CHARACTERS;

describe('spoken-answer clips', () => {
  it.each(characters)('%s has a clip', (ch) => {
    expect(existsSync(join(dir, spokenAnswerFile(ch))), spokenAnswerFile(ch)).toBe(true);
  });

  it('has no clip for a character that is not in play', () => {
    const expected = new Set(characters.map(spokenAnswerFile));
    expect(readdirSync(dir).filter((f) => f.endsWith('.mp3') && !expected.has(f))).toEqual([]);
  });
});
