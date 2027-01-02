// A fake Device for engine tests. Records the sounds played, resolves sounds on demand,
// emits recognizer and mic events on demand, and has a manual clock, a seeded random
// source and in-memory storage. Pure TypeScript: no browser APIs.
import type {
  Device,
  MicError,
  RecognitionResult,
  RecognizerError,
  TimerId,
  Unsubscribe,
} from '../device';

export type SoundCall =
  | { kind: 'character'; ch: string; wpm: number; hz: number }
  | { kind: 'chime' }
  | { kind: 'spoken-answer'; ch: string; natoWords: boolean };

/** Let pending promise callbacks run (the engine awaits sounds and timers). */
export function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function listeners<T extends unknown[]>() {
  const set = new Set<(...args: T) => void>();
  return {
    add(l: (...args: T) => void): Unsubscribe {
      set.add(l);
      return () => set.delete(l);
    },
    emit(...args: T) {
      for (const l of [...set]) l(...args);
    },
  };
}

/** Mulberry32: small, fast, deterministic. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface FakeDeviceOptions {
  seed?: number;
  /** Initial stored state (what storage.load() returns). */
  saved?: unknown;
  /** What clock.wallMs() returns at fake time 0 (it then moves with clock.now()). */
  wallClockStartMs?: number;
  /** mic.start() rejects: `true` as if the mic were missing or broken, 'not-allowed' as if refused. */
  micFails?: boolean | 'not-allowed';
  /** recognizer.start() emits this error at once instead of starting (e.g. no speech recognition). */
  recognizerFails?: RecognizerError;
  /**
   * The test drives startup: mic.start() stays pending (a permission prompt) until `mic.grant()`,
   * `mic.refuse()` or `mic.fail()`; calibration finishes on `mic.emitCalibrated()`; the recognizer
   * reports started on `recognizer.emitStarted()`. Without it, the mic opens and calibrates and the
   * recognizer reports started straight away.
   */
  manualStartup?: boolean;
  /**
   * The test drives loading the spoken answers: audio.loadSpokenAnswers() stays pending until
   * `audio.finishLoading()` or `audio.failLoading()`. Without it, loading finishes straight away.
   */
  manualSpokenAnswers?: boolean;
}

export function createFakeDevice(options: FakeDeviceOptions = {}) {
  // --- audio ---
  const sounds: SoundCall[] = [];
  let playing: { call: SoundCall; resolve: () => void } | null = null;
  let prepareCount = 0;
  let loadCount = 0;
  let loading: { resolve: () => void; reject: (e: unknown) => void } | null = null;
  function takeLoading() {
    if (!loading) throw new Error('fake audio: no spoken-answer load is pending');
    const l = loading;
    loading = null;
    return l;
  }
  function sound(call: SoundCall): Promise<void> {
    if (playing) throw new Error(`fake audio: ${call.kind} started while ${playing.call.kind} still playing`);
    sounds.push(call);
    return new Promise<void>((resolve) => {
      playing = { call, resolve };
    });
  }

  // --- clock ---
  let now = 0;
  let nextId = 1;
  const timers = new Map<TimerId, { at: number; cb: () => void }>();

  // --- recognizer ---
  const results = listeners<[RecognitionResult[]]>();
  const ended = listeners<[]>();
  const errors = listeners<[RecognizerError]>();
  const started = listeners<[]>();
  let recognizerRunning = false;
  let recognizerStarts = 0;

  // --- mic ---
  const onsets = listeners<[number]>();
  const calibrated = listeners<[]>();
  let micRunning = false;
  let micStarts = 0;
  let micPrompt: { resolve: () => void; reject: (e: unknown) => void } | null = null;
  // Fires `onCalibrated` straight away (unless manual), if this mic start is still the open one.
  function autoCalibrate() {
    const n = micStarts;
    if (!options.manualStartup) queueMicrotask(() => micRunning && n === micStarts && calibrated.emit());
  }
  let micWatchingFrom: number | null = null;

  // --- storage / wake lock ---
  let doc: unknown = options.saved ?? null;
  let wakeLockHeld = false;

  const random = seeded(options.seed ?? 1);

  function takePrompt() {
    if (!micPrompt) throw new Error('fake mic: no mic start is pending');
    const p = micPrompt;
    micPrompt = null;
    return p;
  }

  const device = {
    audio: {
      prepare() {
        prepareCount++;
      },
      playCharacter: (ch: string, wpm: number, hz: number) => sound({ kind: 'character', ch, wpm, hz }),
      playChime: () => sound({ kind: 'chime' }),
      loadSpokenAnswers(): Promise<void> {
        loadCount++;
        if (!options.manualSpokenAnswers) return Promise.resolve();
        return new Promise<void>((resolve, reject) => {
          loading = { resolve, reject };
        });
      },
      playSpokenAnswer: (ch: string, natoWords: boolean) => sound({ kind: 'spoken-answer', ch, natoWords }),
      stop() {
        if (!playing) return;
        const { resolve } = playing;
        playing = null;
        resolve();
      },

      /** Every sound started, in order. */
      get calls(): readonly SoundCall[] {
        return sounds;
      },
      get prepareCount() {
        return prepareCount;
      },
      /** How many times loadSpokenAnswers() has been called. */
      get loadCount() {
        return loadCount;
      },
      /** Finish the pending spoken-answer load (manualSpokenAnswers) and let the engine react. */
      async finishLoading(): Promise<void> {
        takeLoading().resolve();
        await flush();
      },
      /** Fail the pending spoken-answer load (manualSpokenAnswers) and let the engine react. */
      async failLoading(): Promise<void> {
        takeLoading().reject(new Error('fake audio: clips failed to load'));
        await flush();
      },
      /** The sound currently playing, or null. */
      get playing(): SoundCall | null {
        return playing?.call ?? null;
      },
      /** The most recent character tone started, or undefined. */
      get lastCharacter(): string | undefined {
        for (let i = sounds.length - 1; i >= 0; i--) {
          const s = sounds[i];
          if (s.kind === 'character') return s.ch;
        }
        return undefined;
      },
      /** Finish the sound now playing and let the engine react. */
      async finish(): Promise<void> {
        if (!playing) throw new Error('fake audio: nothing is playing');
        const { resolve } = playing;
        playing = null;
        resolve();
        await flush();
      },
    },
    recognizer: {
      start() {
        if (recognizerRunning) throw new Error('fake recognizer: already started');
        recognizerStarts++;
        if (options.recognizerFails) {
          errors.emit(options.recognizerFails);
          return;
        }
        recognizerRunning = true;
        const n = recognizerStarts;
        if (!options.manualStartup) {
          queueMicrotask(() => recognizerRunning && n === recognizerStarts && started.emit());
        }
      },
      stop() {
        recognizerRunning = false;
      },
      onStarted: started.add,
      onResult: results.add,
      onEnded: ended.add,
      onError: errors.add,

      get running() {
        return recognizerRunning;
      },
      get startCount() {
        return recognizerStarts;
      },
      /** Emit one result (interim unless `final`). */
      emit(index: number, transcript: string, opts: { final?: boolean } = {}) {
        results.emit([{ index, isFinal: opts.final ?? false, alternatives: [transcript] }]);
      },
      emitResults(batch: RecognitionResult[]) {
        results.emit(batch);
      },
      /** Report that the recognizer has actually started listening. */
      emitStarted() {
        started.emit();
      },
      emitEnded() {
        recognizerRunning = false;
        ended.emit();
      },
      emitError(error: RecognizerError) {
        errors.emit(error);
      },
    },
    mic: {
      start(): Promise<void> {
        micStarts++;
        if (options.micFails === 'not-allowed') return Promise.reject({ kind: 'not-allowed' } satisfies MicError);
        if (options.micFails) return Promise.reject(new Error('fake mic: unavailable'));
        if (options.manualStartup) {
          return new Promise<void>((resolve, reject) => {
            micPrompt = {
              resolve: () => {
                micRunning = true;
                resolve();
              },
              reject,
            };
          });
        }
        micRunning = true;
        autoCalibrate();
        return Promise.resolve();
      },
      stop() {
        micRunning = false;
        micWatchingFrom = null;
        micPrompt = null; // a prompt still showing is forgotten, as the browser adapter does
      },
      onCalibrated: calibrated.add,
      watchFrom(fromMs: number) {
        micWatchingFrom = fromMs;
      },
      onVoiceOnset: onsets.add,

      get running() {
        return micRunning;
      },
      /** The `fromMs` of the latest watchFrom() call, or null. */
      get watchingFrom() {
        return micWatchingFrom;
      },
      emitOnset(atMs: number = now) {
        onsets.emit(atMs);
      },
      /** Whether mic.start() is waiting for the test to grant, refuse or fail it. */
      get prompting() {
        return micPrompt !== null;
      },
      /** Grant the pending mic start (manualStartup) and let the engine react. Calibration is still to come. */
      async grant(): Promise<void> {
        takePrompt().resolve();
        await flush();
      },
      /** Refuse the pending mic start (manualStartup). */
      async refuse(): Promise<void> {
        takePrompt().reject({ kind: 'not-allowed' } satisfies MicError);
        await flush();
      },
      /** Fail the pending mic start for a reason other than refusal (manualStartup): no mic. */
      async fail(): Promise<void> {
        takePrompt().reject(new Error('fake mic: unavailable'));
        await flush();
      },
      /** Finish calibrating (manualStartup) and let the engine react. */
      async emitCalibrated(): Promise<void> {
        calibrated.emit();
        await flush();
      },
    },
    clock: {
      now: () => now,
      wallMs: () => (options.wallClockStartMs ?? 0) + now,
      setTimeout(cb: () => void, ms: number): TimerId {
        const id = nextId++;
        timers.set(id, { at: now + Math.max(0, ms), cb });
        return id;
      },
      clearTimeout(id: TimerId) {
        timers.delete(id);
      },

      /** Move time forward, firing due timers in order and letting the engine react to each. */
      async advance(ms: number): Promise<void> {
        const target = now + ms;
        await flush();
        for (;;) {
          let due: [TimerId, { at: number; cb: () => void }] | null = null;
          for (const entry of timers) {
            if (entry[1].at <= target && (!due || entry[1].at < due[1].at)) due = entry;
          }
          if (!due) break;
          timers.delete(due[0]);
          now = due[1].at;
          due[1].cb();
          await flush();
        }
        now = target;
      },
    },
    random: { next: random },
    storage: {
      load: () => doc,
      save(d: unknown) {
        doc = structuredClone(d);
      },
      get doc() {
        return doc;
      },
    },
    wakeLock: {
      async acquire() {
        wakeLockHeld = true;
      },
      async release() {
        wakeLockHeld = false;
      },
      get held() {
        return wakeLockHeld;
      },
    },
  };

  return device satisfies Device; // the fake implements the whole port, plus test controls
}

export type FakeDevice = ReturnType<typeof createFakeDevice>;
