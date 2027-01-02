// The session engine: the drill loop and trial state machine, built against the device port.
// Pure: no browser or React imports. The UI renders `getView()` and sends commands.
import { MAX_ONSET_REPORT_MS, type Device, type MicError, type RecognitionResult, type RecognizerError, type TimerId, type Unsubscribe } from './device';
import type { AliasList } from './forms';
import { DEFAULT_LESSONS, lessonCharacters } from './lessons';
import { matchAnswer, saysRight } from './matcher';
import { createProgress, type Progress } from './progress';
import { addSessionSummary, loadSavedState, updateSavedState, type Outcome, type TtrReadouts } from './savedState';
import { createScheduler } from './scheduler';
import { amendLastOutcome, ANSWER_LIMIT_MS, recordOutcome, strength, ttrReadouts, weakestCharacters } from './stats';
import { TranscriptTracker } from './transcript';

export interface EngineSettings {
  wpm: number;
  toneHz: number;
  /** Carousel lesson ids that are on: their characters are played. */
  lessons: readonly string[];
  /** Session length on the session clock (paused time doesn't count). */
  sessionLengthMs: number;
  /** Whether a letter's spoken answer is its NATO word rather than its letter name. */
  natoWords: boolean;
}

export const DEFAULT_SETTINGS: EngineSettings = {
  wpm: 30,
  toneHz: 700,
  lessons: DEFAULT_LESSONS,
  natoWords: false,
  sessionLengthMs: 5 * 60_000,
};

// The answer limit (the CRT sweep runs over it) is the core's 2 s TTR mark; re-exported for callers of the engine.
export { ANSWER_LIMIT_MS };
/** The Ready pause ("Ready…") before the first character and after each resume, once the devices are ready. */
export const READY_MS = 1000;
/** After a voice onset within the limit, how long the recognizer has to report a word naming a character. */
export const GRACE_MS = 2500;
/**
 * When a session ends during a miss's overturn window, how long the "I was right" button stays on
 * the summary. (While drilling, the window lasts until the next trial starts.)
 */
export const I_WAS_RIGHT_MS = 1500;
/** The recognizer failing this many times in a row (no result in between) pauses the session. */
export const MAX_RECOGNIZER_FAILURES = 3;
/**
 * The recognizer ending this soon after it started, with nothing heard, is a failure. Ending after
 * longer is routine (Android stops after a stretch of silence) and breaks a run of failures.
 */
export const QUICK_END_MS = 2000;
/**
 * Pause after feedback before the next character. After a miss, a voice onset during the overturn
 * window holds the next character until the recognizer has had GRACE_MS from it to hear "right".
 */
export const NEXT_TRIAL_DELAY_MS = 800;

/**
 * - 'starting': "Starting…", the devices-ready gate: the mic is being opened (it may ask for
 *   permission) and calibrated, the recognizer started, and the spoken answers loaded (first Play
 *   only). The session clock doesn't run.
 * - 'ready': the Ready pause, then trials ('playing', 'listening', 'feedback').
 */
export type Phase = 'idle' | 'starting' | 'ready' | 'playing' | 'listening' | 'feedback' | 'paused' | 'summary';

/** Phases in which the session is running: devices on; the clock counts from 'ready' on. */
const RUNNING: readonly Phase[] = ['starting', 'ready', 'playing', 'listening', 'feedback'];

/** The session's readouts; the TTR ones are over this session's correct answers. */
export interface Summary extends TtrReadouts {
  correct: number;
  total: number;
  /** Up to 3 weakest tried characters among the lessons that are on, weakest first. */
  weakest: string[];
}

/**
 * Why the session couldn't start or had to pause; the UI shows a matching message.
 * - 'recognizer-stopped': the recognizer kept failing (check the connection, then Play).
 * - 'speech-unavailable': no speech recognition (e.g. Dictation is off on iOS).
 * - 'mic-denied': microphone (or speech recognition) permission was refused.
 * - 'spoken-answers-unavailable': the spoken answers couldn't be loaded (check the connection, then Play).
 */
export type Problem = 'recognizer-stopped' | 'speech-unavailable' | 'mic-denied' | 'spoken-answers-unavailable';

export interface ViewState {
  phase: Phase;
  /** Set when the session stopped (or never started) because of a device problem; cleared by play(). */
  problem: Problem | null;
  /** The played character and whether it was answered correctly; set only once the trial is answered. */
  answer: Answer | null;
  /** Set in the 'summary' phase. */
  summary: Summary | null;
  /** Set while listening for an answer: the timer bar empties over the answer limit. */
  timerBar: TimerBar | null;
  /**
   * True during a miss's overturn window: from the miss until the next trial starts. The "I was
   * right" button shows, and saying "right" overturns the miss too. Also for about 1.5 s on the
   * summary (I_WAS_RIGHT_MS), if the session ended during that window too.
   */
  iWasRightAvailable: boolean;
}

export interface TimerBar {
  /** Changes every trial, so the UI starts a fresh bar. */
  trial: number;
  /** How long the bar takes to empty: the answer limit. */
  durationMs: number;
}

export interface Answer {
  character: string;
  correct: boolean;
  /**
   * Time to recognize: ms from the tone ending to voice onset, for a correct answer. Null for a
   * miss, and for a correct answer timed by recognition (the mic caught no onset).
   */
  ttrMs: number | null;
}

export interface SessionEngine {
  /**
   * Start a session, or resume a paused one. Call synchronously from the user's gesture
   * (it unlocks audio and opens the mic). Shows "Starting…" until the devices are ready.
   */
  play(): void;
  /** Pause: the current character is dropped unscored, the session clock stops, mic and recognizer go off. */
  pause(): void;
  /** End the session early: the summary, or Home if no trial has been scored. */
  stop(): void;
  /** The app went to the background or the screen turned off: pauses a running session. */
  appBackgrounded(): void;
  /** Leave the summary for Home. */
  closeSummary(): void;
  /**
   * Overturn the last miss (only while `iWasRightAvailable`): it becomes correct. On the summary,
   * the summary's score updates. Saying "right" during the
   * window does the same, and plays the chime.
   */
  iWasRight(): void;
  /**
   * Play one character's tone at the saved speed and tone (Stats), stopping any still sounding.
   * Only between sessions; call from the user's gesture (it unlocks audio).
   */
  previewCharacter(ch: string): void;
  getView(): ViewState;
  subscribe(listener: (view: ViewState) => void): Unsubscribe;
}

export interface EngineOptions {
  device: Device;
  /** Overrides the saved settings (tests). */
  settings?: Partial<EngineSettings>;
  /** Where the engine reads the current settings and aliases, and hears of resets. Defaults to one on `device.storage`. */
  progress?: Progress;
}

const isMicRefused = (e: unknown) =>
  typeof e === 'object' && e !== null && (e as Partial<MicError>).kind === 'not-allowed';

export function createSessionEngine({
  device,
  settings: partial,
  progress = createProgress({ storage: device.storage, clock: device.clock }),
}: EngineOptions): SessionEngine {
  // Read from the saved settings at the start of each session; `partial` (tests) overrides them.
  let settings: EngineSettings = currentSettings();
  const { audio, recognizer, mic, clock, random, wakeLock } = device;
  const listeners = new Set<(view: ViewState) => void>();
  const tracker = new TranscriptTracker();
  const scheduler = createScheduler(random);

  function currentSettings(): EngineSettings {
    const saved = progress.getSettings();
    return {
      ...DEFAULT_SETTINGS,
      wpm: saved.wpm,
      toneHz: saved.toneHz,
      lessons: saved.lessons,
      natoWords: saved.natoWords,
      sessionLengthMs: saved.sessionMinutes * 60_000,
      ...partial,
    };
  }

  let view: ViewState = {
    phase: 'idle',
    problem: null,
    answer: null,
    summary: null,
    timerBar: null,
    iWasRightAvailable: false,
  };
  let trialNumber = 0; // for TimerBar.trial
  // Bumped whenever the session stops running (pause, stop, end), so callbacks from
  // before that (sounds, timers) do nothing.
  let session = 0;
  // Session clock: running time before the current stretch, and when the current stretch began.
  let elapsedBeforeMs = 0;
  let runningSinceMs: number | null = null;
  let correctCount = 0;
  let totalCount = 0;
  let sessionTtrs: number[] = []; // TTRs of this session's correct answers that have one
  let sessionStartMs = 0; // wall-clock time of Play from Home: identifies the session's saved summary
  let timer: TimerId | null = null;
  let target: string | null = null; // the character being listened for
  let aliases: AliasList = {}; // the active list, re-read from the saved state each trial
  let toneEndMs = 0;
  let onsetMs: number | null = null; // the latest voice onset in the current trial within the limit
  let unsubscribe: Unsubscribe[] = [];
  // The miss that "I was right" (button or "right") can overturn, while its window is open.
  let overturnable: { character: string; heard: string; missMs: number } | null = null;
  let iWasRightTimer: TimerId | null = null; // closes the overturn ("I was right") window on the summary when it times out
  // The feedback after the current trial: whether its sound (chime or spoken answer) has ended, and when.
  let feedbackSoundDone = false;
  let feedbackEndMs = 0;
  let sessionOver = false; // the session's time was up when the feedback sound ended: the summary follows
  let chimeAfterAnswer = false; // "right" was heard during the spoken answer: chime once it ends
  let overturnOnsetMs: number | null = null; // the latest voice onset in the overturn window
  let recognizerFailures = 0; // failed recognizer runs in a row, since the last result
  let recognizerStartedMs = 0; // when the recognizer was last (re)started
  let recognizerErrored = false; // it reported an error (other than hearing nothing) since then
  let spokenAnswersLoaded = false; // once loaded, they stay loaded for the app's life

  function startRecognizer() {
    recognizerStartedMs = clock.now();
    recognizerErrored = false;
    recognizer.start();
  }

  function setView(patch: Partial<ViewState>) {
    view = { ...view, ...patch };
    if (view.phase !== 'listening') view.timerBar = null;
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

  const enabledCharacters = (): string[] => lessonCharacters(settings.lessons);

  function pickCharacter(): string {
    const { stats } = loadSavedState(device.storage);
    return scheduler.pick(enabledCharacters(), (ch) => strength(stats[ch], device.clock.wallMs()));
  }

  async function startTrial() {
    const s = session;
    const ch = pickCharacter();
    aliases = progress.activeAliases();
    closeIWasRightWindow();
    setView({ phase: 'playing', answer: null });
    await audio.playCharacter(ch, settings.wpm, settings.toneHz);
    if (s !== session) return;
    target = ch;
    toneEndMs = clock.now();
    onsetMs = null;
    mic.watchFrom(toneEndMs);
    tracker.openTrial();
    setView({ phase: 'listening', timerBar: { trial: ++trialNumber, durationMs: ANSWER_LIMIT_MS } });
    // The voice onset (or, without one, the word) must come within the limit.
    // The trial stays open a little longer, for an onset just inside the limit still on its way from the mic.
    schedule(ANSWER_LIMIT_MS + MAX_ONSET_REPORT_MS, () => void finishTrial(false));
  }

  async function finishTrial(correct: boolean, said?: string) {
    const s = session;
    const ch = target!;
    target = null;
    cancelTimer();
    tracker.closeTrial();
    const heard = tracker.heard;
    totalCount++;
    if (correct) {
      correctCount++;
      scheduler.answered(ch);
    } else {
      scheduler.missed(ch);
    }
    // Only an answer timed by voice onset has a TTR: recognition adds its own delay.
    const ttrMs = correct && onsetMs !== null ? onsetMs - toneEndMs : null;
    if (ttrMs !== null) sessionTtrs.push(ttrMs);
    const outcome: Outcome = { correct, ttrMs, ...(said !== undefined && { said }), atMs: clock.wallMs() };
    updateSavedState(device.storage, (state) => ({
      ...state,
      stats: recordOutcome(state.stats, ch, outcome),
    }));
    feedbackSoundDone = false;
    chimeAfterAnswer = false;
    overturnOnsetMs = null;
    if (!correct) openOverturnWindow(ch, heard);
    setView({
      phase: 'feedback',
      answer: { character: ch, correct, ttrMs },
      iWasRightAvailable: !correct,
    });
    if (correct) {
      await audio.playChime();
    } else {
      await audio.playSpokenAnswer(ch, settings.natoWords);
    }
    if (s !== session) return;
    if (chimeAfterAnswer) {
      void chimeThenNext();
      return;
    }
    feedbackDone();
  }

  /** The feedback sound has ended: whether the session's time is up is decided now. */
  function feedbackDone() {
    feedbackSoundDone = true;
    feedbackEndMs = clock.now();
    sessionOver = elapsedMs() >= settings.sessionLengthMs;
    scheduleFollowOn();
  }

  /**
   * After the feedback sound: the next trial (or the summary) after NEXT_TRIAL_DELAY_MS, unless the
   * user started speaking during an open overturn window: then not before GRACE_MS from that onset,
   * so the recognizer can report "right".
   */
  function scheduleFollowOn() {
    if (!feedbackSoundDone) return;
    // The session's time is up with no miss to overturn: the summary straight away.
    if (overturnable === null && sessionOver) return followOn();
    let atMs = feedbackEndMs + NEXT_TRIAL_DELAY_MS;
    if (overturnable !== null && overturnOnsetMs !== null) atMs = Math.max(atMs, overturnOnsetMs + GRACE_MS);
    cancelTimer();
    schedule(Math.max(0, atMs - clock.now()), followOn);
  }

  function followOn() {
    feedbackSoundDone = false;
    if (sessionOver) {
      halt({ keepIWasRight: true });
      showSummary();
      return;
    }
    void startTrial();
  }

  /** A spoken overturn's chime, then the usual pause before the next trial. */
  async function chimeThenNext() {
    const s = session;
    cancelTimer();
    feedbackSoundDone = false;
    await audio.playChime();
    if (s !== session) return;
    feedbackDone();
  }

  // `heard` is kept here only for the log: it must never reach the view.
  // The window lasts until the next trial starts; if the session ends first, it stays open on the summary
  // for I_WAS_RIGHT_MS. Closing it cancels that timer.
  function openOverturnWindow(character: string, heard: string) {
    overturnable = { character, heard, missMs: clock.now() };
    tracker.openOverturn();
  }

  function closeIWasRightWindow() {
    if (iWasRightTimer !== null) clock.clearTimeout(iWasRightTimer);
    iWasRightTimer = null;
    overturnable = null;
    tracker.closeOverturn();
    if (view.iWasRightAvailable) setView({ iWasRightAvailable: false });
  }

  /** The button: overturn, and if the spoken answer is over, stop holding for a voice onset. */
  function iWasRight() {
    if (overturnable === null) return;
    overturn();
    if (view.phase === 'feedback') scheduleFollowOn();
  }

  /** "Right" heard during the window: overturn, and chime (after the spoken answer, if it's still playing). */
  function overturnByVoice() {
    overturn();
    if (feedbackSoundDone) void chimeThenNext();
    else chimeAfterAnswer = true;
  }

  function overturn() {
    if (overturnable === null) return;
    const { character, heard } = overturnable;
    closeIWasRightWindow();
    correctCount++;
    scheduler.unmissed(character);
    const entry = { heard, character, atMs: clock.wallMs() };
    updateSavedState(device.storage, (state) => ({
      ...state,
      // The trial's outcome becomes correct, with no character said; ttrMs stays null (no trusted TTR).
      stats: amendLastOutcome(state.stats, character, ({ said: _said, ...o }) => ({ ...o, correct: true })),
      iWasRightLog: [...state.iWasRightLog, entry],
    }));
    if (view.phase === 'summary' && view.summary) {
      saveSessionSummary();
      setView({ summary: { ...view.summary, ...summaryCounts() } });
    } else if (view.answer) {
      setView({ answer: { ...view.answer, correct: true } });
    }
  }

  function elapsedMs(): number {
    return elapsedBeforeMs + (runningSinceMs === null ? 0 : clock.now() - runningSinceMs);
  }

  /**
   * Start (or restart after a pause) running, through the devices-ready gate: "Starting…" while
   * the mic opens (one permission prompt at most), then the recognizer starts, reusing that
   * permission. Meanwhile the spoken answers load, unless they already have. Once the recognizer
   * has started, the mic has calibrated and the spoken answers are loaded: "Ready…", then trials.
   */
  function run() {
    const s = session;
    audio.prepare();
    let recognizerReady = false;
    let micReady = false;
    const devicesReady = () => {
      if (s !== session || view.phase !== 'starting') return;
      if (!recognizerReady || !micReady || !spokenAnswersLoaded) return;
      runningSinceMs = clock.now();
      setView({ phase: 'ready' });
      schedule(READY_MS, () => void startTrial());
    };
    unsubscribe = [
      recognizer.onStarted(() => {
        recognizerReady = true;
        devicesReady();
      }),
      recognizer.onResult(onResults),
      recognizer.onEnded(onRecognizerEnded),
      recognizer.onError(onRecognizerError),
      mic.onCalibrated(() => {
        micReady = true;
        devicesReady();
      }),
      mic.onVoiceOnset(onVoiceOnset),
    ];
    recognizerFailures = 0;
    setView({ phase: 'starting', problem: null, answer: null, summary: null });
    void wakeLock.acquire().catch(() => {}); // best effort: the drill works without it
    if (!spokenAnswersLoaded) {
      audio.loadSpokenAnswers().then(
        () => {
          spokenAnswersLoaded = true;
          devicesReady();
        },
        () => {
          // A session never runs without them. A late failure (after a pause) is ignored: the next Play loads again.
          if (s === session) setupFailed('spoken-answers-unavailable');
        },
      );
    }
    mic.start().then(
      () => {
        if (s === session) startRecognizer();
      },
      (e: unknown) => {
        if (s !== session) return;
        // A refused mic can't drill (the recognizer needs it too). Without a mic level meter
        // for any other reason, answers are timed by recognition instead of voice onset,
        // and the gate waits only for the recognizer.
        if (isMicRefused(e)) {
          setupFailed('mic-denied');
          return;
        }
        micReady = true;
        startRecognizer();
      },
    );
  }

  /**
   * Stop running: drop the current trial unscored, silence everything, stop the clock.
   * When the session ends (rather than pauses), an open "I was right" window stays open for the summary.
   */
  function halt({ keepIWasRight = false } = {}) {
    session++;
    cancelTimer();
    if (!keepIWasRight) closeIWasRightWindow();
    audio.stop();
    target = null;
    feedbackSoundDone = false;
    tracker.closeTrial();
    for (const u of unsubscribe) u();
    unsubscribe = [];
    recognizer.stop();
    mic.stop();
    void wakeLock.release().catch(() => {});
    elapsedBeforeMs = elapsedMs();
    runningSinceMs = null;
  }

  /** The parts of the summary that a correction from the summary changes. */
  function summaryCounts() {
    return {
      correct: correctCount,
      total: totalCount,
      ...ttrReadouts(sessionTtrs),
      weakest: weakestCharacters(loadSavedState(device.storage).stats, enabledCharacters(), 3, device.clock.wallMs()),
    };
  }

  /** Save this session's summary, replacing the one saved earlier for it (a miss overturned on the summary). */
  function saveSessionSummary() {
    const summary = {
      startMs: sessionStartMs,
      trials: totalCount,
      correct: correctCount,
      ...ttrReadouts(sessionTtrs),
      lessons: [...settings.lessons],
      wpm: settings.wpm,
    };
    updateSavedState(device.storage, (state) => {
      const last = state.sessions[state.sessions.length - 1];
      const earlier = last?.startMs === sessionStartMs ? state.sessions.slice(0, -1) : state.sessions;
      return { ...state, sessions: addSessionSummary(earlier, summary) };
    });
  }

  /** The session has ended with at least one scored trial: save its summary and show it. */
  function showSummary() {
    saveSessionSummary();
    if (overturnable !== null) {
      iWasRightTimer = clock.setTimeout(() => {
        iWasRightTimer = null;
        closeIWasRightWindow();
      }, I_WAS_RIGHT_MS);
    }
    setView({
      phase: 'summary',
      answer: null,
      summary: summaryCounts(),
    });
  }

  function pause() {
    if (!RUNNING.includes(view.phase)) return;
    halt();
    setView({ phase: 'paused', answer: null });
  }

  /**
   * A voice onset within the limit gives the recognizer until the later of the limit and the onset
   * plus the grace period. A later onset replaces an earlier one (a cough that produced no word),
   * so the answer is timed from the onset just before the word. An onset after the limit is a miss,
   * or is ignored if there was one within it.
   */
  function onVoiceOnset(atMs: number) {
    if (target === null) {
      // During a miss's overturn window: hold the next trial for the recognizer to hear "right".
      if (view.phase === 'feedback' && overturnable !== null && atMs >= overturnable.missMs) {
        overturnOnsetMs = atMs;
        scheduleFollowOn();
      }
      return;
    }
    const limitEndMs = toneEndMs + ANSWER_LIMIT_MS;
    if (atMs > limitEndMs) {
      if (onsetMs === null) void finishTrial(false);
      return;
    }
    onsetMs = atMs;
    cancelTimer();
    const deadlineMs = Math.max(limitEndMs, atMs + GRACE_MS);
    schedule(Math.max(0, deadlineMs - clock.now()), () => void finishTrial(false));
  }

  /**
   * The recognizer stopped on its own (routine in Chrome and on Android): start it again quietly.
   * A run that reported an error, or ended quickly with nothing heard, failed; if it keeps failing,
   * it isn't working: pause and say so. (An error is always followed by "ended", so errors are
   * counted here.)
   */
  function onRecognizerEnded() {
    const failed = recognizerErrored || clock.now() - recognizerStartedMs < QUICK_END_MS;
    recognizerFailures = failed ? recognizerFailures + 1 : 0;
    if (recognizerFailures >= MAX_RECOGNIZER_FAILURES) {
      halt();
      setView({ phase: 'paused', problem: 'recognizer-stopped', answer: null });
      return;
    }
    tracker.recognizerRestarted();
    startRecognizer();
  }

  function onRecognizerError(error: RecognizerError) {
    if (error.kind === 'unavailable') setupFailed('speech-unavailable');
    else if (error.kind === 'not-allowed') setupFailed('mic-denied');
    // Other errors are followed by "ended", which restarts and counts the failure.
    else if (error.kind === 'other') recognizerErrored = true;
  }

  /**
   * The device can't drill (no speech recognition, permission refused, no spoken answers): stop and show why.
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
      if (!fresh) continue;
      if (target === null) {
        if (overturnable !== null && view.phase === 'feedback' && saysRight(fresh)) {
          overturnByVoice();
          return;
        }
        continue;
      }
      // Without an onset, the word itself must come within the limit.
      if (onsetMs === null && clock.now() > toneEndMs + ANSWER_LIMIT_MS) continue;
      const match = matchAnswer(fresh, target, aliases);
      if (match.kind !== 'none') {
        void finishTrial(match.kind === 'correct', match.kind === 'other' ? match.character : undefined);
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
        sessionTtrs = [];
        sessionStartMs = clock.wallMs();
        settings = currentSettings();
        scheduler.reset();
        audio.stop(); // a character heard in Stats may still be sounding
        run();
      } else if (view.phase === 'paused') {
        run();
      }
    },
    pause,
    appBackgrounded: pause,
    stop() {
      if (RUNNING.includes(view.phase)) halt({ keepIWasRight: true });
      else if (view.phase !== 'paused') return;
      // With nothing scored there's nothing to sum up: back to Home, never a 0-of-0 summary.
      if (totalCount === 0) setView({ phase: 'idle', problem: null, answer: null });
      else showSummary();
    },
    iWasRight,
    previewCharacter(ch) {
      if (view.phase !== 'idle') return;
      const { wpm, toneHz } = currentSettings();
      audio.stop();
      audio.prepare();
      void audio.playCharacter(ch, wpm, toneHz);
    },
    closeSummary() {
      if (view.phase !== 'summary') return;
      closeIWasRightWindow();
      setView({ phase: 'idle', summary: null });
    },
    getView: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
