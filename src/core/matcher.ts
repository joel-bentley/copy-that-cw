// Answer matcher: does new transcript text name the played character, another one, or nothing?
// Pure: no browser or React imports.
import { ALL_CHARACTERS, answerForms, BUILTIN_ALIASES, type AliasList } from './forms';

export type MatchResult =
  | { kind: 'correct' }
  | { kind: 'other'; character: string }
  | { kind: 'none' };

/**
 * Lower-case, drop punctuation that recognizers attach to words ("Delta." → "delta",
 * "Um, Delta" → "um delta"), split hyphens ("X-ray" → "x ray"). A bare symbol ("?", "/")
 * is kept as its own word.
 */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/([a-z0-9])[.,!?;:]+(?=\s|$)/g, '$1')
    .replace(/[^a-z0-9.,/?\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The whole text, then its last 3 words ("uh, end of message"), last 2 words, and last word. */
function candidates(text: string): string[] {
  const n = normalize(text);
  if (!n) return [];
  const words = n.split(' ');
  const out = [n];
  for (const k of [3, 2, 1]) if (words.length > k) out.push(words.slice(-k).join(' '));
  return out;
}

function formsOf(ch: string, aliases: AliasList): Set<string> {
  return new Set([...answerForms(ch), ...(aliases[ch] ?? [])].map(normalize));
}

// Generic lookup, built lazily per alias list. Earlier characters win ambiguous words ("oh" → O).
const lookups = new WeakMap<AliasList, Map<string, string>>();
function lookupFor(aliases: AliasList): Map<string, string> {
  let lookup = lookups.get(aliases);
  if (!lookup) {
    lookup = new Map();
    for (const ch of ALL_CHARACTERS) {
      for (const form of formsOf(ch, aliases)) if (!lookup.has(form)) lookup.set(form, ch);
    }
    lookups.set(aliases, lookup);
  }
  return lookup;
}

/** Every character the (whole) text is an answer form or alias of, in table order. */
export function charactersNamedBy(text: string, aliases: AliasList): string[] {
  const n = normalize(text);
  return n ? ALL_CHARACTERS.filter((ch) => formsOf(ch, aliases).has(n)) : [];
}

/**
 * Match new transcript text against the played character. Target-aware: if the whole text or
 * its last 1–3 words is any of the target's forms or aliases it is correct, so ambiguous words
 * ("oh") count for every character they name. Otherwise it reports another character it names,
 * or nothing yet.
 */
export function matchAnswer(text: string, target: string, aliases: AliasList = BUILTIN_ALIASES): MatchResult {
  const cands = candidates(text);
  const targetForms = formsOf(target, aliases);
  if (cands.some((c) => targetForms.has(c))) return { kind: 'correct' };
  const lookup = lookupFor(aliases);
  for (const c of cands) {
    const character = lookup.get(c);
    if (character !== undefined) return { kind: 'other', character };
  }
  return { kind: 'none' };
}

/** Whether new transcript text overturns a miss: "right" as a word anywhere ("I was right", "that's right"). */
export function saysRight(text: string): boolean {
  return normalize(text).split(' ').includes('right');
}
