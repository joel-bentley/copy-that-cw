# Copy That

A Morse code head-copy trainer: it plays one character at a time and the user says what it was.

## Language

**Session**:
One run of drilling, from Play until the session length is used up or the user presses Stop. Pauses don't end it.
_Avoid_: Run, round

**Trial**:
One character played, followed by the user's answer (or the lack of one) and its scoring.
_Avoid_: Item, question, round

**Miss**:
A trial scored as not correct: either a wrong answer or a timeout.
_Avoid_: Error, failure

**Spoken answer**:
The played character said aloud after a miss: the NATO word for a letter, the plain name for a number ("Nine", not "Niner"), the name for a symbol.
_Avoid_: Correction, spoken correction

**Correction**:
A miss the user overturned with "I was right", logged together with what the recognizer heard.
_Avoid_: Override, fix

**Ready pause**:
The short pause shown as "Ready…" before the first trial and after each resume. It starts only once the microphone and the recognizer are listening, so no trial plays before the user can answer.
_Avoid_: Countdown, warm-up
