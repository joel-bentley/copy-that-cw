// The device port: the only seam between the core and the outside world.
// The core receives one of these; the browser adapter (src/browser/) implements it,
// and tests use a fake. Types and one constant — no browser or React imports.

/** Unsubscribe function returned by every `on*` subscription. */
export type Unsubscribe = () => void;

export interface Audio {
  /**
   * Unlock audio output (create/resume the audio context).
   * Must be called synchronously from a user gesture, e.g. the Play button: iOS only
   * allows sound that was first started from one.
   */
  prepare(): void;
  /**
   * Play a character's Morse tone. Resolves when the tone has finished sounding at the user's ear:
   * the adapter waits out any delay on the way there (e.g. Bluetooth).
   */
  playCharacter(ch: string, wpm: number, hz: number): Promise<void>;
  /** The "correct" chime. Resolves when finished. */
  playChime(): Promise<void>;
  /**
   * Fetch and decode the spoken answers (recorded clips: both the letter names and the NATO words).
   * Resolves once they are ready; rejects if they couldn't be loaded. Once loaded they stay loaded, and a later call
   * resolves at once. Call after `prepare()`.
   */
  loadSpokenAnswers(): Promise<void>;
  /**
   * Play a character's spoken answer (its recorded clip): for a letter, its NATO word or its
   * letter name, by `natoWords`. Resolves when it has finished.
   */
  playSpokenAnswer(ch: string, natoWords: boolean): Promise<void>;
  /** Silence everything now (tones, chime and spoken answers). Pending play promises resolve. */
  stop(): void;
}

export interface RecognitionResult {
  /** Index of the result within the recognizer's session (results grow/rewrite in place). */
  index: number;
  isFinal: boolean;
  /** Transcript alternatives, best first. */
  alternatives: string[];
}

export type RecognizerError =
  | { kind: 'unavailable' } // no speech recognition (e.g. Dictation off)
  | { kind: 'not-allowed' } // mic / speech permission refused
  | { kind: 'no-speech' } // heard nothing for a while: routine, not a failure
  | { kind: 'other'; message: string };

export interface Recognizer {
  /** Start listening. Reports "started" once it is actually listening (or an error). */
  start(): void;
  stop(): void;
  /** Fired each time the recognizer has actually started listening after `start()`. */
  onStarted(listener: () => void): Unsubscribe;
  /** Results for one recognition event, in index order. */
  onResult(listener: (results: RecognitionResult[]) => void): Unsubscribe;
  onEnded(listener: () => void): Unsubscribe;
  onError(listener: (error: RecognizerError) => void): Unsubscribe;
}

export type MicError = { kind: 'not-allowed' };

/**
 * The longest after the user starts speaking that `MicLevel` may report it: the slowest route's input
 * delay (250 ms on AirPods, see docs/adr/0004) and the time to detect it.
 */
export const MAX_ONSET_REPORT_MS = 300;

export interface MicLevel {
  /**
   * Open the mic (it may ask for permission). Resolves once it is open, then calibrates the
   * noise floor and fires `onCalibrated`. Rejects if the mic is unavailable or refused: with a
   * `MicError` of kind 'not-allowed' when permission was refused; anything else means the mic
   * is unavailable.
   */
  start(): Promise<void>;
  /** Fired when the noise floor has been calibrated after `start()`: voice onsets can be detected. */
  onCalibrated(listener: () => void): Unsubscribe;
  /** Close the mic. */
  stop(): void;
  /**
   * Watch for voice onsets, starting at `fromMs` (the moment the user heard a tone end, on the `Clock.now()`
   * timeline). The adapter applies its echo guard after `fromMs`, then emits an onset each time
   * the voice starts again after a short silence (a cough, then the answer), until `stop()` or
   * the next call, which replaces this one.
   */
  watchFrom(fromMs: number): void;
  /**
   * Fired when voice onset is detected. `atMs` is when the user started speaking, on the same
   * timeline as `Clock.now()`: the adapter has taken off the input delay, so it is already in the
   * past, by up to MAX_ONSET_REPORT_MS.
   */
  onVoiceOnset(listener: (atMs: number) => void): Unsubscribe;
}

export type TimerId = number;

export interface Clock {
  /** Milliseconds on a monotonic timeline. */
  now(): number;
  /** Wall-clock time (ms since the Unix epoch), for timestamps that are saved. */
  wallMs(): number;
  setTimeout(callback: () => void, ms: number): TimerId;
  clearTimeout(id: TimerId): void;
}

export interface RandomSource {
  /** Uniform in [0, 1). */
  next(): number;
}

export interface Storage {
  /** Load the single versioned state document, or null if none saved. */
  load(): unknown | null;
  save(doc: unknown): void;
}

export interface WakeLock {
  acquire(): Promise<void>;
  release(): Promise<void>;
}

export interface Device {
  audio: Audio;
  recognizer: Recognizer;
  mic: MicLevel;
  clock: Clock;
  random: RandomSource;
  storage: Storage;
  wakeLock: WakeLock;
}
