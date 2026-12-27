// Per-character stats: recording scored trials and deriving strength, accuracy and Time to recognize (TTR).
// Pure: no browser imports. Strength is on the fixed TTR scale (see DESIGN.md, "Time to recognize and strength").
import { ALL_CHARACTERS } from './forms';
import type { CharacterStats, Outcome, TtrReadouts } from './savedState';

/** How many recent outcomes are kept per character (more than strength uses, so Stats has more to show). */
const RECENT_KEPT = 20;
/** Strength is judged over this many of the most recent trials. */
const STRENGTH_WINDOW = 10;
/** Below this many trials, strength is scaled down in proportion. */
const FULL_TRIALS = 5;
/** The instant mark: a TTR at or under this is instant (speed score 1). Its source: docs/adr/0004. */
export const INSTANT_TTR_MS = 900;
/**
 * The 2 s mark, which is both the answer limit (the voice onset must come within this long after the
 * tone ends) and where TTR earns no speed credit. One mark on purpose: see docs/adr/0003.
 */
export const ANSWER_LIMIT_MS = 2000;
/** Strength halves for every this many ms since the character was last heard. */
const HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000;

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

/** 1 at the instant mark or less, 0 at 2 s or more, on a log scale in between. */
function speedScore(ttrMs: number): number {
  if (ttrMs <= INSTANT_TTR_MS) return 1;
  if (ttrMs >= ANSWER_LIMIT_MS) return 0;
  return Math.log(ANSWER_LIMIT_MS / ttrMs) / Math.log(ANSWER_LIMIT_MS / INSTANT_TTR_MS);
}

/** The median, or null for an empty list. */
export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** TTRs of the correct answers that have one. */
const ttrs = (outcomes: readonly Outcome[]) =>
  outcomes.filter((o) => o.correct && o.ttrMs !== null).map((o) => o.ttrMs as number);

/**
 * 0 (weak) … 1 (strong), at wall-clock time `nowMs`: over the last 10 trials, accuracy × the speed
 * score of the median TTR (accuracy alone if none has a TTR), scaled down below 5 trials, and halved
 * for every 7 days since the character was last heard. Untried: 0.
 */
export function strength(entry: CharacterStats | undefined, nowMs: number): number {
  const last = (entry?.recent ?? []).slice(-STRENGTH_WINDOW);
  if (last.length === 0) return 0;
  const accuracy = last.filter((o) => o.correct).length / last.length;
  const m = median(ttrs(last));
  const speed = m === null ? 1 : speedScore(m);
  const base = accuracy * speed * Math.min(1, last.length / FULL_TRIALS);
  const sinceMs = Math.max(0, nowMs - last[last.length - 1].atMs);
  return base * 0.5 ** (sinceMs / HALF_LIFE_MS);
}

export interface CharacterReport {
  character: string;
  /** False until the character has a scored trial. */
  tried: boolean;
  /** 0 (weak) … 1 (strong); 0 if untried. */
  strength: number;
  /** Share correct over the recent outcomes; null if untried. */
  accuracy: number | null;
  /** Median TTR of the recent correct answers that have one; null if none. */
  medianTtrMs: number | null;
}

/** One entry per character, in table order (letters, numbers, symbols, prosigns), at wall-clock time `nowMs`. */
export function characterReport(stats: StatsTable, nowMs: number): CharacterReport[] {
  return ALL_CHARACTERS.map((character) => {
    const recent = stats[character]?.recent ?? [];
    if (recent.length === 0) return { character, tried: false, strength: 0, accuracy: null, medianTtrMs: null };
    return {
      character,
      tried: true,
      strength: strength(stats[character], nowMs),
      accuracy: recent.filter((o) => o.correct).length / recent.length,
      medianTtrMs: median(ttrs(recent)),
    };
  });
}

/**
 * The median TTR over the recent trials (each character's strength window, its last 10) of
 * `characters`, pooled: the correct answers that have a TTR. Null if none.
 */
export function recentMedianTtr(stats: StatsTable, characters: readonly string[]): number | null {
  return median(characters.flatMap((ch) => ttrs((stats[ch]?.recent ?? []).slice(-STRENGTH_WINDOW))));
}

/** The `n` weakest tried characters among `characters`, weakest first. */
export function weakestCharacters(stats: StatsTable, characters: readonly string[], n: number, nowMs: number): string[] {
  return characters
    .filter((ch) => (stats[ch]?.recent.length ?? 0) > 0)
    .map((ch) => ({ ch, s: strength(stats[ch], nowMs) }))
    .sort((a, b) => a.s - b.s)
    .slice(0, n)
    .map(({ ch }) => ch);
}

/**
 * Readouts over a list of TTRs (of correct answers): their median, and the percentage (0–100) that
 * are instant (at or under the instant mark). Both null for an empty list.
 */
export function ttrReadouts(ttrMs: readonly number[]): TtrReadouts {
  if (ttrMs.length === 0) return { medianTtrMs: null, percentInstant: null };
  return {
    medianTtrMs: median([...ttrMs]),
    percentInstant: (100 * ttrMs.filter((t) => t <= INSTANT_TTR_MS).length) / ttrMs.length,
  };
}
