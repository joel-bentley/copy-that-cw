// The scale the TTR charts are drawn on (the per-character chart and the session trend), and the
// core's two TTR marks drawn on it.
import { ANSWER_LIMIT_MS, INSTANT_TTR_MS } from '../core/stats';

/** TTR charts run from 0 to this; slower values are drawn at the end. */
export const TTR_SCALE_MS = 2500;

/** A mark's axis label: "0.9 s", "2 s". */
const markLabel = (ms: number) => `${ms / 1000} s`;

/** The instant mark and the answer limit (where TTR earns no speed credit). */
export const TTR_MARKS = {
  instant: { ms: INSTANT_TTR_MS, label: markLabel(INSTANT_TTR_MS) },
  limit: { ms: ANSWER_LIMIT_MS, label: markLabel(ANSWER_LIMIT_MS) },
} as const;
