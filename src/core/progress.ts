// The learner's progress and preferences outside a session: settings, reset, character stats and the
// accepted-mishearings list. Every change goes through one read-modify-save helper on the saved
// state. Pure: no browser or React imports.
import type { Clock, Storage, Unsubscribe } from './device';
import { BUILTIN_ALIASES, type AliasList } from './forms';
import { lessonCharacters } from './lessons';
import {
  activeAliases,
  addAlias,
  aliasList,
  aliasSuggestions,
  removeAlias,
  type AliasSuggestion,
  type CharacterAliases,
} from './aliases';
import {
  canTurnOffLesson,
  changeSettings,
  loadSavedState,
  resetProgress,
  updateSavedState,
  type SavedSettings,
  type SavedState,
  type SessionSummary,
} from './savedState';
import { characterReport, recentMedianTtr, type CharacterReport } from './stats';
import { confusionReport, type Confusion } from './confusions';

/** One session on the Stats trend. */
export interface TrendPoint {
  /** When the session started: wall-clock ms. */
  startMs: number;
  /** Correct out of scored trials, 0–1. */
  accuracy: number;
  /** The session's median TTR; null if it had none (a gap in the TTR line). */
  medianTtrMs: number | null;
}

export interface Progress {
  /** The saved settings (what the next session will use). */
  getSettings(): SavedSettings;
  /**
   * Change and save settings; they apply from the next session. Numbers are kept in range, and
   * turning the last lesson off, and unknown lesson ids, are ignored. Returns the settings now saved.
   */
  changeSettings(change: Partial<SavedSettings>): SavedSettings;
  /** Whether Carousel lesson `lesson` may be turned off in `settings` (never the last one on). */
  canTurnOffLesson(settings: SavedSettings, lesson: string): boolean;
  /**
   * Start over: clear character stats, session summaries and the "I was right" log (settings and
   * alias changes stay). Ignored during a session; the UI asks for confirmation first.
   */
  resetProgress(): void;
  /**
   * Every character's stats, in table order (letters, numbers, symbols, prosigns), from the saved
   * state, with whether its lesson is on in the saved settings.
   */
  characterStats(): CharacterProgress[];
  /**
   * Home's median TTR: over the recent trials (each character's strength window) of the characters
   * in the lessons that are on in the saved settings. Null with no TTR.
   */
  recentMedianTtrMs(): number | null;
  /** Summaries of ended sessions (for the session trend), oldest first; at most the latest 200. */
  sessionSummaries(): SessionSummary[];
  /** The Stats session trend: one point per saved summary, oldest to newest. */
  sessionTrend(): TrendPoint[];
  /** Which character was said for which in saved wrong answers: (played → said) pairs, most frequent first. */
  confusions(): Confusion[];
  /** The alias list the matcher uses: built-in words with the learner's changes applied. */
  activeAliases(): AliasList;
  /** The accepted mishearings, grouped by character in table order. */
  aliasList(): CharacterAliases[];
  /** Heard words corrected to the same character at least twice that aren't accepted yet. */
  aliasSuggestions(): AliasSuggestion[];
  /** Accept a (suggested) word for a character from the next trial; ignored if the word already names a character. */
  addAlias(character: string, word: string): void;
  /** Stop accepting an alias, built-in or added, from the next trial. */
  removeAlias(character: string, word: string): void;
  /** Called after every change this service saves. */
  subscribe(listener: () => void): Unsubscribe;
}

export interface CharacterProgress extends CharacterReport {
  /** Whether the character's Carousel lesson is on (it will be played next session). */
  lessonOn: boolean;
}

export interface ProgressOptions {
  storage: Storage;
  /** The device clock: strength fades with wall-clock time since a character was last heard. */
  clock: Pick<Clock, 'wallMs'>;
  /** The built-in alias list (from code); the learner's saved changes are applied to it. */
  builtInAliases?: AliasList;
  /** False while a session is in progress: reset is refused then. */
  resetAllowed?: () => boolean;
}

export function createProgress({ storage, clock, builtInAliases = BUILTIN_ALIASES, resetAllowed = () => true }: ProgressOptions): Progress {
  const listeners = new Set<() => void>();
  const load = () => loadSavedState(storage);

  /** Read-modify-save the saved state and tell subscribers. */
  function update(change: (state: SavedState) => SavedState): SavedState {
    const next = updateSavedState(storage, change);
    for (const l of [...listeners]) l();
    return next;
  }

  return {
    getSettings: () => load().settings,
    changeSettings: (change) => update((state) => ({ ...state, settings: changeSettings(state.settings, change) })).settings,
    canTurnOffLesson,
    resetProgress() {
      if (resetAllowed()) update(resetProgress);
    },
    characterStats() {
      const state = load();
      const on = new Set(lessonCharacters(state.settings.lessons));
      return characterReport(state.stats, clock.wallMs()).map((r) => ({ ...r, lessonOn: on.has(r.character) }));
    },
    recentMedianTtrMs() {
      const state = load();
      return recentMedianTtr(state.stats, lessonCharacters(state.settings.lessons));
    },
    sessionSummaries: () => load().sessions,
    sessionTrend: () =>
      load().sessions.map((s) => ({ startMs: s.startMs, accuracy: s.correct / s.trials, medianTtrMs: s.medianTtrMs })),
    confusions: () => confusionReport(load().stats),
    activeAliases: () => activeAliases(builtInAliases, load().aliases),
    aliasList: () => aliasList(builtInAliases, load().aliases),
    aliasSuggestions() {
      const state = load();
      return aliasSuggestions(state.iWasRightLog, activeAliases(builtInAliases, state.aliases));
    },
    addAlias(character, word) {
      update((state) => ({ ...state, aliases: addAlias(builtInAliases, state.aliases, character, word) }));
    },
    removeAlias(character, word) {
      update((state) => ({ ...state, aliases: removeAlias(builtInAliases, state.aliases, character, word) }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
