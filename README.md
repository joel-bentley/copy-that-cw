# Copy That

A Morse code trainer for **Instant Character Recognition (ICR)**: knowing each character from its sound straight away, without counting dits and dahs. The app plays one character, you say what it was out loud, and it tells you if you were right.

**Try it:** https://joel-bentley.github.io/copy-that-cw/

It's an installable web app (PWA) and works offline once loaded. It's built mainly for iPhone Safari with AirPods, and also runs in Chrome on Android.

## How it works

- Press **Play**. The app plays a character as a tone and listens for your answer.
- Say the character: the NATO word ("Kilo"), the letter name ("K"), the number ("Nine" or "Niner"), or the symbol name ("slash", "question mark").
- **Right:** a short chime. **Wrong or too slow:** the app says the answer.
- If the app heard you wrong, say **"right"** ("I was right", "that's right") or press **I was right** before the next character. Saying the character again doesn't count.
- The time limit adapts to keep you at about 85% correct. Characters you find harder come up more often.

It covers A–Z, 0–9 and `. , / ?`. You can set the speed (20–40 WPM), the tone pitch, the session length and which character groups are on. Progress is stored on your device only. There are no accounts.

### Before you start

- **Use headphones.** Everything, overturning a miss included, works by voice. Through speakers, the spoken answers reach the mic and make each miss slower.
- **Microphone:** allow it when asked. iOS asks once each time the app is opened.
- **iPhone:** speech recognition uses Apple's dictation, so turn on Dictation in **Settings → General → Keyboard**.
- To install it, use **Share → Add to Home Screen** in Safari, or **Install app** in Chrome.

## Development

Needs Node.js 24.

```sh
npm install
npm run dev        # dev server
npm test           # unit tests (Vitest)
npm run typecheck  # TypeScript check
npm run build      # production build in dist/
npm run preview    # serve the production build
```

Speech recognition and the microphone need HTTPS or `localhost`. To test on a phone, serve the app over HTTPS.

Pushing to `main` runs the tests, builds the app and deploys it to GitHub Pages (see [.github/workflows/pages.yml](.github/workflows/pages.yml)).

### Layout

| Path | What's there |
| --- | --- |
| [src/core/](src/core/) | Logic in plain TypeScript, with no browser APIs: Morse timing, the scheduler, the adaptive time limit, answer matching |
| [src/browser/](src/browser/) | Web Audio, the microphone, speech recognition, wake lock, and the spoken-answer clips |
| [src/ui/](src/ui/) | The React screens |
| [pwa/](pwa/) | The Vite plugin that makes the service worker and the app icon |
| [scripts/spoken-answers.ts](scripts/spoken-answers.ts) | Makes the spoken-answer clips |
| [spike/](spike/) | Test pages for the speech and audio tests on the phone |

### Spoken answers

The clips in [src/browser/spoken-answers/](src/browser/spoken-answers/) are committed, so a normal build doesn't need to make them. To make them again, run `npm run spoken-answers`. It needs `python3` (with `venv`) and `ffmpeg`, and downloads Piper TTS and its voice on the first run.

### Docs

- [DESIGN.md](DESIGN.md): the full design and the reasons for it
- [GLOSSARY.md](GLOSSARY.md): the terms used in the code and the docs
- [docs/adr/](docs/adr/): architecture decision records

## License

MIT. See [LICENSE](LICENSE). The audio clips in `src/browser/spoken-answers/` are not covered: they were made with Piper TTS's `en_US-amy-medium` voice, and that voice's license is unclear (see [ADR 0002](docs/adr/0002-amy-voice-for-spoken-answers.md)).
