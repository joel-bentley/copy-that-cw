// The accepted-mishearings (alias) list: the built-in list from code with the learner's changes
// applied, and suggestions drawn from the "I was right" log. Pure: no browser or React imports.
import { ALL_CHARACTERS, type AliasList } from './forms';
import { charactersNamedBy, normalize } from './matcher';
import type { IWasRightEntry, SavedState } from './savedState';

/** A heard word must be corrected to the same character this many times to be suggested. */
export const SUGGEST_AFTER_CORRECTIONS = 2;

export type AliasChanges = SavedState['aliases'];

export interface AliasEntry {
  word: string;
  /** From the built-in list (as opposed to added by the learner). */
  builtIn: boolean;
}

export interface CharacterAliases {
  character: string;
  aliases: AliasEntry[];
}

export interface AliasSuggestion {
  word: string;
  character: string;
  /** How many times it was corrected to that character. */
  count: number;
}

const has = (list: AliasList, ch: string, word: string) => (list[ch] ?? []).includes(word);
const without = (list: AliasList, ch: string, word: string): AliasList => {
  const rest = (list[ch] ?? []).filter((w) => w !== word);
  const next: Record<string, readonly string[]> = { ...list };
  if (rest.length > 0) next[ch] = rest;
  else delete next[ch];
  return next;
};
const withWord = (list: AliasList, ch: string, word: string): AliasList =>
  has(list, ch, word) ? list : { ...list, [ch]: [...(list[ch] ?? []), word] };

/**
 * Every accepted alias, grouped by character in table order (characters without any left out).
 * A built-in alias shipped in a later update shows up unless the learner removed that very word.
 */
export function aliasList(builtIn: AliasList, changes: AliasChanges): CharacterAliases[] {
  return ALL_CHARACTERS.flatMap((character) => {
    const aliases: AliasEntry[] = [
      ...(builtIn[character] ?? []).filter((w) => !has(changes.removed, character, w)).map((word) => ({ word, builtIn: true })),
      ...(changes.added[character] ?? [])
        .filter((w) => !has(builtIn, character, w))
        .map((word) => ({ word, builtIn: false })),
    ];
    return aliases.length > 0 ? [{ character, aliases }] : [];
  });
}

/** The alias list the matcher uses. */
export function activeAliases(builtIn: AliasList, changes: AliasChanges): AliasList {
  const list: Record<string, string[]> = {};
  for (const { character, aliases } of aliasList(builtIn, changes)) list[character] = aliases.map((a) => a.word);
  return list;
}

/**
 * Heard words corrected to the same character at least twice, most corrected first. A word that
 * is already an answer or alias of any character is left out: of another character, so a
 * two-character confusion stays a miss; of the same one, because it's already accepted.
 */
export function aliasSuggestions(log: readonly IWasRightEntry[], active: AliasList): AliasSuggestion[] {
  const counts = new Map<string, AliasSuggestion>();
  for (const { heard, character } of log) {
    const word = normalize(heard);
    if (!word) continue; // a timeout with nothing heard
    const key = `${character}\u0000${word}`;
    const s = counts.get(key) ?? { word, character, count: 0 };
    counts.set(key, { ...s, count: s.count + 1 });
  }
  return [...counts.values()]
    .filter((s) => s.count >= SUGGEST_AFTER_CORRECTIONS && charactersNamedBy(s.word, active).length === 0)
    .sort((a, b) => b.count - a.count);
}

/**
 * Accept `word` for `character`. A word that already names a character is ignored, so an alias
 * can never make two characters share a word.
 */
export function addAlias(builtIn: AliasList, changes: AliasChanges, character: string, heard: string): AliasChanges {
  const word = normalize(heard);
  if (!word || !ALL_CHARACTERS.includes(character)) return changes;
  if (charactersNamedBy(word, activeAliases(builtIn, changes)).length > 0) return changes;
  if (has(builtIn, character, word)) return { ...changes, removed: without(changes.removed, character, word) };
  return { ...changes, added: withWord(changes.added, character, word) };
}

/** Stop accepting `word` for `character`, whether built in or added. */
export function removeAlias(builtIn: AliasList, changes: AliasChanges, character: string, word: string): AliasChanges {
  return {
    added: without(changes.added, character, word),
    removed: has(builtIn, character, word) ? withWord(changes.removed, character, word) : changes.removed,
  };
}
