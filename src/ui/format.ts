// How readouts are written on screen.

/** A time in seconds to one decimal place: "1.2 s". */
export const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s';
/** A TTR in seconds, or a dash when there is none. */
export const secondsOrDash = (ms: number | null) => (ms === null ? '—' : seconds(ms));
/** A share (0–1) as a whole percentage, or a dash when there is none. */
export const percentOrDash = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
