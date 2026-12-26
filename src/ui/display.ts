// How a character is shown on screen.
import { GROUPS } from '../core/forms';

/** A prosign ("<AR>") shows as its letters with a bar over them ("A̅R̅"); any other character as itself. */
export function displayCharacter(ch: string): string {
  const prosign = /^<([A-Z]+)>$/.exec(ch);
  return prosign ? prosign[1].replace(/./g, '$&̅') : ch;
}

/** Whether a character is a prosign (shown wider, so its glyph is made smaller). */
export const isProsign = (ch: string): boolean => GROUPS.prosigns.includes(ch);
