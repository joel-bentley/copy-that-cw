// The scheduler: picks the next character for a session. Pure: no browser imports.
//
// - Weighted random toward weak characters, with a floor so every character keeps some chance.
// - A missed character is booked to come back 3–5 trials later. The booking stands until the
//   character is scored again: a pick that is dropped unscored (Pause) leaves it due.
// - The same character is never picked twice in a row.
import type { RandomSource } from './device';

/** Every character's weight is at least this, so strong characters still come up. */
const MIN_WEIGHT = 0.1;
/** A miss comes back this many trials later, at the soonest… */
const RETURN_MIN = 3;
/** …and at the latest. */
const RETURN_MAX = 5;

export interface Scheduler {
  /**
   * Pick the next character from `pool` (the enabled characters).
   * `strength(ch)` is 0 (weak) … 1 (strong).
   */
  pick(pool: readonly string[], strength: (ch: string) => number): string;
  /** The character just played was missed: book it to come back soon. */
  missed(ch: string): void;
  /** The character just played was answered correctly: any booked return is done. */
  answered(ch: string): void;
  /** A miss was overturned ("I was right"): cancel its booked return. */
  unmissed(ch: string): void;
  /** Forget the session's history (a new session starts). */
  reset(): void;
}

export function createScheduler(random: RandomSource): Scheduler {
  let trial = 0; // number of picks so far
  let last: string | null = null;
  /** Booked returns: character → the trial number it must be played by. */
  let returns = new Map<string, number>();

  function pickWeighted(candidates: readonly string[], strength: (ch: string) => number): string {
    const weights = candidates.map((ch) => MIN_WEIGHT + (1 - clamp01(strength(ch))) ** 2);
    let r = random.next() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r < 0) return candidates[i];
    }
    return candidates[candidates.length - 1];
  }

  return {
    pick(pool, strength) {
      const candidates = pool.filter((ch) => ch !== last);
      const choices = candidates.length > 0 ? candidates : pool;
      // A booked return that is due (or overdue, after a dropped pick) wins, the most overdue
      // first; otherwise weighted random. The booking is only settled once the character is scored.
      let due: string | undefined;
      for (const ch of choices) {
        const at = returns.get(ch);
        if (at !== undefined && at <= trial && (due === undefined || at < returns.get(due)!)) due = ch;
      }
      const ch = due ?? pickWeighted(choices, strength);
      last = ch;
      trial++;
      return ch;
    },
    missed(ch) {
      // `trial` is now the number of the next pick; the missed one was trial - 1.
      const missedAt = trial - 1;
      const taken = new Set(returns.values());
      const free: number[] = [];
      for (let t = missedAt + RETURN_MIN; t <= missedAt + RETURN_MAX; t++) if (!taken.has(t)) free.push(t);
      // At most two earlier misses can hold slots in this range, so one is always free.
      if (free.length > 0) returns.set(ch, free[Math.floor(random.next() * free.length)]);
    },
    answered(ch) {
      returns.delete(ch);
    },
    unmissed(ch) {
      returns.delete(ch);
    },
    reset() {
      trial = 0;
      last = null;
      returns = new Map();
    },
  };
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
