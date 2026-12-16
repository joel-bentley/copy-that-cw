// The session engine: the drill loop and trial state machine, built against the device port.
// Pure: no browser or React imports. The UI renders `getView()` and sends commands.
import type { Device, RecognitionResult, TimerId, Unsubscribe } from './device';
import { BUILTIN_ALIASES, GROUPS, spokenAnswer, type AliasList, type Group } from './forms';
import { matchAnswer } from './matcher';
import { loadSavedState, updateSavedState } from './savedState';
import { createScheduler } from './scheduler';
import { characterReport, recordOutcome, strength, weakestCharacters, type CharacterReport } from './stats';
import { nextTimeLimit } from './timeLimit';
import { TranscriptTracker } from './transcript';

export interface EngineSettings {
  wpm: number;
  toneHz: number;
  groups: Group[];
  /** Session length on the session clock (paused time doesn't count). */
  sessionLengthMs: number;
}

export const DEFAULT_SETTINGS: EngineSettings = {
  wpm: 20,
  toneHz: 600,
  groups: ['letters'],
  sessionLengthMs: 5 * 60_000,
};

/** "Ready…" pause before the first character and after each resume. */
export const READY_MS = 1000;
/** After a voice onset within the limit, how long the recognizer has to report a word naming a character. */
export const GRACE_MS = 2500;
/** Pause after feedback before the next character. */
export const NEXT_TRIAL_DELAY_MS = 800;

export type Phase = 'idle' | 'ready' | 'playing' | 'listening' | 'feedback' | 'paused' | 'summary';

/** Phases in which the session is running (clock counting, mic on). */
const RUNNING: readonly Phase[] = ['ready', 'playing', 'listening', 'feedback'];

export interface Summary {
  correct: number;
  total: number;
  startTimeLimitMs: number;
  endTimeLimitMs: number;
  /** Up to 3 weakest tried characters among the enabled groups, weakest first. */
  weakest: string[];
}

export interface ViewState {
  phase: Phase;
  timeLimitMs: number;
  /** The played character and whether it was answered correctly; set only once the trial is answered. */
  answer: Answer | null;
  /** Set in the 'summary' phase. */
  summary: Summary | null;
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
  /**
   * Start a session, or resume a paused one. Call synchronously from the user's gesture
   * (it unlocks audio and starts the recognizer).
   */
  play(): void;
  /** Pause: the current character is dropped unscored, the session clock stops, mic and recognizer go off. */
  pause(): void;
  /** End the session early and show the summary. */
  stop(): void;
  /** The app went to the background or the screen turned off: pauses a running session. */
  appBackgrounded(): void;
  /** Leave the summary for Home. */
  closeSummary(): void;
  getView(): ViewState;
  /** Every character's stats, in table order, from the saved state (enabled or not). */
  characterStats(): CharacterReport[];
  subscribe(listener: (view: ViewState) => void): Unsubscribe;
}

export interface EngineOptions {
  device: Device;
  settings?: Partial<EngineSettings>;
  aliases?: AliasList;
}

export function createSessionEngine({ device, settings: partial, aliases = BUILTIN_ALIASES }: EngineOptions): SessionEngine {
  const settings: EngineSettings = { ...DEFAULT_SETTINGS, ...partial };
  const { audio, recognizer, mic, clock, random, wakeLock } = device;
  const listeners = new Set<(view: ViewState) => void>();
  const tracker = new TranscriptTracker();
  const scheduler = createScheduler(random);

  let view: ViewState = {
    phase: 'idle',
    timeLimitMs: loadSavedState(device.storage).timeLimitMs,
    answer: null,
    summary: null,
  };
  // Bumped whenever the session stops running (pause, stop, end), so callbacks from
  // before that (sounds, timers) do nothing.
  let session = 0;
  // Session clock: running time before the current stretch, and when the current stretch began.
  let elapsedBeforeMs = 0;
  let runningSinceMs: number | null = null;
  let correctCount = 0;
  let totalCount = 0;
  let startTimeLimitMs = view.timeLimitMs;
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

  const enabledCharacters = (): string[] => settings.groups.flatMap((g) => GROUPS[g]);

  function pickCharacter(): string {
    const { stats } = loadSavedState(device.storage);
    return scheduler.pick(enabledCharacters(), (ch) => strength(stats[ch]));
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
    totalCount++;
    if (correct) correctCount++;
    else scheduler.missed(ch);
    const responseMs = correct ? (onsetMs ?? clock.now()) - toneEndMs : null;
    const timeLimitMs = nextTimeLimit(view.timeLimitMs, correct);
    const outcome = { correct, responseMs, timeLimitMs: view.timeLimitMs };
    updateSavedState(device.storage, (state) => ({
      ...state,
      timeLimitMs,
      stats: recordOutcome(state.stats, ch, outcome),
    }));
    setView({ phase: 'feedback', answer: { character: ch, correct, responseMs }, timeLimitMs });
    if (correct) {
      await audio.playChime();
    } else {
      await audio.playBuzz();
      if (s !== session) return;
      await audio.speak(spokenAnswer(ch));
    }
    if (s !== session) return;
    if (elapsedMs() >= settings.sessionLengthMs) {
      halt();
      showSummary();
      return;
    }
    schedule(NEXT_TRIAL_DELAY_MS, () => void startTrial());
  }

  function elapsedMs(): number {
    return elapsedBeforeMs + (runningSinceMs === null ? 0 : clock.now() - runningSinceMs);
  }

  /** Start (or restart after a pause) running: devices on, "Ready…", then trials. */
  function run() {
    audio.prepare();
    unsubscribe = [recognizer.onResult(onResults), mic.onVoiceOnset(onVoiceOnset)];
    recognizer.start();
    // Without a mic level meter, answers are timed by recognition instead of voice onset.
    mic.start().catch(() => {});
    void wakeLock.acquire().catch(() => {}); // best effort: the drill works without it
    runningSinceMs = clock.now();
    setView({ phase: 'ready', answer: null, summary: null });
    schedule(READY_MS, () => void startTrial());
  }

  /** Stop running: drop the current trial unscored, silence everything, stop the clock. */
  function halt() {
    session++;
    cancelTimer();
    audio.stop();
    target = null;
    tracker.closeTrial();
    for (const u of unsubscribe) u();
    unsubscribe = [];
    recognizer.stop();
    mic.stop();
    void wakeLock.release().catch(() => {});
    elapsedBeforeMs = elapsedMs();
    runningSinceMs = null;
  }

  function showSummary() {
    setView({
      phase: 'summary',
      answer: null,
      summary: {
        correct: correctCount,
        total: totalCount,
        startTimeLimitMs,
        endTimeLimitMs: view.timeLimitMs,
        weakest: weakestCharacters(loadSavedState(device.storage).stats, enabledCharacters(), 3),
      },
    });
  }

  function pause() {
    if (!RUNNING.includes(view.phase)) return;
    halt();
    setView({ phase: 'paused', answer: null });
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
      if (view.phase === 'idle') {
        elapsedBeforeMs = 0;
        correctCount = 0;
        totalCount = 0;
        startTimeLimitMs = view.timeLimitMs;
        scheduler.reset();
        run();
      } else if (view.phase === 'paused') {
        run();
      }
    },
    pause,
    appBackgrounded: pause,
    stop() {
      if (RUNNING.includes(view.phase)) halt();
      else if (view.phase !== 'paused') return;
      showSummary();
    },
    closeSummary() {
      if (view.phase === 'summary') setView({ phase: 'idle', summary: null });
    },
    getView: () => view,
    characterStats: () => characterReport(loadSavedState(device.storage).stats),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
