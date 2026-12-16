# Copy That — Morse Head-Copy Trainer — Design

A personal app for learning to copy Morse code in your head. It plays one character, you say what it was, and it tells you whether you were right. Built for a small number of users (the author and a few friends). Keeping it simple is a requirement: few settings and no accounts.

## Platform & stack
- **Installable web app (PWA)**, mainly for **Chrome on an Android tablet**. iPhone Safari may work, but that is not guaranteed.
- React + Vite + TypeScript, hosted on **GitHub Pages** from a public repo and deployed automatically on push by a GitHub Action. HTTPS is required for microphone access.
- A service worker caches the app's files so it loads instantly. Speech recognition uses on-device recognition (`processLocally`) when Chrome offers it, and Google's online recognizer otherwise.
- No accounts and no backend. Everything is stored in `localStorage` with a version number: settings, character strengths, the current time limit, and the "I was right" log.
- The core logic is plain TypeScript with Vitest unit tests, kept separate from React and browser APIs: Morse timing, the scheduler, the adaptive time limit, and answer matching.

## Step 0 — speech test page (go/no-go)
Before building the app, a single-page test runs on the tablet. It plays a character, listens continuously, and logs what it hears. It also reports which features are available: `processLocally` and `phrases`.

**Pass criteria:**
- About 95% of NATO and letter-name answers are recognized correctly: 41 characters × 2 ways of saying each, tested in a quiet room and with background noise.
- Latency from the end of the spoken word to the first matching partial result is usually under about 700 ms.
- The app's own tones and voice do not produce false matches.

**Outcomes:**
- Letter names fail but NATO passes: go ahead, and rely on "I was right" for misses.
- NATO fails too: switch to Expo for Android only, using `expo-speech-recognition` and `react-native-audio-api`. The core TypeScript logic carries over.

## Characters
A–Z, 0–9, `.` `,` `/` `?` (41 in total), in three groups that can be switched on and off: Letters, Numbers, Symbols.

## Drill loop
1. The scheduler picks a character, and it is played as a live sine tone using the Web Audio API (oscillator with a fade of about 5 ms at each end). There are no audio files.
2. The response timer starts when the character **finishes** playing.
3. Recognition runs continuously for the whole session. Anything heard while the app is making sound (tones or speech) is ignored. The first partial result that matches an accepted word counts as the answer.
4. **Correct:** a pleasant two-note chime, generated with Web Audio.
5. **Wrong or timeout:** a low buzz, generated with Web Audio. Then `speechSynthesis` says the answer, using NATO words for letters and numbers ("Bravo", "Niner", "Question mark"). The character is **not** replayed.
6. After a miss, an **"I was right"** button shows for about 1.5 s. Pressing it changes the result to correct and reverses the time-limit change. The correction is logged on the device without telling the user. What the recognizer heard is never shown.
7. Next character.

## Accepted answers
Only exact matches count. The word list is passed to Chrome as recognition hints (`phrases`) when that is supported.
- **Letters:** the letter name or the NATO word (Alfa/Alpha … Zulu).
- **Numbers:** the ordinary word or the NATO pronunciation: wun, too, tree, fower, fife, six, seven, ait, niner, zero.
- **Punctuation:** period / stop / full stop · comma · slash / stroke · question / question mark / query.
- The spoken correction uses NATO words for letters and numbers, and "period", "comma", "slash", "question mark" for punctuation.

## Adaptive time limit
- One limit shared by all characters, **shown on screen**, and saved between sessions.
- Starts at 3.0 s and stays between 0.5 s and 6.0 s.
- Each correct answer shortens it by about 3%, and each miss lengthens it by about 15%. This holds the success rate at about 85%.

## Scheduler
- All characters in the enabled groups are in play from the start (no Koch-style unlocking).
- Each character has a strength score based on recent accuracy and response time relative to the time limit. A correct answer that only just beat the limit counts for less than a quick one.
- The next character is picked at random, weighted toward weaker characters, and every character keeps some minimum chance.
- A missed character comes back within 3–5 characters. The same character never plays twice in a row.
- Strengths are saved between sessions. Turning a group off hides its characters but keeps their stats.

## Session controls
- **Play** starts or resumes a session, **Pause** pauses it, and **Stop** ends it early.
- Pausing drops the current character without scoring it, stops the session clock, and turns the microphone off.
- If the app goes to the background or the screen turns off, it **pauses automatically**.
- There is a "Ready…" pause of about 1 s before the first character, and again after resuming.
- When the time is up, the current character finishes and then the summary appears.
- The screen is kept on during a session (Wake Lock API).
- If the recognizer stops on its own (routine in Chrome), it restarts quietly. After about 3 failures in a row, the app pauses and shows a message such as "Speech recognition stopped – check connection, then press Play".

## Screens
- **Home:** Play, the current time limit, and links to Stats and Settings.
- **Session:** Play/Pause/Stop, a timer bar, the character shown large *after* the answer (never before), and "I was right".
- **Summary:** number correct out of total, the time limit at the start and end, and the 3 weakest characters.
- **Stats:** a grid of characters colored by strength, each showing accuracy and average response time. No charts or history in v1.
- **Settings** (saved between sessions):
  - Character speed: 5–40 WPM, default 20
  - Tone: 400–1000 Hz, default 600
  - Session length: 1–30 min, default 5
  - Letters / Numbers / Symbols switches: default Letters only, and at least one must stay on
  - Reset progress, with a confirmation step

## Morse timing
- Dit = 1200 / WPM ms. Dah = 3 dits. The gap between elements is 1 dit.
- No Farnsworth spacing, since there is only one character per trial.

## Out of scope (v1)
- iOS native and the app stores
- Background or screen-off listening
- Accounts, sync and profiles
- Words or groups mode and Farnsworth spacing
- History charts
- Volume and voice speed settings
- Languages other than English (en-US)
