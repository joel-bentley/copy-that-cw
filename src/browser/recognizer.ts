// Speech recognizer adapter: webkitSpeechRecognition, continuous, with interim results.
// Thin: it forwards results, "ended" and errors to the core; restarting is the engine's job.
// On Chrome it uses on-device recognition (processLocally) and word hints (phrases) when the
// browser supports them, and quietly does without when it doesn't.
import type { RecognitionResult, Recognizer, RecognizerError } from '../core/device';

// The DOM lib has no Web Speech API types; just what we use.
interface SRAlternative {
  transcript: string;
}
interface SRResult {
  readonly isFinal: boolean;
  readonly length: number;
  [i: number]: SRAlternative;
}
interface SREvent {
  readonly resultIndex: number;
  readonly results: { readonly length: number; [i: number]: SRResult };
}
interface SRInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SREvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onerror: ((e: { error: string; message?: string }) => void) | null;
  start(): void;
  stop(): void;
  // Chrome only (newer versions); absent elsewhere.
  processLocally?: boolean;
  phrases?: unknown[];
}
interface SRConstructor {
  new (): SRInstance;
  /** Chrome: whether recognition for these languages is available ('available' = ready on device). */
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>;
}
type SRPhraseConstructor = new (phrase: string, boost: number) => unknown;
type SpeechWindow = Window & {
  SpeechRecognition?: SRConstructor;
  webkitSpeechRecognition?: SRConstructor;
  SpeechRecognitionPhrase?: SRPhraseConstructor;
};

const LANG = 'en-US';
const PHRASE_BOOST = 5;
/** After "start", how long to wait for "audiostart" before reporting started anyway. */
const AUDIOSTART_FALLBACK_MS = 500;

function toError(code: string, message?: string): RecognizerError {
  if (code === 'not-allowed') return { kind: 'not-allowed' };
  if (code === 'no-speech') return { kind: 'no-speech' };
  // iOS reports Dictation turned off as service-not-allowed; Chrome uses it when speech
  // recognition is disabled. Either way this device can't recognize speech.
  if (code === 'service-not-allowed' || code === 'language-not-supported') return { kind: 'unavailable' };
  return { kind: 'other', message: message ? `${code}: ${message}` : code };
}

export interface BrowserRecognizerOptions {
  /** Words to hint to the recognizer (answer words and aliases), where `phrases` is supported. */
  phrases?: readonly string[];
}

export function createBrowserRecognizer({ phrases = [] }: BrowserRecognizerOptions = {}): Recognizer {
  const w = window as SpeechWindow;
  const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  // On-device recognition: only once Chrome says the en-US model is ready (checked up front,
  // since start() must run synchronously in the Play tap).
  let processLocally = false;
  if (SR && typeof SR.available === 'function') {
    SR.available({ langs: [LANG], processLocally: true })
      .then((a) => (processLocally = a === 'available'))
      .catch(() => {});
  }
  let usePhrases = phrases.length > 0;
  let retryWithoutPhrases = false; // the recognizer rejected the hints: restart without them
  const resultListeners = new Set<(r: RecognitionResult[]) => void>();
  const endedListeners = new Set<() => void>();
  const errorListeners = new Set<(e: RecognizerError) => void>();
  const startedListeners = new Set<() => void>();
  let rec: SRInstance | null = null;
  let running = false; // between rec.start() and its "end" event
  let stopping = false; // we asked it to stop and "end" hasn't come yet
  let restartWhenStopped = false; // start() was called while stopping
  let startedReported = false; // "started" has been reported for the current run
  let fallback: number | null = null; // reports started if "audiostart" doesn't come

  /**
   * Report started once per run: on "audiostart", or a little after "start" without it.
   * Not while stopping: a late event from the run being stopped isn't news of the next one.
   */
  function reportStarted() {
    clearFallback();
    if (startedReported || !running || stopping) return;
    startedReported = true;
    for (const l of [...startedListeners]) l();
  }

  function clearFallback() {
    if (fallback !== null) window.clearTimeout(fallback);
    fallback = null;
  }

  function emitError(e: RecognizerError) {
    for (const l of [...errorListeners]) l(e);
  }

  /** Apply the optional Chrome features; any that the browser lacks or rejects are skipped. */
  function configure(r: SRInstance) {
    if ('processLocally' in r) {
      try {
        r.processLocally = processLocally;
      } catch {
        /* not settable here */
      }
    }
    if ('phrases' in r && w.SpeechRecognitionPhrase) {
      try {
        const Phrase = w.SpeechRecognitionPhrase;
        r.phrases = usePhrases ? phrases.map((p) => new Phrase(p, PHRASE_BOOST)) : [];
      } catch {
        usePhrases = false;
      }
    }
  }

  function begin(r: SRInstance) {
    configure(r);
    startedReported = false;
    try {
      r.start();
      running = true;
    } catch (e) {
      // It didn't start, so no "end" will come: report it as ended too, so the engine
      // retries and counts the failure.
      emitError({ kind: 'other', message: String(e) });
      for (const l of [...endedListeners]) l();
    }
  }

  function create(Ctor: SRConstructor): SRInstance {
    const r = new Ctor();
    r.lang = LANG;
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 3;
    r.onresult = (e) => {
      const batch: RecognitionResult[] = [];
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const alternatives: string[] = [];
        for (let k = 0; k < res.length; k++) alternatives.push(res[k].transcript);
        batch.push({ index: i, isFinal: res.isFinal, alternatives });
      }
      for (const l of [...resultListeners]) l(batch);
    };
    r.onstart = () => {
      clearFallback();
      if (!startedReported) fallback = window.setTimeout(reportStarted, AUDIOSTART_FALLBACK_MS);
    };
    r.onaudiostart = reportStarted;
    r.onend = () => {
      clearFallback();
      running = false;
      const wasStopping = stopping;
      stopping = false;
      if (restartWhenStopped || (retryWithoutPhrases && !wasStopping)) {
        restartWhenStopped = false;
        retryWithoutPhrases = false;
        begin(r);
        return;
      }
      if (wasStopping) return; // our own stop, not news to the core
      for (const l of [...endedListeners]) l();
    };
    r.onerror = (e) => {
      if (e.error === 'phrases-not-supported' && usePhrases) {
        // Not news to the core: drop the hints and restart once it has ended.
        usePhrases = false;
        retryWithoutPhrases = true;
        return;
      }
      emitError(toError(e.error, e.message));
    };
    return r;
  }

  return {
    start() {
      if (!SR) {
        emitError({ kind: 'unavailable' });
        return;
      }
      rec ??= create(SR);
      if (stopping) restartWhenStopped = true; // a quick Stop → Play: start again once it has ended
      else if (!running) begin(rec);
    },
    stop() {
      restartWhenStopped = false;
      clearFallback();
      if (!rec || !running || stopping) return;
      stopping = true;
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
    },
    onStarted(l) {
      startedListeners.add(l);
      return () => startedListeners.delete(l);
    },
    onResult(l) {
      resultListeners.add(l);
      return () => resultListeners.delete(l);
    },
    onEnded(l) {
      endedListeners.add(l);
      return () => endedListeners.delete(l);
    },
    onError(l) {
      errorListeners.add(l);
      return () => errorListeners.delete(l);
    },
  };
}
