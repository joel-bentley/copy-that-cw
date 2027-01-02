// The single versioned document kept on the device: localStorage in the browser via the Storage port.
// Everything the app remembers between visits lives here. Pure: no browser imports.
//
// Reading is forgiving: a missing or unreadable document, or a bad section within it, falls back to
// that part's defaults, so a corrupted save can never stop the app from starting.
import type { Storage } from './device';
import type { AliasList } from './forms';
import { DEFAULT_LESSONS, knownLessons } from './lessons';

export const SCHEMA_VERSION = 3;

export interface SavedSettings {
  wpm: number;
  toneHz: number;
  sessionMinutes: number;
  /** Carousel lesson ids that are on, in course order. At least one. */
  lessons: string[];
  /** Whether a letter's spoken answer is its NATO word ("Kilo") rather than its letter name ("K"). */
  natoWords: boolean;
}

/** One scored trial for a character. */
export interface Outcome {
  correct: boolean;
  /**
   * Time to recognize: ms from the user hearing the tone end to voice onset, for a correct answer timed by onset.
   * Null for a miss, and for a correct answer timed by recognition (no mic level meter).
   */
  ttrMs: number | null;
  /**
   * A wrong answer that named a character: the character said. Absent for a timeout, a correct
   * answer, or a miss overturned by a Correction.
   */
  said?: string;
  /** When the trial was scored: wall-clock ms. */
  atMs: number;
}

export interface CharacterStats {
  /** Most recent last. */
  recent: Outcome[];
}

export interface IWasRightEntry {
  heard: string;
  character: string;
  atMs: number;
}

/** Readouts over a set of correct answers' TTRs. */
export interface TtrReadouts {
  /** Median TTR of the correct answers that have one; null if none. */
  medianTtrMs: number | null;
  /** Of those answers, the percentage (0–100) at or under the instant mark; null if none. */
  percentInstant: number | null;
}

/** One ended session that scored at least one trial, saved for the session trend. */
export interface SessionSummary extends TtrReadouts {
  /** When the session started (Play from Home): wall-clock ms. */
  startMs: number;
  /** Scored trials. */
  trials: number;
  correct: number;
  /** The Carousel lesson ids that were on. */
  lessons: string[];
  wpm: number;
}

/** How many session summaries are kept: the most recent. */
export const SESSIONS_KEPT = 200;

/** Add a session summary, keeping only the most recent SESSIONS_KEPT. */
export function addSessionSummary(sessions: readonly SessionSummary[], summary: SessionSummary): SessionSummary[] {
  return [...sessions, summary].slice(-SESSIONS_KEPT);
}

export interface SavedState {
  version: typeof SCHEMA_VERSION;
  settings: SavedSettings;
  /** Keyed by character. Characters in lessons that are off keep their entries. */
  stats: Record<string, CharacterStats>;
  iWasRightLog: IWasRightEntry[];
  /** Summaries of ended sessions, oldest first; at most SESSIONS_KEPT. */
  sessions: SessionSummary[];
  /** Changes to the built-in alias list, which stays in code: words added, and built-in words removed. */
  aliases: { added: AliasList; removed: AliasList };
}

/** Allowed range of each numeric setting (inclusive). */
export const SETTING_RANGES = {
  wpm: { min: 20, max: 40 },
  toneHz: { min: 400, max: 1000 },
  sessionMinutes: { min: 1, max: 30 },
} as const;

/**
 * Apply a change from the Settings screen: numbers are rounded and kept in range, and a change
 * that would turn every lesson off is ignored (a session always has characters). Unknown lesson
 * ids are dropped.
 */
export function changeSettings(settings: SavedSettings, change: Partial<SavedSettings>): SavedSettings {
  const next = { ...settings };
  for (const key of Object.keys(SETTING_RANGES) as (keyof typeof SETTING_RANGES)[]) {
    const v = change[key];
    if (isNumber(v)) next[key] = Math.min(SETTING_RANGES[key].max, Math.max(SETTING_RANGES[key].min, Math.round(v)));
  }
  if (Array.isArray(change.lessons)) {
    const lessons = knownLessons(change.lessons);
    if (lessons.length > 0) next.lessons = lessons;
  }
  if (typeof change.natoWords === 'boolean') next.natoWords = change.natoWords;
  return next;
}

/** Whether `lesson` may be turned off: never the last one on (a session always has characters). */
export function canTurnOffLesson(settings: SavedSettings, lesson: string): boolean {
  return settings.lessons.some((l) => l !== lesson);
}

export function defaultSavedState(): SavedState {
  return {
    version: SCHEMA_VERSION,
    settings: { wpm: 30, toneHz: 700, sessionMinutes: 5, lessons: [...DEFAULT_LESSONS], natoWords: false },
    stats: {},
    iWasRightLog: [],
    sessions: [],
    aliases: { added: {}, removed: {} },
  };
}

/** Reset progress: stats, session summaries and the "I was right" log go; settings and alias changes stay. */
export function resetProgress(state: SavedState): SavedState {
  return { ...defaultSavedState(), settings: state.settings, aliases: state.aliases };
}

/** Read the saved document, falling back to defaults for anything missing or unreadable. */
export function loadSavedState(storage: Storage): SavedState {
  let raw: unknown;
  try {
    raw = storage.load();
  } catch {
    return defaultSavedState();
  }
  return parseSavedState(raw);
}

/** Read-modify-write the saved state: each call reloads first, so separate writers don't overwrite each other. */
export function updateSavedState(storage: Storage, change: (state: SavedState) => SavedState): SavedState {
  const next = change(loadSavedState(storage));
  try {
    storage.save(next);
  } catch {
    // Storage full or unavailable (e.g. private browsing): keep going without saving.
  }
  return next;
}

export function parseSavedState(raw: unknown): SavedState {
  const doc = currentDocument(raw);
  const d = defaultSavedState();
  if (!doc) return d;
  return {
    version: SCHEMA_VERSION,
    settings: parseSettings(doc.settings, d.settings),
    stats: parseStats(doc.stats),
    iWasRightLog: Array.isArray(doc.iWasRightLog) ? doc.iWasRightLog.filter(isLogEntry) : d.iWasRightLog,
    sessions: Array.isArray(doc.sessions) ? doc.sessions.filter(isSessionSummary).slice(-SESSIONS_KEPT) : d.sessions,
    aliases: isObject(doc.aliases)
      ? { added: parseAliasList(doc.aliases.added), removed: parseAliasList(doc.aliases.removed) }
      : d.aliases,
  };
}

/**
 * The document in the current version's form, or null if it can't be used.
 * - Version 2's TTRs included the device's delay, so its character stats and session summaries are
 *   dropped; settings, alias changes and the "I was right" log are kept (docs/adr/0004).
 * - Version 1 (the adaptive time limit) is not converted: the app starts from the defaults.
 * Later versions may add sections without bumping the version, or add a conversion here.
 */
function currentDocument(raw: unknown): Record<string, unknown> | null {
  if (!isObject(raw)) return null;
  if (raw.version === SCHEMA_VERSION) return raw;
  if (raw.version === 2) return { ...raw, stats: {}, sessions: [] };
  return null;
}

function parseSettings(raw: unknown, d: SavedSettings): SavedSettings {
  if (!isObject(raw)) return d;
  const inRange = (v: unknown, min: number, max: number, fallback: number) =>
    isNumber(v) && v >= min && v <= max ? v : fallback;
  const lessons = Array.isArray(raw.lessons) ? knownLessons(raw.lessons) : [];
  return {
    wpm: inRange(raw.wpm, SETTING_RANGES.wpm.min, SETTING_RANGES.wpm.max, d.wpm),
    toneHz: inRange(raw.toneHz, SETTING_RANGES.toneHz.min, SETTING_RANGES.toneHz.max, d.toneHz),
    sessionMinutes: inRange(raw.sessionMinutes, SETTING_RANGES.sessionMinutes.min, SETTING_RANGES.sessionMinutes.max, d.sessionMinutes),
    lessons: lessons.length > 0 ? lessons : d.lessons,
    natoWords: typeof raw.natoWords === 'boolean' ? raw.natoWords : d.natoWords,
  };
}

function parseStats(raw: unknown): Record<string, CharacterStats> {
  if (!isObject(raw)) return {};
  const stats: Record<string, CharacterStats> = {};
  for (const [ch, s] of Object.entries(raw)) {
    if (isObject(s) && Array.isArray(s.recent)) stats[ch] = { ...s, recent: s.recent.filter(isOutcome) };
  }
  return stats;
}

function parseAliasList(raw: unknown): AliasList {
  if (!isObject(raw)) return {};
  const list: Record<string, string[]> = {};
  for (const [ch, words] of Object.entries(raw)) {
    if (Array.isArray(words)) list[ch] = words.filter((w): w is string => typeof w === 'string');
  }
  return list;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isOutcome = (v: unknown): v is Outcome =>
  isObject(v) &&
  typeof v.correct === 'boolean' &&
  (v.ttrMs === null || isNumber(v.ttrMs)) &&
  (v.said === undefined || typeof v.said === 'string') &&
  isNumber(v.atMs);
const isLogEntry = (v: unknown): v is IWasRightEntry =>
  isObject(v) && typeof v.heard === 'string' && typeof v.character === 'string' && isNumber(v.atMs);
const isNumberOrNull = (v: unknown) => v === null || isNumber(v);
const isSessionSummary = (v: unknown): v is SessionSummary =>
  isObject(v) &&
  isNumber(v.startMs) &&
  isNumber(v.trials) &&
  isNumber(v.correct) &&
  v.trials >= 1 &&
  v.correct >= 0 &&
  v.correct <= v.trials &&
  isNumberOrNull(v.medianTtrMs) &&
  isNumberOrNull(v.percentInstant) &&
  Array.isArray(v.lessons) &&
  v.lessons.every((l) => typeof l === 'string') &&
  isNumber(v.wpm);
