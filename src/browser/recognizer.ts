// Speech recognizer adapter: webkitSpeechRecognition, continuous, with interim results.
// Thin: it forwards results, "ended" and errors to the core; restarting is the engine's job.
// processLocally / phrases (Android Chrome) are left to ticket 10.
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
  onerror: ((e: { error: string; message?: string }) => void) | null;
  start(): void;
  stop(): void;
}
type SRConstructor = new () => SRInstance;
type SpeechWindow = Window & {
  SpeechRecognition?: SRConstructor;
  webkitSpeechRecognition?: SRConstructor;
};

function toError(code: string, message?: string): RecognizerError {
  if (code === 'not-allowed' || code === 'service-not-allowed') return { kind: 'not-allowed' };
  return { kind: 'other', message: message ? `${code}: ${message}` : code };
}

export function createBrowserRecognizer(): Recognizer {
  const w = window as SpeechWindow;
  const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  const resultListeners = new Set<(r: RecognitionResult[]) => void>();
  const endedListeners = new Set<() => void>();
  const errorListeners = new Set<(e: RecognizerError) => void>();
  let rec: SRInstance | null = null;
  let running = false; // between rec.start() and its "end" event
  let stopping = false; // we asked it to stop and "end" hasn't come yet
  let restartWhenStopped = false; // start() was called while stopping

  function emitError(e: RecognizerError) {
    for (const l of [...errorListeners]) l(e);
  }

  function begin(r: SRInstance) {
    try {
      r.start();
      running = true;
    } catch (e) {
      emitError({ kind: 'other', message: String(e) });
    }
  }

  function create(Ctor: SRConstructor): SRInstance {
    const r = new Ctor();
    r.lang = 'en-US';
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
    r.onend = () => {
      running = false;
      const wasStopping = stopping;
      stopping = false;
      if (restartWhenStopped) {
        restartWhenStopped = false;
        begin(r);
        return;
      }
      if (wasStopping) return; // our own stop, not news to the core
      for (const l of [...endedListeners]) l();
    };
    r.onerror = (e) => emitError(toError(e.error, e.message));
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
      if (!rec || !running || stopping) return;
      stopping = true;
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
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
