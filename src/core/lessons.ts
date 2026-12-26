// The course the characters are taught in: the Long Island CW Club (LICW) Beginners' Carousel.
// This table is the only LICW-specific thing in the core; everything else is organised by character,
// so another course could be added beside it. Pure: no browser or React imports.

/** A lesson id: "BC1.1" … "BC2.9". */
export type LessonId = string;

/** The Carousel's blocks, in course order. */
export const LESSON_BLOCKS = ['BC1', 'BC2'] as const;
export type LessonBlock = (typeof LESSON_BLOCKS)[number];

export interface Lesson {
  id: LessonId;
  block: LessonBlock;
  /** In the order the lesson teaches them. */
  characters: readonly string[];
}

/** The 15 Carousel lessons, in course order (BC1 then BC2). */
export const LESSONS: readonly Lesson[] = [
  { id: 'BC1.1', block: 'BC1', characters: ['R', 'E', 'A'] },
  { id: 'BC1.2', block: 'BC1', characters: ['T', 'I', 'N'] },
  { id: 'BC1.3', block: 'BC1', characters: ['P', 'S', 'G'] },
  { id: 'BC1.4', block: 'BC1', characters: ['L', 'C', 'D'] },
  { id: 'BC1.5', block: 'BC1', characters: ['H', 'O', 'F'] },
  { id: 'BC1.6', block: 'BC1', characters: ['U', 'W', 'B'] },
  { id: 'BC2.1', block: 'BC2', characters: ['K', 'M', 'Y'] },
  { id: 'BC2.2', block: 'BC2', characters: ['5', '9', ','] },
  { id: 'BC2.3', block: 'BC2', characters: ['Q', 'X', 'V'] },
  { id: 'BC2.4', block: 'BC2', characters: ['7', '3', '?'] },
  { id: 'BC2.5', block: 'BC2', characters: ['<AR>', '<SK>', '<BT>'] },
  { id: 'BC2.6', block: 'BC2', characters: ['1', '6', '.'] },
  { id: 'BC2.7', block: 'BC2', characters: ['Z', 'J', '/'] },
  { id: 'BC2.8', block: 'BC2', characters: ['2', '8', '<BK>'] },
  { id: 'BC2.9', block: 'BC2', characters: ['4', '0'] },
];

/** What a new install starts with. */
export const DEFAULT_LESSONS: readonly LessonId[] = ['BC1.1'];

/** The known lesson ids among `ids`, in course order, without repeats. */
export function knownLessons(ids: readonly unknown[]): LessonId[] {
  return LESSONS.filter((l) => ids.includes(l.id)).map((l) => l.id);
}

/** The characters of the given lessons (unknown ids are ignored). */
export function lessonCharacters(ids: readonly LessonId[]): string[] {
  return LESSONS.filter((l) => ids.includes(l.id)).flatMap((l) => l.characters);
}
