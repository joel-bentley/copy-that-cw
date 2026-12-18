// The single versioned document kept on the device: localStorage in the browser via the Storage port.
// Everything the app remembers between visits lives here. Pure: no browser imports.
//
// Reading is forgiving: a missing or unreadable document, or a bad section within it, falls back to
// that part's defaults, so a corrupted save can never stop the app from starting.
import type { Storage } from './device';
import { GROUPS, type AliasList, type Group } from './forms';
import { clampTimeLimit, INITIAL_TIME_LIMIT_MS } from './timeLimit';

export const SCHEMA_VERSION = 1;

export interface SavedSettings {
  wpm: number;
  toneHz: number;
  sessionMinutes: number;
  groups: Group[];
}

/** One scored trial for a character. */
export interface Outcome {
  correct: boolean;
  /** Correct answers: ms from tone end to answer. Null for a miss. */
  responseMs: number | null;
  /** The time limit the trial was played under, so strength can judge a correct answer's speed. */
  timeLimitMs?: number;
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

export interface SavedState {
  version: typeof SCHEMA_VERSION;
  settings: SavedSettings;
  timeLimitMs: number;
  /** Keyed by character. Characters in disabled groups keep their entries. */
  stats: Record<string, CharacterStats>;
  iWasRightLog: IWasRightEntry[];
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
 * that would turn every group off is ignored (a session always has characters).
 */
export function changeSettings(settings: SavedSettings, change: Partial<SavedSettings>): SavedSettings {
  const next = { ...settings };
  for (const key of Object.keys(SETTING_RANGES) as (keyof typeof SETTING_RANGES)[]) {
    const v = change[key];
    if (isNumber(v)) next[key] = Math.min(SETTING_RANGES[key].max, Math.max(SETTING_RANGES[key].min, Math.round(v)));
  }
  if (change.groups) {
    const groups = (Object.keys(GROUPS) as Group[]).filter((g) => change.groups!.includes(g));
    if (groups.length > 0) next.groups = groups;
  }
  return next;
}

/** Whether `group` may be turned off: never the last enabled one (a session always has characters). */
export function canTurnOffGroup(settings: SavedSettings, group: Group): boolean {
  return settings.groups.some((g) => g !== group);
}

export function defaultSavedState(): SavedState {
  return {
    version: SCHEMA_VERSION,
    settings: { wpm: 30, toneHz: 700, sessionMinutes: 5, groups: ['letters'] },
    timeLimitMs: INITIAL_TIME_LIMIT_MS,
    stats: {},
    iWasRightLog: [],
    aliases: { added: {}, removed: {} },
  };
}

/** Reset progress: stats, the time limit and the "I was right" log go; settings and alias changes stay. */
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
  const doc = migrate(raw);
  const d = defaultSavedState();
  if (!doc) return d;
  return {
    version: SCHEMA_VERSION,
    settings: parseSettings(doc.settings, d.settings),
    timeLimitMs: isNumber(doc.timeLimitMs) ? clampTimeLimit(doc.timeLimitMs) : d.timeLimitMs,
    stats: parseStats(doc.stats),
    iWasRightLog: Array.isArray(doc.iWasRightLog) ? doc.iWasRightLog.filter(isLogEntry) : d.iWasRightLog,
    aliases: isObject(doc.aliases)
      ? { added: parseAliasList(doc.aliases.added), removed: parseAliasList(doc.aliases.removed) }
      : d.aliases,
  };
}

/**
 * Bring an older document up to the current schema. Add a case per version bump
 * (e.g. `if (doc.version === 1) doc = { ...doc, version: 2, newField: … }`).
 * Returns null for anything that isn't a document we understand, including a newer version.
 */
function migrate(raw: unknown): Record<string, unknown> | null {
  if (!isObject(raw)) return null;
  if (raw.version === SCHEMA_VERSION) return raw;
  return null;
}

function parseSettings(raw: unknown, d: SavedSettings): SavedSettings {
  if (!isObject(raw)) return d;
  const inRange = (v: unknown, min: number, max: number, fallback: number) =>
    isNumber(v) && v >= min && v <= max ? v : fallback;
  const groups = Array.isArray(raw.groups)
    ? (Object.keys(GROUPS) as Group[]).filter((g) => (raw.groups as unknown[]).includes(g))
    : [];
  return {
    wpm: inRange(raw.wpm, SETTING_RANGES.wpm.min, SETTING_RANGES.wpm.max, d.wpm),
    toneHz: inRange(raw.toneHz, SETTING_RANGES.toneHz.min, SETTING_RANGES.toneHz.max, d.toneHz),
    sessionMinutes: inRange(raw.sessionMinutes, SETTING_RANGES.sessionMinutes.min, SETTING_RANGES.sessionMinutes.max, d.sessionMinutes),
    groups: groups.length > 0 ? groups : d.groups,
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
  (v.responseMs === null || isNumber(v.responseMs)) &&
  (v.timeLimitMs === undefined || isNumber(v.timeLimitMs));
const isLogEntry = (v: unknown): v is IWasRightEntry =>
  isObject(v) && typeof v.heard === 'string' && typeof v.character === 'string' && isNumber(v.atMs);
