# Copy That

A Morse code trainer for **Instant Character Recognition (ICR)**. I created this app to make it easier for me to practice Morse code and give me an opportunity to experiment with Claude Code.

**Try it:** https://joel-bentley.github.io/copy-that-cw/

It's an installable web app (PWA) and works offline once loaded. It has been tested on iPhone Safari both with and without headphones. It might also run in Chrome on Android but I have not yet tested this.

## How it works

- Press **Play**. The app plays a character as a tone and listens for your answer.
- Say the character: the letter name ("K") or the NATO word ("Kilo"), the number ("Nine" or "Niner"), the symbol name ("slash", "question mark"), or the prosign name ("end of message", "break").
- **Right:** a short chime. **Wrong or too slow:** the app says the answer. Letters are said by name ("K"), or by NATO word ("Kilo") if you turn on **NATO words** in Settings. You can answer with either, whichever you choose.
- If the app heard you wrong, press the **I was right** button or just say **"right"** ("I was right", "that's right") before the next character.
- You have 2 seconds to start answering. Characters you miss or are slow to recognize come up more often.

It covers A–Z, 0–9, `. , / ?` and the prosigns AR, SK, BT and BK. They are grouped into the lessons of the Long Island CW Club (LICW) Beginners' Carousel. The app starts with just the first lesson (R, E, A), and you can turn on any others in Settings. You can also set the speed (20–40 WPM), the tone pitch and the session length. Progress is stored on your device only. There are no accounts.

### Before you start

- **Headphones Recommended.** Everything, overturning a miss included, works by voice. Through speakers, the spoken answers could reach the mic and make each miss slower, but this hasn't been confirmed.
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
| [src/core/](src/core/) | Logic in plain TypeScript, with no browser APIs: Morse timing, the lessons, the scheduler, stats, answer matching |
| [src/browser/](src/browser/) | Web Audio, the microphone, speech recognition, wake lock, and the spoken-answer clips |
| [src/ui/](src/ui/) | The React screens |
| [pwa/](pwa/) | The Vite plugin that makes the service worker and the app icon |
| [scripts/spoken-answers.ts](scripts/spoken-answers.ts) | Makes the spoken-answer clips |
| [spike/](spike/) | Test pages and scripts for trying out speech, audio and reaction time |

### Spoken answers

The clips in [src/browser/spoken-answers/](src/browser/spoken-answers/) are committed, so a normal build doesn't need to make them. To make them again, run `npm run spoken-answers`. Add `-- --missing` to make only the clips that aren't there. It needs `python3` (with `venv`) and `ffmpeg`, and downloads Piper TTS and its voice on the first run.

### Docs

- [DESIGN.md](DESIGN.md): the full design and the reasons for it
- [GLOSSARY.md](GLOSSARY.md): the terms used in the code and the docs
- [docs/adr/](docs/adr/): architecture decision records

## License

MIT. See [LICENSE](LICENSE). The audio clips in `src/browser/spoken-answers/` are not covered: they were made with Piper TTS's `en_US-amy-medium` voice, and that voice's license is unclear (see [ADR 0002](docs/adr/0002-amy-voice-for-spoken-answers.md)).
