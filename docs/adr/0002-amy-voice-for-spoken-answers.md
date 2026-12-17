# The Amy voice for spoken answers

The spoken-answer clips (ADR 0001) were first made with Piper's `en_US-ljspeech-high` voice. Listening to them, many words that end in an "uh" sound ended in an "r": "Delter", "Sierr", "Alfer". "Lima" sounded like "Lina".

The cause is in how that voice was trained. LJ Speech is one American speaker, but the voice was trained on phonemes from espeak's British English. British espeak writes the ending of "doctor" and "Victor" as `ə`, and she says it "er", so the voice learned that a word ending in `ə` ends in "er". "Delta" is `dˈɛltə`, and gets the same "er". Switching espeak to American English didn't help: the voice doesn't know American phonemes well ("Victor" became "Vic"). Giving Piper other phonemes fixed some words (`ɐ` for the last vowel of "Delta", "India" and "Comma") but not "Alfa", "Papa" or "Sierra".

So the clips are now made with Piper's `en_US-amy-medium` voice, which is trained on American espeak phonemes. Of the 40 spoken answers, only "Romeo" came out wrong ("Romeho"). The script gives Piper the phonemes `ɹˈoʊmiːoʊ` for it.

## Considered options

- **Keep LJ Speech and fix each word with phonemes.** Rejected: each fix is a guess at which British phonemes the voice learned to say the American way. After two rounds three words were still wrong, and every new spoken answer would need the same guessing.
- **The Lessac and Ryan voices.** Lessac said "Oster" for "Oscar", and sounded less good. Ryan's licence is CC BY-NC-SA 4.0.
- **Record the words ourselves.** Possible later, if no voice is good enough.

## Consequences

- **The voice's licence is unclear.** LJ Speech is public domain. Amy is not clearly licensed. Its model card (Piper voices v1.0.0) gives the dataset licence as "See URL" and points to MycroftAI's mimic3-voices, which is CC BY-SA 4.0 but has no voice called Amy. That model card says Amy was fine-tuned from the Lessac voice, whose dataset has its own licence (the Blizzard Challenge 2013 Lessac licence). The current model card on Hugging Face says it was fine-tuned from a Hi-Fi TTS voice instead. This is accepted for a personal app shared with a few friends. Check the licence before the app is used more widely or for anything commercial.
