// The session engine: the drill loop and trial state machine, built against the device port.
// Pure: no browser or React imports. The UI renders `getView()` and sends commands.
import type { Device, MicError, RecognitionResult, RecognizerError, TimerId, Unsubscribe } from './device';
import { BUILTIN_ALIASES, GROUPS, spokenAnswer, type AliasList, type Group } from './forms';
import {
  activeAliases,
  addAlias,
  aliasList,
  aliasSuggestions,
  removeAlias,
  type AliasSuggestion,
  type CharacterAliases,
} from './aliases';
import { matchAnswer } from './matcher';
import { changeSettings, loadSavedState, resetProgress, updateSavedState, type SavedSettings } from './savedState';
import { createScheduler } from './scheduler';
import { amendLastOutcome, characterReport, recordOutcome, strength, weakestCharacters, type CharacterReport } from './stats';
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
/** How long the "I was right" button shows after a miss. */
export const I_WAS_RIGHT_MS = 1500;
/** The recognizer ending this many times in a row (no result in between) pauses the session. */
export const MAX_RECOGNIZER_FAILURES = 3;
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

/**
 * Why the session couldn't start or had to pause; the UI shows a matching message.
 * - 'recognizer-stopped': the recognizer kept failing (check the connection, then Play).
 * - 'speech-unavailable': no speech recognition (e.g. Dictation is off on iOS).
 * - 'mic-denied': microphone (or speech recognition) permission was refused.
 */
export type Problem = 'recognizer-stopped' | 'speech-unavailable' | 'mic-denied';

export interface ViewState {
  phase: Phase;
  /** Set when the session stopped (or never started) because of a device problem; cleared by play(). */
  problem: Problem | null;
  timeLimitMs: number;
  /** The played character and whether it was answered correctly; set only once the trial is answered. */
  answer: Answer | null;
  /** Set in the 'summary' phase. */
  summary: Summary | null;
  /** True for about 1.5 s after a miss: the "I was right" button shows. */
  iWasRightAvailable: boolean;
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
  /** Overturn the last miss (only while `iWasRightAvailable`): it becomes correct and its limit change is undone. */
  iWasRight(): void;
  /** The saved settings (what the next session will use). */
  getSettings(): SavedSettings;
  /**
   * Change and save settings; they apply from the next session. Numbers are kept in range, and
   * turning the last enabled group off is ignored. Returns the settings now saved.
   */
  changeSettings(change: Partial<SavedSettings>): SavedSettings;
  /**
   * Start over: clear character stats, the time limit and the "I was right" log (settings and
   * alias changes stay). Only from Home (idle); the UI asks for confirmation first.
   */
  resetProgress(): void;
  getView(): ViewState;
  /** Every character's stats, in table order, from the saved state (enabled or not). */
  characterStats(): CharacterReport[];
  /** The accepted mishearings, grouped by character in table order. */
  aliasList(): CharacterAliases[];
  /** Heard words corrected to the same character at least twice that aren't accepted yet. */
  aliasSuggestions(): AliasSuggestion[];
  /** Accept a (suggested) word for a character from the next trial; ignored if the word already names a character. */
  addAlias(character: string, word: string): void;
  /** Stop accepting an alias, built-in or added, from the next trial. */
  removeAlias(character: string, word: string): void;
  subscribe(listener: (view: ViewState) => void): Unsubscribe;
}

export interface EngineOptions {
  device: Device;
  settings?: Partial<EngineSettings>;
  /** The built-in alias list (from code); the learner's saved changes are applied to it. */
  builtInAliases?: AliasList;
}

const isMicRefused = (e: unknown) =>
  typeof e === 'object' && e !== null && (e as Partial<MicError>).kind === 'not-allowed';

export function createSessionEngine({ device, settings: partial, builtInAliases = BUILTIN_ALIASES }: EngineOptions): SessionEngine {
  // Read from the saved settings at the start of each session; `partial` (tests) overrides them.
  let settings: EngineSettings = currentSettings();
  const { audio, recognizer, mic, clock, random, wakeLock } = device;
  const listeners = new Set<(view: ViewState) => void>();
  const tracker = new TranscriptTracker();
  const scheduler = createScheduler(random);

  function currentSettings(): EngineSettings {
    const saved = loadSavedState(device.storage).settings;
    return {
      ...DEFAULT_SETTINGS,
      wpm: saved.wpm,
      toneHz: saved.toneHz,
      groups: saved.groups,
      sessionLengthMs: saved.sessionMinutes * 60_000,
      ...partial,
    };
  }

  let view: ViewState = {
    phase: 'idle',
    problem: null,
    timeLimitMs: loadSavedState(device.storage).timeLimitMs,
    answer: null,
    summary: null,
    iWasRightAvailable: false,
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
  let aliases: AliasList = builtInAliases; // the active list, re-read from the saved state each trial
  let toneEndMs = 0;
  let onsetMs: number | null = null; // voice onset in the current trial, if within the limit
  let unsubscribe: Unsubscribe[] = [];
  // The miss that "I was right" can overturn, while its window is open.
  let overturnable: { limitBeforeMs: number; heard: string } | null = null;
  let iWasRightTimer: TimerId | null = null;
  let recognizerFailures = 0; // recognizer ends since the last result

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
    aliases = activeAliases(builtInAliases, loadSavedState(device.storage).aliases);
    closeIWasRightWindow();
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
    const heard = tracker.heard;
    totalCount++;
    if (correct) correctCount++;
    else scheduler.missed(ch);
    const responseMs = correct ? (onsetMs ?? clock.now()) - toneEndMs : null;
    const limitBeforeMs = view.timeLimitMs;
    const timeLimitMs = nextTimeLimit(limitBeforeMs, correct);
    const outcome = { correct, responseMs, timeLimitMs: limitBeforeMs };
    updateSavedState(device.storage, (state) => ({
      ...state,
      timeLimitMs,
      stats: recordOutcome(state.stats, ch, outcome),
    }));
    if (!correct) openIWasRightWindow(limitBeforeMs, heard);
    setView({
      phase: 'feedback',
      answer: { character: ch, correct, responseMs },
      timeLimitMs,
      iWasRightAvailable: !correct,
    });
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

  // `heard` is kept here only for the log: it must never reach the view.
  function openIWasRightWindow(limitBeforeMs: number, heard: string) {
    overturnable = { limitBeforeMs, heard };
    const s = session;
    iWasRightTimer = clock.setTimeout(() => {
      iWasRightTimer = null;
      if (s === session) closeIWasRightWindow();
    }, I_WAS_RIGHT_MS);
  }

  function closeIWasRightWindow() {
    if (iWasRightTimer !== null) clock.clearTimeout(iWasRightTimer);
    iWasRightTimer = null;
    overturnable = null;
    if (view.iWasRightAvailable) setView({ iWasRightAvailable: false });
  }

  function iWasRight() {
    if (overturnable === null || view.answer === null) return;
    const { limitBeforeMs, heard } = overturnable;
    const character = view.answer.character;
    closeIWasRightWindow();
    correctCount++;
    scheduler.unmissed(character);
    const timeLimitMs = nextTimeLimit(limitBeforeMs, true);
    const entry = { heard, character, atMs: clock.wallMs() };
    updateSavedState(device.storage, (state) => ({
      ...state,
      timeLimitMs,
      // The trial's outcome becomes correct; responseMs stays null (no trusted response time).
      stats: amendLastOutcome(state.stats, character, (o) => ({ ...o, correct: true })),
      iWasRightLog: [...state.iWasRightLog, entry],
    }));
    setView({ answer: { ...view.answer, correct: true }, timeLimitMs });
  }

  function elapsedMs(): number {
    return elapsedBeforeMs + (runningSinceMs === null ? 0 : clock.now() - runningSinceMs);
  }

  /** Start (or restart after a pause) running: devices on, "Ready…", then trials. */
  function run() {
    const s = session;
    audio.prepare();
    unsubscribe = [
      recognizer.onResult(onResults),
      recognizer.onEnded(onRecognizerEnded),
      recognizer.onError(onRecognizerError),
      mic.onVoiceOnset(onVoiceOnset),
    ];
    recognizer.start();
    if (s !== session) return; // it couldn't start (setupFailed has run)
    // A refused mic can't drill (the recognizer needs it too). Without a mic level meter
    // for any other reason, answers are timed by recognition instead of voice onset.
    mic.start().catch((e: unknown) => {
      if (s === session && isMicRefused(e)) setupFailed('mic-denied');
    });
    void wakeLock.acquire().catch(() => {}); // best effort: the drill works without it
    runningSinceMs = clock.now();
    recognizerFailures = 0;
    setView({ phase: 'ready', problem: null, answer: null, summary: null });
    schedule(READY_MS, () => void startTrial());
  }

  /** Stop running: drop the current trial unscored, silence everything, stop the clock. */
  function halt() {
    session++;
    cancelTimer();
    closeIWasRightWindow();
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

  /**
   * The recognizer stopped on its own (routine in Chrome): start it again quietly. If it keeps
   * stopping with nothing heard in between, it isn't working: pause and say so.
   * (An error is always followed by "ended", so errors aren't counted separately.)
   */
  function onRecognizerEnded() {
    if (++recognizerFailures >= MAX_RECOGNIZER_FAILURES) {
      halt();
      setView({ phase: 'paused', problem: 'recognizer-stopped', answer: null });
      return;
    }
    tracker.recognizerRestarted();
    recognizer.start();
  }

  function onRecognizerError(error: RecognizerError) {
    if (error.kind === 'unavailable') setupFailed('speech-unavailable');
    else if (error.kind === 'not-allowed') setupFailed('mic-denied');
    // Other errors are followed by "ended", which restarts and counts failures.
  }

  /**
   * The device can't drill (no speech recognition, permission refused): stop and show why.
   * With nothing scored yet the session never really started, so it's back to Home;
   * otherwise it pauses, keeping the score.
   */
  function setupFailed(problem: Problem) {
    halt();
    setView({ phase: totalCount === 0 ? 'idle' : 'paused', problem, answer: null });
  }

  function onResults(results: RecognitionResult[]) {
    recognizerFailures = 0; // it's hearing: working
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
        settings = currentSettings();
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
    iWasRight,
    closeSummary() {
      if (view.phase === 'summary') setView({ phase: 'idle', summary: null });
    },
    getSettings: () => loadSavedState(device.storage).settings,
    changeSettings(change) {
      return updateSavedState(device.storage, (state) => ({ ...state, settings: changeSettings(state.settings, change) }))
        .settings;
    },
    resetProgress() {
      if (view.phase !== 'idle') return;
      const { timeLimitMs } = updateSavedState(device.storage, resetProgress);
      scheduler.reset();
      setView({ timeLimitMs });
    },
    getView: () => view,
    characterStats: () => characterReport(loadSavedState(device.storage).stats),
    aliasList: () => aliasList(builtInAliases, loadSavedState(device.storage).aliases),
    aliasSuggestions() {
      const state = loadSavedState(device.storage);
      return aliasSuggestions(state.iWasRightLog, activeAliases(builtInAliases, state.aliases));
    },
    addAlias(character, word) {
      updateSavedState(device.storage, (state) => ({
        ...state,
        aliases: addAlias(builtInAliases, state.aliases, character, word),
      }));
    },
    removeAlias(character, word) {
      updateSavedState(device.storage, (state) => ({
        ...state,
        aliases: removeAlias(builtInAliases, state.aliases, character, word),
      }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
