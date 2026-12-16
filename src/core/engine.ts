// The session engine: the drill loop and trial state machine, built against the device port.
// Pure: no browser or React imports. The UI renders `getView()` and sends commands.
import type { Device, RecognitionResult, TimerId, Unsubscribe } from './device';
import { BUILTIN_ALIASES, GROUPS, spokenAnswer, type AliasList, type Group } from './forms';
import { matchAnswer } from './matcher';
import { loadSavedState, updateSavedState } from './savedState';
import { nextTimeLimit } from './timeLimit';
import { TranscriptTracker } from './transcript';

export interface EngineSettings {
  wpm: number;
  toneHz: number;
  groups: Group[];
}

export const DEFAULT_SETTINGS: EngineSettings = { wpm: 20, toneHz: 600, groups: ['letters'] };

/** "Ready…" pause before the first character. */
export const READY_MS = 1000;
/** After a voice onset within the limit, how long the recognizer has to report a word naming a character. */
export const GRACE_MS = 2500;
/** Pause after feedback before the next character. */
export const NEXT_TRIAL_DELAY_MS = 800;

export type Phase = 'idle' | 'ready' | 'playing' | 'listening' | 'feedback';

export interface ViewState {
  phase: Phase;
  timeLimitMs: number;
  /** The played character and whether it was answered correctly; set only once the trial is answered. */
  answer: Answer | null;
}

export interface Answer {
  character: string;
  correct: boolean;
  /**
   * Correct answers only: ms from the tone ending to voice onset. If the mic caught no onset,
   * falls back to the time the recognizer reported the word. Null for a miss.
   */
  responseMs: number | null;
}

export interface SessionEngine {
  /** Start a session. Call synchronously from the user's gesture (it unlocks audio and starts the recognizer). */
  play(): void;
  /** End the session now. */
  stop(): void;
  getView(): ViewState;
  subscribe(listener: (view: ViewState) => void): Unsubscribe;
}

export interface EngineOptions {
  device: Device;
  settings?: Partial<EngineSettings>;
  aliases?: AliasList;
}

export function createSessionEngine({ device, settings: partial, aliases = BUILTIN_ALIASES }: EngineOptions): SessionEngine {
  const settings: EngineSettings = { ...DEFAULT_SETTINGS, ...partial };
  const { audio, recognizer, mic, clock, random } = device;
  const listeners = new Set<(view: ViewState) => void>();
  const tracker = new TranscriptTracker();

  let view: ViewState = { phase: 'idle', timeLimitMs: loadSavedState(device.storage).timeLimitMs, answer: null };
  // Bumped on stop, so callbacks from an earlier session (sounds, timers) do nothing.
  let session = 0;
  let timer: TimerId | null = null;
  let target: string | null = null; // the character being listened for
  let toneEndMs = 0;
  let onsetMs: number | null = null; // voice onset in the current trial, if within the limit
  let unsubscribe: Unsubscribe[] = [];

  function setView(patch: Partial<ViewState>) {
    view = { ...view, ...patch };
    for (const l of [...listeners]) l(view);
  }

  function schedule(ms: number, fn: () => void) {
    const s = session;
    timer = clock.setTimeout(() => {
      timer = null;
      if (s === session) fn();
    }, ms);
  }

  function cancelTimer() {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  }

  function pickCharacter(): string {
    const pool = settings.groups.flatMap((g) => GROUPS[g]);
    return pool[Math.floor(random.next() * pool.length)];
  }

  async function startTrial() {
    const s = session;
    const ch = pickCharacter();
    setView({ phase: 'playing', answer: null });
    await audio.playCharacter(ch, settings.wpm, settings.toneHz);
    if (s !== session) return;
    target = ch;
    toneEndMs = clock.now();
    onsetMs = null;
    mic.watchFrom(toneEndMs);
    tracker.openTrial();
    setView({ phase: 'listening' });
    // The voice onset (or, without one, the word) must come within the limit.
    schedule(view.timeLimitMs, () => void finishTrial(false));
  }

  async function finishTrial(correct: boolean) {
    const s = session;
    const ch = target!;
    target = null;
    cancelTimer();
    tracker.closeTrial();
    const responseMs = correct ? (onsetMs ?? clock.now()) - toneEndMs : null;
    const timeLimitMs = nextTimeLimit(view.timeLimitMs, correct);
    updateSavedState(device.storage, (state) => ({ ...state, timeLimitMs }));
    setView({ phase: 'feedback', answer: { character: ch, correct, responseMs }, timeLimitMs });
    if (correct) {
      await audio.playChime();
    } else {
      await audio.playBuzz();
      if (s !== session) return;
      await audio.speak(spokenAnswer(ch));
    }
    if (s !== session) return;
    schedule(NEXT_TRIAL_DELAY_MS, () => void startTrial());
  }

  function onVoiceOnset(atMs: number) {
    if (target === null || onsetMs !== null) return;
    if (atMs - toneEndMs > view.timeLimitMs) return;
    onsetMs = atMs;
    cancelTimer();
    schedule(Math.max(0, atMs + GRACE_MS - clock.now()), () => void finishTrial(false));
  }

  function onResults(results: RecognitionResult[]) {
    for (const result of results) {
      const fresh = tracker.observe(result);
      if (!fresh || target === null) continue;
      const match = matchAnswer(fresh, target, aliases);
      if (match.kind !== 'none') {
        void finishTrial(match.kind === 'correct');
        return;
      }
    }
  }

  return {
    play() {
      if (view.phase !== 'idle') return;
      audio.prepare();
      unsubscribe = [recognizer.onResult(onResults), mic.onVoiceOnset(onVoiceOnset)];
      recognizer.start();
      // Without a mic level meter, answers are timed by recognition instead of voice onset.
      mic.start().catch(() => {});
      setView({ phase: 'ready', answer: null });
      schedule(READY_MS, () => void startTrial());
    },
    stop() {
      if (view.phase === 'idle') return;
      session++;
      cancelTimer();
      target = null;
      tracker.closeTrial();
      for (const u of unsubscribe) u();
      unsubscribe = [];
      recognizer.stop();
      mic.stop();
      setView({ phase: 'idle', answer: null });
    },
    getView: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
