// The Confusions report: which character the learner said for which, from saved wrong answers.
// Pure: no browser imports.
import { ALL_CHARACTERS } from './forms';
import type { CharacterStats } from './savedState';

export interface Confusion {
  /** The character played. */
  played: string;
  /** The character said for it. */
  said: string;
  /** How many saved outcomes have this pair. */
  count: number;
}

/** (played → said) pairs from saved outcomes that name a character said; most frequent first, then table order. */
export function confusionReport(stats: Record<string, CharacterStats>): Confusion[] {
  const order = (ch: string) => {
    const i = ALL_CHARACTERS.indexOf(ch);
    return i === -1 ? ALL_CHARACTERS.length : i;
  };
  const pairs = new Map<string, Confusion>();
  for (const [played, entry] of Object.entries(stats)) {
    for (const { said } of entry.recent) {
      if (said === undefined) continue;
      const key = `${played}\u0000${said}`;
      const pair = pairs.get(key) ?? { played, said, count: 0 };
      pair.count++;
      pairs.set(key, pair);
    }
  }
  return [...pairs.values()].sort(
    (a, b) => b.count - a.count || order(a.played) - order(b.played) || order(a.said) - order(b.said),
  );
}
