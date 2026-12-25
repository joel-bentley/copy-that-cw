import { describe, expect, it } from 'vitest';
import { confusionLine } from './confusionLine';

describe('Confusions list lines', () => {
  it('reads "played → said, n times"', () => {
    expect(confusionLine({ played: 'V', said: 'Z', count: 4 })).toBe('V → Z, 4 times');
  });

  it('says "once" for a single confusion', () => {
    expect(confusionLine({ played: 'L', said: 'H', count: 1 })).toBe('L → H, once');
  });

  it('shows prosigns with an overbar', () => {
    expect(confusionLine({ played: '<AR>', said: '<SK>', count: 2 })).toBe('A̅R̅ → S̅K̅, 2 times');
  });
});
