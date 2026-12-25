// The course the characters are taught in: the Long Island CW Club (LICW) Beginners' Carousel.
// This table is the only LICW-specific thing in the core; everything else is organised by character,
// so another course could be added beside it. Pure: no browser or React imports.

export interface Lesson {
  /** "BC1.1" … "BC2.9". */
  id: string;
  /** In the order the lesson teaches them. */
  characters: readonly string[];
}

/** The 15 Carousel lessons, in course order (BC1 then BC2). */
export const LESSONS: readonly Lesson[] = [
  { id: 'BC1.1', characters: ['R', 'E', 'A'] },
  { id: 'BC1.2', characters: ['T', 'I', 'N'] },
  { id: 'BC1.3', characters: ['P', 'S', 'G'] },
  { id: 'BC1.4', characters: ['L', 'C', 'D'] },
  { id: 'BC1.5', characters: ['H', 'O', 'F'] },
  { id: 'BC1.6', characters: ['U', 'W', 'B'] },
  { id: 'BC2.1', characters: ['K', 'M', 'Y'] },
  { id: 'BC2.2', characters: ['5', '9', ','] },
  { id: 'BC2.3', characters: ['Q', 'X', 'V'] },
  { id: 'BC2.4', characters: ['7', '3', '?'] },
  { id: 'BC2.5', characters: ['<AR>', '<SK>', '<BT>'] },
  { id: 'BC2.6', characters: ['1', '6', '.'] },
  { id: 'BC2.7', characters: ['Z', 'J', '/'] },
  { id: 'BC2.8', characters: ['2', '8', '<BK>'] },
  { id: 'BC2.9', characters: ['4', '0'] },
];

/** What a new install starts with. */
export const DEFAULT_LESSONS: readonly string[] = ['BC1.1'];

/** The known lesson ids among `ids`, in course order, without repeats. */
export function knownLessons(ids: readonly unknown[]): string[] {
  return LESSONS.filter((l) => ids.includes(l.id)).map((l) => l.id);
}

/** The characters of the given lessons (unknown ids are ignored). */
export function lessonCharacters(ids: readonly string[]): string[] {
  return LESSONS.filter((l) => ids.includes(l.id)).flatMap((l) => l.characters);
}
