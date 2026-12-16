// The adaptive answer time limit: how long after the tone ends the voice onset must come.
// Tuned to keep the learner at about 85% correct (0.97^n ≈ 1.15 when n ≈ 4.6 correct per miss).

export const INITIAL_TIME_LIMIT_MS = 3000;
export const MIN_TIME_LIMIT_MS = 500;
export const MAX_TIME_LIMIT_MS = 6000;
const CORRECT_FACTOR = 0.97;
const MISS_FACTOR = 1.15;

export function clampTimeLimit(ms: number): number {
  return Math.min(MAX_TIME_LIMIT_MS, Math.max(MIN_TIME_LIMIT_MS, ms));
}

/** The limit after a trial. For "I was right": restore the limit from before the miss, then call this with `correct = true`. */
export function nextTimeLimit(ms: number, correct: boolean): number {
  return clampTimeLimit(ms * (correct ? CORRECT_FACTOR : MISS_FACTOR));
}
