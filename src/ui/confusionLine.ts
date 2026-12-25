// How a confusion reads in the Stats screen's Confusions list.
import type { Confusion } from '../core/confusions';
import { displayCharacter } from './display';

/** "V → Z, 4 times" (prosigns with an overbar). */
export function confusionLine({ played, said, count }: Confusion): string {
  return `${displayCharacter(played)} → ${displayCharacter(said)}, ${count === 1 ? 'once' : `${count} times`}`;
}
