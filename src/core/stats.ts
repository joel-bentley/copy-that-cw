// Per-character stats: recording scored trials and deriving strength, accuracy and response time.
// Pure: no browser imports. The formula is tuned through engine behaviour tests, not pinned here.
import { ALL_CHARACTERS } from './forms';
import type { CharacterStats, Outcome } from './savedState';

/** How many recent outcomes are kept per character. */
const RECENT_KEPT = 20;
/** Each older outcome counts this much less than the one after it. */
const RECENCY_DECAY = 0.8;
/** An untried character's strength, and the pull every character's strength has toward it. */
const PRIOR_STRENGTH = 0.4;
const PRIOR_WEIGHT = 0.5;
/** A correct answer right at the limit scores this much less than an instant one. */
const SLOWNESS_PENALTY = 0.6;
/** The fixed answer limit, which a correct answer's TTR is judged against (until strength moves to the TTR scale). */
const LIMIT_MS = 2000;

export type StatsTable = Record<string, CharacterStats>;

/** Add a scored trial for `ch`. Returns a new table; other characters' entries are untouched. */
export function recordOutcome(stats: StatsTable, ch: string, outcome: Outcome): StatsTable {
  const entry = stats[ch] ?? { recent: [] };
  return { ...stats, [ch]: { ...entry, recent: [...entry.recent, outcome].slice(-RECENT_KEPT) } };
}

/**
 * Replace the most recent outcome for `ch` (e.g. "I was right" turns a miss into a correct answer).
 * No-op if `ch` has no outcomes.
 */
export function amendLastOutcome(stats: StatsTable, ch: string, change: (o: Outcome) => Outcome): StatsTable {
  const entry = stats[ch];
  if (!entry || entry.recent.length === 0) return stats;
  const recent = [...entry.recent];
  recent[recent.length - 1] = change(recent[recent.length - 1]);
  return { ...stats, [ch]: { ...entry, recent } };
}

/** How well one trial went, 0 … 1: a miss is 0, a correct answer scores less the closer it came to the limit. */
function score(o: Outcome): number {
  if (!o.correct) return 0;
  if (o.ttrMs === null) return 1 - SLOWNESS_PENALTY / 2;
  return 1 - SLOWNESS_PENALTY * Math.min(1, Math.max(0, o.ttrMs / LIMIT_MS));
}

/** 0 (weak) … 1 (strong): recency-weighted trial scores, pulled toward a prior while there are few. */
export function strength(entry: CharacterStats | undefined): number {
  let total = PRIOR_STRENGTH * PRIOR_WEIGHT;
  let weights = PRIOR_WEIGHT;
  let w = 1;
  const recent = entry?.recent ?? [];
  for (let i = recent.length - 1; i >= 0; i--) {
    total += score(recent[i]) * w;
    weights += w;
    w *= RECENCY_DECAY;
  }
  return total / weights;
}

export interface CharacterReport {
  character: string;
  /** False until the character has a scored trial. */
  tried: boolean;
  /** 0 (weak) … 1 (strong); null if untried. */
  strength: number | null;
  /** Share correct over the recent outcomes; null if untried. */
  accuracy: number | null;
  /** Mean TTR of the recent correct answers that have one; null if none. */
  averageResponseMs: number | null;
}

/** One entry per character, in table order (letters, numbers, symbols). */
export function characterReport(stats: StatsTable): CharacterReport[] {
  return ALL_CHARACTERS.map((character) => {
    const recent = stats[character]?.recent ?? [];
    if (recent.length === 0) return { character, tried: false, strength: null, accuracy: null, averageResponseMs: null };
    const times = recent.filter((o) => o.correct && o.ttrMs !== null).map((o) => o.ttrMs as number);
    return {
      character,
      tried: true,
      strength: strength(stats[character]),
      accuracy: recent.filter((o) => o.correct).length / recent.length,
      averageResponseMs: times.length > 0 ? times.reduce((a, b) => a + b, 0) / times.length : null,
    };
  });
}

/** The `n` weakest tried characters among `characters`, weakest first. */
export function weakestCharacters(stats: StatsTable, characters: readonly string[], n: number): string[] {
  return characters
    .filter((ch) => (stats[ch]?.recent.length ?? 0) > 0)
    .map((ch) => ({ ch, s: strength(stats[ch]) }))
    .sort((a, b) => a.s - b.s)
    .slice(0, n)
    .map(({ ch }) => ch);
}
