# Copy That

A Morse code trainer for Instant Character Recognition (ICR): it plays one character at a time and the user says what it was.

## Language

**Instant Character Recognition (ICR)**:
Knowing a Morse character from its sound as a whole, straight away, without counting its dits and dahs. It is the skill the app trains. Write it out in full on first use; "ICR" after that.
_Avoid_: Head copy, copying in your head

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
The played character said aloud after a miss: for a letter, its letter name or its NATO word, whichever the user has chosen (the letter name by default); the plain name for a number ("Nine", not "Niner"); the name for a symbol or prosign. The choice doesn't affect what the user may say: both are always accepted.
_Avoid_: Correction, spoken correction

**Letter name**:
What a letter is ordinarily called: "K", "Zee".
_Avoid_: Plain name (that is for numbers)

**NATO word**:
The word that stands for a letter in the NATO spelling alphabet: "Kilo", "Zulu".
_Avoid_: Phonetic, phonetic spelling

**Correction**:
A miss the user overturned during its overturn window, either by pressing "I was right" or by saying "right", logged together with what the recognizer heard. Both ways make the same correction.
_Avoid_: Override, fix

**Overturn window**:
The time after a miss during which it can be overturned: from the miss until the next trial starts. It stays open longer while the user is speaking. If the session ends during it, it stays open briefly on the summary. Saying the character again doesn't overturn the miss; only "right" does.
_Avoid_: I-was-right window, grace period (that is the recognizer's time to report an answer)

**Ready pause**:
The short pause shown as "Ready…" before the first trial and after each resume. It starts only once the microphone and the recognizer are listening, so no trial plays before the user can answer.
_Avoid_: Countdown, warm-up

**Time to recognize (TTR)**:
How long a correct answer took: from the moment the user hears the character's tone end to the moment the user starts speaking (voice onset). Delay added by the device (sound still on its way to the ear, or speech not yet reaching the app) is not the user's, and doesn't count. Judged against fixed marks: 900 ms or less is instant, 2 s or more gets no credit.
_Avoid_: Response time, reaction time, delay

**Strength**:
How well a character is known: its recent accuracy multiplied by how close its median TTR is to instant.
_Avoid_: Score, mastery

**Carousel lesson**:
One of the 15 character sets of the Long Island CW Club (LICW) Beginners' Carousel, labelled BC1.1 to BC2.9 (for example BC1.4 is L, C, D). The user chooses which lessons are drilled; each can be on or off independently.
_Avoid_: Session (that is a run of drilling), group, level
