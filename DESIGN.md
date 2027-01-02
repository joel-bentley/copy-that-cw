# Copy That — Morse ICR Trainer — Design

A personal app for learning **Instant Character Recognition (ICR)** of Morse code: knowing each character from its sound straight away, without counting dits and dahs. It plays one character, you say what it was, and it tells you whether you were right. Built for a small number of users (the author and a few friends). Keeping it simple is a requirement: few settings and no accounts.

**Morse is only ever heard.** The app never shows a character as dits and dahs (no traces, charts or dot-and-dash text). The only exceptions are the app icon and the "CQ" sound waveform on Home: both are decoration, never shown while learning a character. A visual pattern becomes a step the learner goes through before recognizing the character, and that slows ICR. Where a character needs a reference, the app plays it.

## Platform & stack
- **Installable web app (PWA)**, mainly for **iPhone Safari (iOS 26) with Bluetooth AirPods**. Chrome on an Android tablet is a secondary target.
- **Designed to be used with headphones**, and hands-free: every answer, and overturning a miss, can be done by voice. With speakers, each spoken answer reaches the mic and looks like the user starting to speak, so after every miss the app waits up to the grace period for "right" before the next character, and misses get slower. Speakers can't cause a false overturn, because no spoken answer sounds like "right". Revisit this if the app is shared with people who use speakers.
- React + Vite + TypeScript, hosted on **GitHub Pages** from a public repo (https://joel-bentley.github.io/copy-that-cw/) and deployed automatically on push by a GitHub Action. HTTPS is required for microphone access.
- A service worker caches the app's files, the spoken-answer clips included, so it loads instantly and works offline.
- **Speech recognition:** `webkitSpeechRecognition`, continuous, with interim results.
  - On iOS this uses Apple's dictation engine, so Dictation must be turned on in iOS settings. iOS has no word hints (`phrases`) and no `processLocally`.
  - On Android Chrome, use `processLocally` and `phrases` when available. The test tablet reported on-device recognition as unavailable.
- **iOS audio:** set `navigator.audioSession.type = 'play-and-record'`, so tones play with the silent switch on and share the audio route with the microphone.
- **All sound goes through Web Audio**, the spoken answers included. On iOS, Web Audio stays quieter for about 2.3 s after speech synthesis speaks, so the app doesn't use speech synthesis (see `docs/adr/0001-recorded-spoken-answers.md`).
- **iOS microphone prompt:** iOS asks for the microphone once per app launch, the first time Play is pressed, and doesn't ask again until the app is restarted. The app opens the mic first and starts the recognizer only once the mic is granted, so the recognizer reuses that permission and there is a single prompt. (Starting both at once, as v1 did, gave two prompts.) In the v1.1 test page on the iPhone (issue 01), "mic, then recognizer" gave one prompt. A separate count for the installed Home Screen app wasn't recorded; the once-per-launch prompt is expected there too. In a Safari tab, aA → Website Settings → Microphone → Allow should stop the prompt; this is untested. The app can't remove the prompt itself.
- No accounts and no backend. Everything is stored in `localStorage` with a version number: settings, each character's recent trials, session summaries, the "I was right" log and alias changes. The version that brought in Carousel lessons clears anything saved by an earlier version, rather than converting it. The version that took device delay out of TTR (version 3) keeps settings, alias changes and the "I was right" log from version 2, and clears character stats and session summaries.
- The core logic is plain TypeScript with Vitest unit tests, kept separate from React and browser APIs: Morse timing, the scheduler, strength and Time to recognize (TTR), and answer matching.

## Step 0 — speech test page (go/no-go): **PASSED on iPhone, 2026-12-16**
The page is at `spike/speech-test/` and live at `/speech-test/`. The results are on iPhone Safari with AirPods, in a quiet room, 81 trials:
- **Continuous recognition** stayed up for the whole run with 0 restarts. Late final results and rewritten results from the previous utterance have to be filtered out (see Drill loop).
- **Accuracy:** about 93% for NATO forms and about 85% for plain names, before applying the mishearing aliases. Remaining confusions include V → "Z" and L → "How".
- **Timing:** median voice onset (start of speech) about 0.9 s after the tone. Median time from tone end to the recognizer's first matching partial result about 1.7 s, so the recognizer itself adds **about 0.8 s**. That is why the answer is timed from voice onset (see Drill loop).
- **Microphone sharing:** the mic level meter (`getUserMedia` + AnalyserNode) runs alongside speech recognition on iOS without breaking it.

The original plan for this step:
Before building the app, a single-page test runs on the tablet. It plays a character, listens continuously, and logs what it hears. It also reports which features are available: `processLocally` and `phrases`.

**Pass criteria:**
- About 95% of NATO and letter-name answers are recognized correctly: 41 characters × 2 ways of saying each, tested in a quiet room and with background noise.
- Latency from the end of the spoken word to the first matching partial result is usually under about 700 ms.
- The app's own tones and voice do not produce false matches.

**Outcomes:**
- Letter names fail but NATO passes: go ahead, and rely on "I was right" for misses.
- NATO fails too: switch to Expo for Android only, using `expo-speech-recognition` and `react-native-audio-api`. The core TypeScript logic carries over.

## Step 0b — reaction-time test page: **run on iPhone, 2026-12-27**
The page is at `spike/reaction-test/` and live at `/reaction-test/`. It splits a measured time into the user's part and the device's part, on AirPods and on the iPhone speaker with its built-in mic. It uses the app's onset rule (`src/browser/mic.ts`) and times its beep the way the app times a tone:
- **A, visual naming** (44 trials): a character is shown, and the user says its word. This is the human baseline.
- **B, audio reaction** (30 trials): a beep plays, and the user says "go".
- **C, audio loopback** (20 trials): the phone plays a click and hears it with its own mic, with mic processing off and no echo guard.

It also logs `outputLatency`, `baseLatency`, the mic settings applied and the device labels, and exports every trial as CSV. The rules for using the results were fixed before the run, in `.scratch/ttr-device-delay/spec.md`:
- **Instant mark** = median A on AirPods, rounded up to the nearest 50 ms. It replaces 600 ms.
- **Device delay** is corrected by the first method that holds up: the reported delay plus a fixed input allowance (if the reported delay is within about 30 ms of the loopback), then a fixed offset for each route (if the device labels tell the routes apart), then a one-time "say go" calibration in Settings.
- The 2 s answer limit is judged on the corrected time.

Results on iPhone Safari 26.6, 2026-12-27 (no trials discarded):

| | AirPods | iPhone speaker + built-in mic |
|---|---|---|
| A, visual naming (median) | 883 ms (44 of 44 timed) | 703 ms (44 of 44 timed) |
| B, audio reaction (median) | 583 ms (30 of 30 timed) | 361 ms (30 of 30 timed) |
| C, audio loopback (median) | failed: 1 of 20 detected (409 ms) | 69 ms (17 of 20 detected, 64–78 ms) |
| Reported `outputLatency` / `baseLatency` | 10 ms / 2.7 ms | 1.8 ms / 2.7 ms |
| Mic track label | AirPods | iPhone Microphone |

An earlier speaker run of A is left out: the mic delivered silence (noise floor 0) and none of its 7 trials was timed. The speaker's A includes one likely false start (Zero, 136 ms), which doesn't change the median.

**Chosen correction: a fixed offset for each route, picked from the mic track's label** (the spec's rule 2). The app uses the AirPods offsets for every Bluetooth headset, and the speaker's for everything else.

| Route | Total delay | Output share | Input share |
|---|---|---|---|
| iPhone speaker + built-in mic | 70 ms | 0 ms | 70 ms |
| AirPods | 290 ms | 40 ms | 250 ms |

- **Totals.** The speaker's is median C (69 ms). C on AirPods gave no usable result, because the click played in the AirPods while the page listened through the AirPods mic. So the AirPods total uses the spec's fallback: 69 ms + (median B on AirPods − median B on the speaker) = 69 + 222 = 291 ms. The 222 ms has a 95% interval of about 190–280 ms.
- **Shares.** A plays no sound, so the difference in A (180 ms) estimates the extra input delay on AirPods. The other 40 ms is extra output delay. This split is rough: the interval on the 180 ms is about 125–230 ms, and practice may have helped the speaker run, which came second. The speaker's own 70 ms couldn't be split and is all counted as input. TTR depends only on the total.
- **Why not the reported delay.** It differs by only 8 ms between the routes, while the measured total differs by 222 ms. With one fixed input allowance, at least one route would be wrong by 100 ms or more.
- **Instant mark: 900 ms** (median A on AirPods, 882.5 ms, rounded up), as the rule says. See `docs/adr/0004-time-to-recognize-without-device-delay.md`. **The mark and the corrected TTR don't match:** median A still contains the AirPods input delay, and corrected TTRs don't. The speaker run puts sight naming at about 633 ms with input delay taken off (703 − 70), or up to 703 ms if some of that 70 ms is really output delay. On corrected time the like-for-like mark would be about 650 ms (750 at most). We chose to keep 900 ms for now and may revisit it.
- **Mic settings:** for C, iOS reported echo cancellation off on both routes. It didn't report noise suppression or automatic gain.
- **Soft-start words:** no clear sign of late detection. On AirPods, Foxtrot, Sierra, Hotel and Whiskey were all slower than the median (894–1316 ms). On the speaker, three of the four were faster than it (583–701 ms) and Whiskey was close (726 ms). There is one trial per word on each route.

## Characters
A–Z, 0–9, `.` `,` `/` `?` and the prosigns ‹AR› ‹SK› ‹BT› ‹BK› (44 in total): every character of the Long Island CW Club (LICW) Beginners' Carousel.

They are chosen by **Carousel lesson**. Each lesson can be turned on or off on its own, and at least one must stay on. A new install starts with only BC1.1 on.

| Lesson | Characters | Lesson | Characters |
|---|---|---|---|
| BC1.1 | R E A | BC2.1 | K M Y |
| BC1.2 | T I N | BC2.2 | 5 9 , |
| BC1.3 | P S G | BC2.3 | Q X V |
| BC1.4 | L C D | BC2.4 | 7 3 ? |
| BC1.5 | H O F | BC2.5 | ‹AR› ‹SK› ‹BT› |
| BC1.6 | U W B | BC2.6 | 1 6 . |
| | | BC2.7 | Z J / |
| | | BC2.8 | 2 8 ‹BK› |
| | | BC2.9 | 4 0 |

The choice is by lesson, not "everything up to lesson X", because the Carousel can be joined at any lesson. Lessons are on/off switches, so the app is not tied to taking them in order. LICW is the only course offered for now. Everything else (characters, stats, saved data) is organised by character, so another course could be added beside it later.

A prosign is shown as its letters with a bar over them (A̅R̅).

## Drill loop
1. The scheduler picks a character, and it is played as a live sine tone using the Web Audio API (oscillator with a fade of about 5 ms at each end). The only audio files are the spoken answers (step 6).
2. The answer timer starts when the user **hears** the character finish: the app waits out the audio route's output delay (see Step 0b).
3. **Time to recognize (TTR) = voice onset.** A mic level meter marks when the user starts speaking:
   - The threshold is about 4× the calibrated noise floor, with an absolute minimum.
   - The route's input delay is taken off each onset, so it marks when the user spoke, not when the app heard it.
   - The first ~120 ms after the tone are ignored, because of echo from the tone.
   - The onset must fall within the time limit (a fixed 2 s).
   - The recognizer then has a grace period of about 2.5 s to report *what* was said. The onset only counts if a matching word follows, so a cough doesn't count as an answer.
4. Recognition runs continuously for the whole session. Anything heard while the app is making sound (tones, the chime or the spoken answer) is ignored, with one exception: "right" during a miss's overturn window, the spoken answer included (step 7). Only words that are **new since the tone ended** count:
   - If a result grows (e.g. "Kilo" → "Kilo Delta"), only the added words count.
   - If a result is rewritten (e.g. "How" → "N"), it counts as new speech.
   - A final result for an earlier result, with no interim results in this trial, is a late leftover and is ignored.
   - The first new partial result that names a character ends the trial: correct if it is the played character, wrong if it is any other character.
5. **Correct:** a short chime generated with Web Audio: a quick rising triad (C6, E6, G6) of struck triangle-wave notes that ring out, about 0.4 s. It is meant to sound nothing like a Morse element, which is a flat sine tone.
6. **Wrong or timeout:** the spoken answer plays straight away: a recording of the character's name ("B", or "Bravo" with NATO word chosen in Settings; "Nine"; "Question mark"), played through Web Audio. The character is **not** replayed. The next trial waits until the spoken answer has finished.
   - One clip per character, and two for a letter (letter name and NATO word), made with Piper TTS and its `en_US-amy-medium` voice (see ADR 0002) by `scripts/spoken-answers.ts` (`npm run spoken-answers`). The clips are committed in `src/browser/spoken-answers/`, so the build doesn't need Piper.
   - Each clip is trimmed of silence and evened out to about -15.5 LUFS, about as loud as the tone. Mono, 22.05 kHz, 48 kbps MP3.
   - Where Piper says a word wrong, the script gives Piper a different spelling, or the phonemes to say. The spoken answer itself doesn't change.
7. After a miss comes its **overturn window**, from the miss until the next character starts. During it, an **"I was right"** button shows, and **saying "right"** does the same (anywhere in what is said: "right", "I was right", "that's right"). Repeating the character, or any other word, doesn't. Either way, the result changes to correct. The correction is logged on the device without telling the user. What the recognizer heard is never shown during a drill.
   - "Right" counts from the miss onward, including while the spoken answer plays. It is also passed to the recognizer as a hint, where `phrases` is supported.
   - If the mic hears the user start speaking during the window, the next character waits for the recognizer, up to the grace period (about 2.5 s) from that onset. Otherwise the pace is unchanged. Without a mic level meter, "right" counts only if it is recognized before the next character.
   - A spoken "right" plays the correct chime (after the spoken answer, if that is still playing), then the usual pause before the next character.
   - On the last trial of a session, the window, including the wait, comes before the summary. If the session ends during the window (time up, or Stop), the button stays on the summary for about 1.5 s.
8. Next character.

## Accepted answers
- Matching is **against the played character**. The answer is accepted if the last 1–2 new words, or the whole new text, is one of that character's forms. Ambiguous words count for every character they name, so "oh" counts for both O and 0.
- Where `phrases` is supported, the word list is passed to the recognizer as hints.
- **Letters:** the letter name or the NATO word (Alfa/Alpha … Zulu).
- **Numbers:** the ordinary word or the NATO pronunciation: wun, too, tree, fower, fife, six, seven, ait, niner, zero.
- **Punctuation:** period / stop / full stop · comma · slash / stroke · question / question mark / query.
- **Prosigns, by name only:** ‹AR› end of message / end of text · ‹SK› end of contact / end of call · ‹BT› new paragraph / equals / equals sign · ‹BK› break.
  - The letter pairs ("A R", "Alfa Romeo") are not accepted. The first letter would end the trial as a miss before the second was heard.
  - "End of transmission" is not accepted, because people use it for both ‹AR› and ‹SK›.
- The spoken answer uses the letter name for letters ("K", "Zee"), or the NATO word if that is chosen in Settings, plain names for numbers ("Nine", not "Niner"), "period", "comma", "slash", "question mark" for punctuation, and "End of message", "End of contact", "New paragraph", "Break" for the prosigns. The NATO number words are still accepted as answers. The setting only changes what the app says: letter names and NATO words are both accepted either way.
- The recognizer also returns symbols and digits directly ("?", "/", "9"). Those are accepted.
- **Mishearing aliases:** common misrecognitions are accepted for a character, but only if they are not another character's answer.
  - The built-in list, from the Step 0 tests: sticks → 6 · fist / feist / ice → 5 · flash / lash → / · stephen / steuben → 7 · tengo → T · diner → 9 · deal → D · or → 4.
  - The alias list is **visible on the Settings screen**, grouped by character. Any alias, built-in or added, can be removed.
  - It grows from the "I was right" log. A heard word that has been corrected to the same character **at least twice** shows up as a suggestion, for example *"deal" → D, corrected 3 times [Add]*. Nothing is added automatically. A word that is already another character's answer is never suggested.
  - Heard words appear only in Settings, never on the drill screen.
  - Confusions between two characters, such as V heard as "Z", stay misses.

## Time limit
- A fixed **2 s** from the user hearing the tone end to **voice onset**, the same for every character. It has no setting and is not shown as a number. The sweep round the CRT shows it.
- Silence past it, or an onset after it, is a miss. Silence is called a miss 0.3 s after the limit, because an onset just inside it can take that long to reach the app. 2 s is also where TTR stops earning speed credit, so a miss means "didn't know it, or too slow to count". See `docs/adr/0003-fixed-answer-limit.md`. This replaced v1's adaptive limit, which counted slowness twice.

## Time to recognize and strength
- **TTR** is recorded for every correct answer that was timed by voice onset. Answers timed by recognition, when the mic level meter is unavailable, count for accuracy but have no TTR. The recognizer adds about 0.8 s, so counting them would make the user look slower than they are.
- **Speed score** from a median TTR: 1 at 900 ms or less (instant), 0 at 2 s or more, and on a log scale in between: `ln(2000 / ttr) / ln(2000 / 900)`. Why 900 ms: `docs/adr/0004-time-to-recognize-without-device-delay.md`.
- **Strength** of a character, 0 … 1, from its **last 10 trials**:
  - accuracy over those trials × the speed score of the median TTR of the correct ones among them. If none of them has a TTR, accuracy alone.
  - × (trials ÷ 5) while it has fewer than 5 trials, so new characters are drilled heavily first. An untried character's strength is 0.
  - halved for every 7 days since the character was last heard, so characters left aside come back.
- One strength is used everywhere: the scheduler, Stats, and the summary's weakest characters.

## Scheduler
- All characters in the lessons that are on are in play from the start. The app never adds characters by itself (no Koch-style unlocking).
- Picks are weighted by each character's strength (see above).
- The next character is picked at random, weighted toward weaker characters, and every character keeps some minimum chance.
- A missed character comes back within 3–5 characters. The same character never plays twice in a row.
- Trials are saved between sessions. Turning a lesson off takes its characters out of play but keeps their stats.

## Session controls
- **Play** starts or resumes a session, **Pause** pauses it, and **Stop** ends it early.
- Pausing drops the current character without scoring it, stops the session clock, and turns the microphone off.
- If the app goes to the background or the screen turns off, it **pauses automatically**.
- **Starting…:** on every Play and every resume, the app first opens the microphone (this is when iOS may ask for permission). Once it's granted, it starts the recognizer. The screen shows "Starting…" until the recognizer reports that it has started and the mic has calibrated its noise floor (about 0.6 s), and the spoken answers have loaded. If the mic is unavailable for some other reason than a refusal, the session goes ahead with answers timed by recognition (no TTR, see above), and "Starting…" waits only for the recognizer. A refused mic stops with a message: back to Home if nothing has been scored yet, otherwise paused, keeping the score.
- The **spoken answers** are fetched and decoded on the first Play, during "Starting…". Once decoded they stay decoded until the app is closed, so a resume doesn't wait for them again. If they can't be loaded, the session doesn't start: back to Home with a message such as "Couldn't load the spoken answers – check your connection, then press Play". A session never runs without them. The service worker caches them, so this should only happen on a first visit with no connection.
- Then comes the **Ready pause**: "Ready…" for about 1 s, before the first character and again after resuming. The session clock starts with the Ready pause, not during "Starting…". So no character plays before the app can hear the answer.
- Pause, and going to the background, work during "Starting…" just as during "Ready…": the session pauses with nothing scored and the devices are shut down.
- **Stop** goes back to Home if no trial has been scored in this session, whether pressed during "Starting…", "Ready…", while paused or mid-trial. Otherwise it shows the summary. A 0-of-0 summary never appears.
- When the time is up, the current character finishes and then the summary appears.
- The screen is kept on during a session (Wake Lock API).
- If the recognizer stops on its own (routine in Chrome; it didn't happen on iOS in testing), it restarts quietly. After about 3 failures in a row, the app pauses and shows a message such as "Speech recognition stopped – check connection, then press Play".

## Screens
The look is a "phosphor scope": green phosphor on a dark instrument panel (amber for a miss or a warning), monospace text, and a round CRT screen as the centrepiece. The app icon and status-bar colour match: C in green dots and dashes on black (one of the two places Morse is drawn, see above).
- **Home:** readouts for median TTR (over the recent trials of the characters in the lessons that are on), WPM and tone; the CRT with the title, above a line carrying a faint, still "CQ" waveform; Play; links to Stats and Settings. The gaps above and below the CRT are equal and grow with the screen height, from 8 px to 32 px as seen; beyond that, the whole group is centred vertically. The CRT never shrinks to make room, so a very short screen scrolls.
- **Session:** TX and RX lamps (lit while the tone plays and while listening for the answer), and a sweep round the CRT's edge as the timer. *After* the answer (never before), the character is shown large and the screen turns green or amber. Then "I was right" and Play/Pause/Stop.
- **Summary:** a terminal-style printout: number correct out of total, the session's median TTR and % instant (correct answers with TTR ≤ 900 ms), and the 3 weakest characters. A summary of each session (date, trials, accuracy, median TTR, the lessons that were on, WPM) is saved, keeping the latest 200.
- **Top bar** (Stats and Settings): fixed at the top while the page scrolls, with a `‹` back button on the left and a small centred title. The layout is iOS's; the look is the app's own. Each of these screens is a browser history entry, so the iOS edge swipe, Android's back and a browser's back button also return to Home. The address doesn't change, and a reload stays on the same screen.
- **Stats:**
  - A matrix of characters lit by strength (brighter = stronger), in the order letters, numbers, symbols, prosigns. Characters in lessons that are off are dimmed. Tapping one shows its accuracy, median TTR and strength in a panel above, with a Play button that sounds it once at the saved speed and tone (tapping again starts it over).
  - Median TTR per character, against lines at 900 ms (instant) and 2 s.
  - **Confusions:** which characters were said for which, from wrong answers. Each miss saves the character that was said, if any.
  - **Session trend:** accuracy and median TTR, one point per saved session summary.
- **Settings** (saved between sessions):
  - Character speed: 20–40 WPM, default 30
  - Tone: 400–1000 Hz, default 700
  - Spoken answer, under the heading "Missed letters are spoken as": one control split into two halves, exactly one lit: letter name ("K", the default) or NATO word ("Kilo").
  - Session length: 1–30 min, default 5
  - Carousel lessons, under the heading "Characters to practice", with a line below it saying they come from the LICW Beginners' Carousel: 15 toggles, a BC1 block and a BC2 block, each labelled with its characters ("BC2.5 · A̅R̅ S̅K̅ B̅T̅"). Default BC1.1 only, and at least one must stay on.
  - Accepted mishearings (aliases), listed by character, each removable, plus suggestions from "I was right" to add
  - Reset progress, with a confirmation step

## Morse timing
- Dit = 1200 / WPM ms. Dah = 3 dits. The gap between elements is 1 dit.
- A prosign is sent as one character, its letters run together with no gap between them: ‹AR› `.-.-.`, ‹SK› `...-.-`, ‹BT› `-...-`, ‹BK› `-...-.-`.
- No Farnsworth spacing, since there is only one character per trial.

## Out of scope (v1)
- iOS native and the app stores
- Background or screen-off listening
- Accounts, sync and profiles
- Words or groups mode and Farnsworth spacing
- History charts beyond the session trend
- Volume and voice speed settings
- Languages other than English (en-US)
