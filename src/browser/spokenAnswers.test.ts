import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_CHARACTERS, spokenAnswerFile } from '../core/forms';

// The recorded spoken answers, made by scripts/spoken-answers.ts and committed.
const dir = join(import.meta.dirname, 'spoken-answers');
const files = new Set([true, false].flatMap((nato) => ALL_CHARACTERS.map((ch) => spokenAnswerFile(ch, nato))));

describe('spoken-answer clips', () => {
  it('covers the letter names, the NATO words and the other characters', () => {
    expect(files.size).toBe(26 + 44);
  });

  it.each([...files])('%s exists', (file) => {
    expect(existsSync(join(dir, file))).toBe(true);
  });

  it('has no clip for a character that is not in play', () => {
    expect(readdirSync(dir).filter((f) => f.endsWith('.mp3') && !files.has(f))).toEqual([]);
  });
});
