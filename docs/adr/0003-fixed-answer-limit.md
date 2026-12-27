# A fixed 2 s answer limit instead of an adaptive one

> The 600 ms instant mark below is now 900 ms, and TTR no longer includes the device's delay: see ADR 0004.

The app used to have one adaptive time limit (3 s to start, −3% per correct answer, +15% per miss) that held the learner at about 85% correct, and a correct answer's strength was judged against that limit. Strength is now judged on a fixed scale instead: Time to recognize (TTR) at or under 600 ms is instant, and at or over 2 s gets no speed credit. With that scale, an adaptive limit counts slowness twice. Once the limit has fallen to, say, 0.8 s, a correct answer at 1.0 s is a miss (accuracy drops and the spoken answer plays) and is also slow on the TTR scale. So the limit is now fixed at 2 s, the same mark where TTR credit reaches zero. A miss means "didn't know it, or too slow to earn any credit", and speed is measured only by TTR.

## Considered options

- **Keep the adaptive limit, for pacing only.** It keeps steady pressure on the learner, but it still decides what counts as a miss, so it still feeds accuracy and strength.
- **A fixed limit with a setting (1–6 s, default 3 s).** Gentler for brand-new characters, but it adds a setting, and anything over 2 s earns no speed credit anyway. The Long Island CW Club (LICW) teaches Instant Character Recognition (ICR) from the first lesson, so a 2 s cap from the start fits.

## Consequences

- The time limit is no longer saved, shown on Home or in the summary, or changed by "I was right".
- In the Step 0 tests, median voice onset was about 0.9 s, so a known character has plenty of room, and a character that is still being counted out often won't make it.
