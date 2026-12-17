# Recorded spoken answers instead of speech synthesis

After a miss the app says the answer aloud, and v1 did that with `speechSynthesis`. On the iPhone, the tone of the next character was then too quiet. Measured on the iPhone with AirPods (v1.1 issue 01, section 4, 2026-12-16):

- after `speechSynthesis` speaks, Web Audio output stays quieter for about **2.3 s**. A tone 2 s after the speech ended was quiet for its first half;
- opening or closing the mic made no difference, and the base levels of the tone and chime were fine;
- a recorded "Bravo" (Piper TTS, about -15.5 LUFS) played through Web Audio, followed by the tone at a 0 s delay: the tone sounded normal.

In the app the next character follows a miss after about 0.8 s, well inside that quieter period.

So the spoken answer is now a recording, one clip per character, played through Web Audio like every other sound. `speechSynthesis` is gone from the app. The clips are made with Piper TTS and its public-domain `en_US-ljspeech-high` voice by `scripts/spoken-answers.ts`, and committed. They are imported as assets, so the service worker precaches them and the app still works offline. They load during "Starting…", and a failed load is a setup failure: a session never runs without them. This reverses "There are no audio files" in `DESIGN.md`.

## Considered options

- **Wait about 2.5 s after every miss** before the next character, keeping `speechSynthesis`. Rejected: it is over the agreed 1.5 s limit for the pause after a miss, and it slows every drill down at the moment the learner most needs to keep going.
- **Keep `speechSynthesis` as a fallback** if a clip fails to load. Rejected: the fallback brings back the quiet tone it was meant to remove. It would also keep a second code path (and iOS's speech priming in the user gesture) for a case that should only happen on a first visit with no connection. Showing a setup failure is simpler and honest.

## Consequences

- About 150 KB of MP3s in the repo and the build, cached by the service worker.
- Changing a spoken answer means running the script again (it needs Python, for Piper, and ffmpeg), and listening to the clips.
- Made at the same time: numbers are now spoken by their plain names ("Nine", not "Niner"). The NATO number words are still accepted as answers.
