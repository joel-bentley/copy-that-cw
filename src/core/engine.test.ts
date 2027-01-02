import { describe, expect, it } from 'vitest';
import { createCore } from './app';
import { ANSWER_LIMIT_MS, createSessionEngine, type EngineSettings, type SessionEngine } from './engine';
import { MAX_ONSET_REPORT_MS } from './device';
import { createProgress } from './progress';
import { createFakeDevice, type FakeDevice } from './testing/fakeDevice';

// Seam 1: the session engine driven through its public commands and view state,
// observed through the fake device.

const NATO: Record<string, string> = {
  A: 'Alpha', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel',
  I: 'India', J: 'Juliet', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa',
  Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey',
  X: 'X-ray', Y: 'Yankee', Z: 'Zulu',
};
const NAMES: Record<string, string> = {
  A: 'a', B: 'bee', C: 'see', D: 'dee', E: 'e', F: 'ef', G: 'gee', H: 'aitch', I: 'eye', J: 'jay',
  K: 'kay', L: 'el', M: 'em', N: 'en', O: 'oh', P: 'pee', Q: 'queue', R: 'are', S: 'es', T: 'tee',
  U: 'you', V: 'vee', W: 'double you', X: 'ex', Y: 'why', Z: 'zee',
};
/** Lessons with B, D and K in them (L C D, U W B, K M Y), for tests about those letters. */
const B_D_K_LESSONS = ['BC1.4', 'BC1.6', 'BC2.1'];
/** From the tone ending until a silent trial is a miss: the limit, and time for an onset just inside it to be reported. */
const TIMEOUT_MS = ANSWER_LIMIT_MS + MAX_ONSET_REPORT_MS;
/** A letter other than `ch`, for wrong answers. */
const otherLetter = (ch: string) => (ch === 'B' ? 'D' : 'B');

function setup(settings?: Partial<EngineSettings>, seed = 1) {
  const device = createFakeDevice({ seed });
  const { engine, progress } = createCore({ device, settings });
  return { device, engine, progress };
}

/** The progress service over a saved document, as a fresh app start would see it. */
const savedProgress = (saved: unknown) => createProgress(createFakeDevice({ saved }));

/** Advance time until a character tone is playing; returns it. */
async function untilTone(device: FakeDevice): Promise<string> {
  for (let i = 0; i < 200; i++) {
    if (device.audio.playing?.kind === 'character') return device.audio.lastCharacter!;
    if (device.audio.playing) await device.audio.finish();
    else await device.clock.advance(100);
  }
  throw new Error('no character tone started');
}

/** Wait for the next tone and let it finish; returns the character played. */
async function nextTrial(device: FakeDevice): Promise<string> {
  const ch = await untilTone(device);
  await device.audio.finish();
  return ch;
}

/**
 * Run trials until `target` is played; its tone has just ended. The others are answered correctly
 * (misses would be booked to come back and crowd `target` out), on recognizer indices far from
 * the ones tests use.
 */
async function trialFor(device: FakeDevice, target: string): Promise<void> {
  for (let i = 0; i < 300; i++) {
    const ch = await nextTrial(device);
    if (ch === target) return;
    device.recognizer.emit(1000 + i, ch);
  }
  throw new Error(`${target} never played`);
}

/** Let the session run (every trial times out) until the summary shows. */
async function untilSummary(device: FakeDevice, engine: { getView(): { phase: string } }): Promise<void> {
  for (let i = 0; i < 100_000; i++) {
    if (engine.getView().phase === 'summary') return;
    if (device.audio.playing) await device.audio.finish();
    else await device.clock.advance(100);
  }
  throw new Error('the session never ended');
}

/** Kinds of sound started since index `from`. */
const soundsSince = (device: FakeDevice, from: number) => device.audio.calls.slice(from);

describe('session engine: core drill loop', () => {
  it('a correct NATO answer gets the chime and reveals the character', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });

    const before = device.audio.calls.length;
    device.recognizer.emit(0, NATO[ch]);
    await device.clock.advance(0);

    expect(soundsSince(device, before)).toEqual([{ kind: 'chime' }]);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { character: ch, correct: true } });
  });

  it('play unlocks audio and opens the mic, then starts the recognizer, then says "Ready…" before the first tone', async () => {
    const { device, engine } = setup();
    engine.play();
    expect(device.audio.prepareCount).toBe(1);
    expect(device.mic.running).toBe(true);
    expect(engine.getView()).toMatchObject({ phase: 'starting' });
    await device.clock.advance(0); // the devices report ready at once
    expect(device.recognizer.running).toBe(true);
    expect(engine.getView()).toMatchObject({ phase: 'ready' });
    expect(device.audio.calls).toEqual([]);

    await device.clock.advance(1000);
    expect(device.audio.playing).toMatchObject({ kind: 'character', wpm: 30, hz: 700 });
    expect(engine.getView()).toMatchObject({ phase: 'playing', answer: null });
  });

  it('plays at the configured speed and tone, from the lessons that are on only', async () => {
    const { device, engine } = setup({ wpm: 30, toneHz: 750, lessons: ['BC2.2', 'BC2.4'] });
    engine.play();
    for (let i = 0; i < 20; i++) {
      await untilTone(device);
      expect(device.audio.playing).toMatchObject({ kind: 'character', wpm: 30, hz: 750 });
      expect('59,73?').toContain(device.audio.lastCharacter);
      await device.audio.finish();
      await device.clock.advance(3000);
    }
  });

  it('accepts the plain letter name', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NAMES[ch]);
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: true });
  });

  it('accepts a digit or a symbol returned by the recognizer', async () => {
    for (const lesson of ['BC2.2', 'BC2.4']) {
      const { device, engine } = setup({ lessons: [lesson] });
      engine.play();
      const ch = await nextTrial(device);
      device.recognizer.emit(0, ch);
      expect(engine.getView().answer).toMatchObject({ character: ch, correct: true });
    }
  });

  it('accepts a built-in alias', async () => {
    const { device, engine } = setup({ lessons: ['BC2.6'] });
    engine.play();
    await trialFor(device, '6');
    device.recognizer.emit(5, 'sticks');
    expect(engine.getView().answer).toMatchObject({ character: '6', correct: true });
  });

  it('a wrong character ends the trial at once as a miss: the spoken answer straight away, no other sound, no replay', async () => {
    const { device, engine } = setup({ lessons: B_D_K_LESSONS, sessionLengthMs: 3_600_000 });
    engine.play();
    await trialFor(device, 'B');
    const before = device.audio.calls.length;
    device.recognizer.emit(9, 'um Delta');
    expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { character: 'B', correct: false } });

    expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch: 'B', natoWords: false });
    await device.audio.finish(); // the spoken answer
    expect(soundsSince(device, before)).toEqual([{ kind: 'spoken-answer', ch: 'B', natoWords: false }]);

    // A later correction in the same breath doesn't change anything.
    device.recognizer.emit(9, 'um Delta Bravo');
    expect(engine.getView().answer).toMatchObject({ character: 'B', correct: false });
  });

  it('the next trial waits until the spoken answer has finished', async () => {
    const { device, engine } = setup({ sessionLengthMs: 3_600_000 });
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS);
    expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch, natoWords: false });
    const before = device.audio.calls.length;

    await device.clock.advance(10_000); // a long spoken answer
    expect(device.audio.calls).toHaveLength(before);
    expect(engine.getView().phase).toBe('feedback');

    await device.audio.finish();
    await device.clock.advance(800);
    expect(device.audio.playing?.kind).toBe('character');
  });

  it('gives the spoken answer for numbers and symbols after a miss', async () => {
    for (const [lesson, ch] of [
      ['BC2.2', '9'],
      ['BC2.4', '?'],
      ['BC2.3', 'X'],
    ] as const) {
      const { device, engine } = setup({ lessons: [lesson], sessionLengthMs: 60 * 60_000 });
      engine.play();
      await trialFor(device, ch);
      await device.clock.advance(TIMEOUT_MS);
      expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch, natoWords: false });
    }
  });

  it('times out as a miss if nothing is recognized within 2 s of the tone ending, then gives the spoken answer straight away', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    const before = device.audio.calls.length;
    device.recognizer.emit(0, 'banana');
    await device.clock.advance(TIMEOUT_MS - 1);
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });

    await device.clock.advance(1);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { character: ch, correct: false } });
    expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch, natoWords: false });
    await device.audio.finish();
    expect(soundsSince(device, before)).toEqual([{ kind: 'spoken-answer', ch, natoWords: false }]);
  });

  it('moves on to the next character automatically after feedback', async () => {
    const { device, engine } = setup();
    engine.play();
    const first = await nextTrial(device);
    device.recognizer.emit(0, NATO[first]);
    await device.audio.finish(); // chime
    expect(engine.getView().answer).toMatchObject({ character: first, correct: true });

    await untilTone(device);
    expect(engine.getView()).toMatchObject({ phase: 'playing', answer: null });
    expect(device.audio.calls.filter((c) => c.kind === 'character')).toHaveLength(2);
  });

  it('ignores a late final result from the previous trial, even if the recognizer rewrote it', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    device.recognizer.emit(0, 'um');
    await device.clock.advance(3000);
    await device.audio.finish(); // spoken answer

    const second = await nextTrial(device);
    device.recognizer.emit(0, NATO[otherLetter(second)], { final: true });
    device.recognizer.emit(0, NATO[second], { final: true });
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
  });

  it('ignores a late final in a new result that only repeats what was heard last trial', async () => {
    const { device, engine } = setup();
    engine.play();
    const first = await nextTrial(device);
    device.recognizer.emit(0, NATO[first]);
    await device.audio.finish();

    await nextTrial(device);
    device.recognizer.emit(1, NATO[first] + '.', { final: true });
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
  });

  it('counts a final result that follows interim results in this trial', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    device.recognizer.emit(0, 'um');
    await device.clock.advance(3000);
    await device.audio.finish(); // spoken answer

    const second = await nextTrial(device);
    device.recognizer.emit(0, 'um uh');
    device.recognizer.emit(0, `um uh ${NATO[second]}`, { final: true });
    expect(engine.getView().answer).toMatchObject({ character: second, correct: true });
  });

  it('counts only the words added to a growing result ("Kilo" → "Kilo Delta")', async () => {
    const { device, engine } = setup();
    engine.play();
    const first = await nextTrial(device);
    device.recognizer.emit(0, NATO[first]);
    await device.audio.finish();

    const second = await nextTrial(device);
    device.recognizer.emit(0, `${NATO[first]} um`);
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
    device.recognizer.emit(0, `${NATO[first]} um ${NATO[second]}`);
    expect(engine.getView().answer).toMatchObject({ character: second, correct: true });
  });

  it('words from before the tone never combine with new ones', async () => {
    const { device, engine } = setup({ lessons: ['BC2.4', 'BC2.7'] });
    engine.play();
    await trialFor(device, '/');
    device.recognizer.emit(0, 'question'); // names "?": a miss
    expect(engine.getView().answer).toMatchObject({ character: '/', correct: false });

    await device.clock.advance(3000);
    await trialFor(device, '?');
    device.recognizer.emit(0, 'question mark'); // only "mark" is new
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
  });

  it('a growing result naming another character after the tone is a miss', async () => {
    const { device, engine } = setup();
    engine.play();
    const first = await nextTrial(device);
    device.recognizer.emit(0, NATO[first]);
    await device.audio.finish();

    const second = await nextTrial(device);
    device.recognizer.emit(0, `${NATO[first]} ${NATO[otherLetter(second)]}`);
    expect(engine.getView().answer).toMatchObject({ character: second, correct: false });
  });

  it('counts a rewritten result as new speech ("How" → "N")', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    device.recognizer.emit(0, 'How');
    await device.clock.advance(3000);
    await device.audio.finish(); // spoken answer

    const second = await nextTrial(device);
    device.recognizer.emit(0, NAMES[second].toUpperCase());
    expect(engine.getView().answer).toMatchObject({ character: second, correct: true });
  });

  it('ignores speech heard while the tone plays', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await untilTone(device);
    device.recognizer.emit(0, NATO[ch]);
    await device.audio.finish();
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });

    // ... but a fresh result after the tone counts.
    device.recognizer.emit(1, NATO[ch]);
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: true });
  });

  it('ignores speech heard during the spoken answer', async () => {
    const { device, engine } = setup({ lessons: B_D_K_LESSONS, sessionLengthMs: 3_600_000 });
    engine.play();
    await trialFor(device, 'B');
    await device.clock.advance(TIMEOUT_MS);
    device.recognizer.emit(3, 'Bravo'); // the app's own voice, interim
    device.recognizer.emit(4, 'Bravo', { final: true }); // and as a final result
    await device.audio.finish();
    expect(engine.getView().answer).toMatchObject({ character: 'B', correct: false });

    const next = await nextTrial(device);
    device.recognizer.emit(4, 'Bravo', { final: true });
    device.recognizer.emit(3, 'Bravo', { final: true });
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
    device.recognizer.emit(5, NATO[next]);
    expect(engine.getView().answer).toMatchObject({ character: next, correct: true });
  });

  it('runs a timer bar for the 2 s answer limit while listening for each answer', async () => {
    const { device, engine } = setup();
    engine.play();
    expect(engine.getView().timerBar).toBeNull(); // Ready…
    const first = await untilTone(device);
    expect(engine.getView().timerBar).toBeNull(); // the tone is playing
    await device.audio.finish();
    const limit = ANSWER_LIMIT_MS;
    const bar = engine.getView().timerBar;
    expect(bar).toMatchObject({ durationMs: limit });

    device.recognizer.emit(0, NATO[first]);
    expect(engine.getView().timerBar).toBeNull(); // feedback
    await nextTrial(device);
    expect(engine.getView().timerBar).toMatchObject({ durationMs: ANSWER_LIMIT_MS });
    expect(engine.getView().timerBar!.trial).not.toBe(bar!.trial); // a fresh bar each trial

    engine.pause();
    expect(engine.getView().timerBar).toBeNull();
  });

  it('notifies subscribers of view changes', async () => {
    const { device, engine } = setup();
    const phases: string[] = [];
    engine.subscribe((v) => phases.push(v.phase));
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]);
    expect(phases).toEqual(['starting', 'ready', 'playing', 'listening', 'feedback']);
  });

  it('stop ends the session: summary shown, recognizer off, no more sounds', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]);
    await untilTone(device);
    engine.stop();
    expect(engine.getView()).toMatchObject({ phase: 'summary', answer: null });
    expect(device.recognizer.running).toBe(false);

    const count = device.audio.calls.length;
    await device.clock.advance(10_000);
    expect(device.audio.calls).toHaveLength(count);
  });
});

describe('session engine: session controls', () => {
  it('pausing mid-trial stops the sound, the recognizer and the mic, and nothing more plays', async () => {
    const { device, engine } = setup();
    engine.play();
    await untilTone(device);
    expect(device.mic.running).toBe(true);

    engine.pause();
    expect(engine.getView()).toMatchObject({ phase: 'paused', answer: null });
    expect(device.audio.playing).toBeNull();
    expect(device.recognizer.running).toBe(false);
    expect(device.mic.running).toBe(false);

    const count = device.audio.calls.length;
    await device.clock.advance(60_000);
    expect(device.audio.calls).toHaveLength(count);
  });

  it('the dropped character is not scored, and play after a pause resumes with "Ready…" then a new character', async () => {
    const { device, engine } = setup();
    engine.play();
    const first = await nextTrial(device);
    device.recognizer.emit(0, NATO[first]); // scored: 1/1
    await untilTone(device); // the second character is playing
    engine.pause();

    engine.play();
    expect(device.audio.prepareCount).toBe(2);
    expect(engine.getView()).toMatchObject({ phase: 'starting', answer: null });
    await device.clock.advance(0); // the devices report ready at once
    expect(device.recognizer.running).toBe(true);
    expect(device.mic.running).toBe(true);
    expect(engine.getView()).toMatchObject({ phase: 'ready', answer: null });
    const before = device.audio.calls.length;
    await device.clock.advance(999);
    expect(device.audio.calls).toHaveLength(before);
    await device.clock.advance(1);
    expect(engine.getView().phase).toBe('playing');
    expect(device.audio.playing?.kind).toBe('character');

    engine.stop();
    expect(engine.getView().summary).toMatchObject({ correct: 1, total: 1 });
  });

  it('speech heard while paused counts for nothing', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    engine.pause();
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView()).toMatchObject({ phase: 'paused', answer: null });
    expect(device.audio.calls.filter((c) => c.kind !== 'character')).toEqual([]);
  });

  it('the app going to the background pauses a running session', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    engine.appBackgrounded();
    expect(engine.getView().phase).toBe('paused');
    expect(device.recognizer.running).toBe(false);
    expect(device.mic.running).toBe(false);
    expect(device.wakeLock.held).toBe(false);
  });

  it('going to the background on Home or the summary changes nothing', () => {
    const { engine } = setup();
    engine.appBackgrounded();
    expect(engine.getView().phase).toBe('idle');
  });

  it('holds the wake lock while running, and releases it on pause, stop and end', async () => {
    const { device, engine } = setup({ sessionLengthMs: 60_000 });
    engine.play();
    await device.clock.advance(0);
    expect(device.wakeLock.held).toBe(true);
    engine.pause();
    await device.clock.advance(0);
    expect(device.wakeLock.held).toBe(false);
    engine.play();
    await device.clock.advance(0);
    expect(device.wakeLock.held).toBe(true);
    engine.stop();
    await device.clock.advance(0);
    expect(device.wakeLock.held).toBe(false);

    engine.closeSummary();
    engine.play();
    await untilSummary(device, engine);
    expect(device.wakeLock.held).toBe(false);
  });

  it('ends after the session length, finishing the current character first', async () => {
    const { device, engine } = setup({ sessionLengthMs: 60_000 });
    engine.play();
    // Answer each character at once until a trial is in progress when the clock passes 60 s.
    let index = 0;
    let ch = await nextTrial(device);
    while (device.clock.now() < 60_000) {
      device.recognizer.emit(index++, NATO[ch]);
      await device.audio.finish(); // the chime
      ch = await nextTrial(device);
    }
    expect(engine.getView().phase).toBe('listening');
    device.recognizer.emit(index, NATO[ch]);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { character: ch, correct: true } });
    await device.audio.finish(); // the chime
    expect(engine.getView().phase).toBe('summary');
    expect(device.recognizer.running).toBe(false);
    expect(device.mic.running).toBe(false);

    const count = device.audio.calls.length;
    await device.clock.advance(10_000);
    expect(device.audio.calls).toHaveLength(count);
  });

  it('the session clock does not count while paused', async () => {
    const { device, engine } = setup({ sessionLengthMs: 10_000 });
    engine.play();
    await device.clock.advance(5000); // into the first trial
    engine.pause();
    await device.clock.advance(10 * 60_000); // a long break
    engine.play();
    // About 5 s of session time is left: the next character after resume is not the last.
    await nextTrial(device);
    await device.clock.advance(3000);
    expect(engine.getView().phase).toBe('feedback');
    await device.audio.finish(); // spoken answer
    expect(engine.getView().phase).not.toBe('summary');

    // Keep going until it ends: total session time is about 10 s, not counting the break.
    const resumedAt = device.clock.now();
    await untilSummary(device, engine);
    expect(device.clock.now() - resumedAt).toBeLessThan(10_000);
  });

  it('the summary counts scored characters', async () => {
    const { device, engine } = setup();
    engine.play();
    const a = await nextTrial(device);
    device.recognizer.emit(0, NATO[a]); // correct
    const b = await nextTrial(device);
    device.recognizer.emit(1, NATO[otherLetter(b)]); // wrong
    const c = await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS); // timed out
    const dropped = await untilTone(device);
    engine.stop(); // the character in progress is dropped
    // The two misses are the weakest; the dropped character wasn't scored.
    const { weakest } = engine.getView().summary!;
    expect(weakest.slice(0, 2).sort()).toEqual([b, c].sort());
    if (![a, b, c].includes(dropped)) expect(weakest).not.toContain(dropped);

    expect(engine.getView()).toMatchObject({ phase: 'summary' });
    expect(engine.getView().summary).toEqual({ correct: 1, total: 3, medianTtrMs: null, percentInstant: null, weakest });
  });

  it('stop while paused shows the summary; the summary returns to Home, and Play starts afresh', async () => {
    const { device, engine } = setup();
    engine.play();
    const a = await nextTrial(device);
    device.recognizer.emit(0, NATO[a]);
    engine.pause();
    engine.stop();
    expect(engine.getView()).toMatchObject({ phase: 'summary', summary: { correct: 1, total: 1 } });

    engine.play(); // ignored on the summary
    expect(engine.getView().phase).toBe('summary');
    engine.closeSummary();
    expect(engine.getView()).toMatchObject({ phase: 'idle', summary: null });

    engine.play();
    const b = await nextTrial(device);
    device.recognizer.emit(1, NATO[b]);
    engine.stop();
    expect(engine.getView().summary).toMatchObject({ correct: 1, total: 1 }); // this session's only
  });
});

describe('session engine: devices-ready gate', () => {
  /** An engine on a device whose startup the test drives (mic prompt, calibration, recognizer started). */
  function setupManualStartup(settings?: Partial<EngineSettings>, options: Parameters<typeof createFakeDevice>[0] = {}) {
    const device = createFakeDevice({ manualStartup: true, ...options });
    const engine = createSessionEngine({ device, settings });
    return { device, engine };
  }

  it('until the mic is granted: "Starting…", recognizer not started, no tone, session clock still', async () => {
    const { device, engine } = setupManualStartup();
    engine.play();
    expect(device.audio.prepareCount).toBe(1);
    expect(engine.getView()).toMatchObject({ phase: 'starting', problem: null });
    expect(device.mic.prompting).toBe(true);
    expect(device.recognizer.startCount).toBe(0);

    await device.clock.advance(60_000); // a long look at the permission prompt
    expect(engine.getView().phase).toBe('starting');
    expect(device.recognizer.startCount).toBe(0);
    expect(device.audio.calls).toEqual([]);
  });

  it('once the mic is granted the recognizer starts; "Starting…" lasts until it has started and the mic has calibrated', async () => {
    for (const order of ['started first', 'calibrated first'] as const) {
      const { device, engine } = setupManualStartup();
      engine.play();
      await device.mic.grant();
      expect(device.recognizer.startCount).toBe(1);
      expect(engine.getView().phase).toBe('starting');

      if (order === 'started first') device.recognizer.emitStarted();
      else await device.mic.emitCalibrated();
      await device.clock.advance(5000);
      expect(engine.getView().phase).toBe('starting');
      expect(device.audio.calls).toEqual([]);

      if (order === 'started first') await device.mic.emitCalibrated();
      else device.recognizer.emitStarted();
      expect(engine.getView().phase).toBe('ready');
    }
  });

  /** Play (or resume) and get through the gate; returns when "Ready…" has just begun. */
  async function playUntilReadyPause(device: FakeDevice, engine: SessionEngine) {
    engine.play();
    await device.mic.grant();
    device.recognizer.emitStarted();
    await device.mic.emitCalibrated();
  }

  it('with both ready: "Ready…" for about a second, then the first trial; the session clock starts with "Ready…"', async () => {
    const { device, engine } = setupManualStartup({ sessionLengthMs: 3000 });
    engine.play();
    await device.clock.advance(20_000); // longer than the whole session, spent at the prompt
    await device.mic.grant();
    device.recognizer.emitStarted();
    await device.mic.emitCalibrated();
    expect(engine.getView().phase).toBe('ready');

    await device.clock.advance(999);
    expect(device.audio.calls).toEqual([]);
    await device.clock.advance(1);
    expect(device.audio.playing?.kind).toBe('character');
    expect(engine.getView().phase).toBe('playing');

    // The 3 s session isn't used up yet: the first trial is not the last.
    await device.audio.finish();
    await device.clock.advance(TIMEOUT_MS); // a timeout, ending at 4 s on the session clock
    expect(engine.getView().phase).toBe('feedback');
    while (device.audio.playing) await device.audio.finish();
    await device.clock.advance(800); // the miss's overturn window
    expect(engine.getView().phase).toBe('summary'); // ...and by then it is
  });

  it('a resume goes through "Starting…" again', async () => {
    const { device, engine } = setupManualStartup();
    await playUntilReadyPause(device, engine);
    await untilTone(device);
    engine.pause();

    engine.play();
    expect(device.audio.prepareCount).toBe(2);
    expect(engine.getView()).toMatchObject({ phase: 'starting', answer: null });
    expect(device.mic.prompting).toBe(true);
    expect(device.recognizer.running).toBe(false);
    await device.mic.grant();
    expect(device.recognizer.running).toBe(true);
    device.recognizer.emitStarted();
    expect(engine.getView().phase).toBe('starting');
    await device.mic.emitCalibrated();
    expect(engine.getView().phase).toBe('ready');
    const before = device.audio.calls.length;
    await device.clock.advance(999);
    expect(device.audio.calls).toHaveLength(before);
    await device.clock.advance(1);
    expect(engine.getView().phase).toBe('playing');
  });

  it('"Starting…" also waits for the spoken answers to load, which begins on Play', async () => {
    const { device, engine } = setupManualStartup({}, { manualSpokenAnswers: true });
    engine.play();
    expect(device.audio.loadCount).toBe(1);
    await device.mic.grant();
    device.recognizer.emitStarted();
    await device.mic.emitCalibrated();
    await device.clock.advance(5000);
    expect(engine.getView()).toMatchObject({ phase: 'starting', problem: null });
    expect(device.audio.calls).toEqual([]);

    await device.audio.finishLoading();
    expect(engine.getView().phase).toBe('ready');
    await device.clock.advance(1000);
    expect(device.audio.playing?.kind).toBe('character');
  });

  it('spoken answers that load before the devices are ready hold nothing up', async () => {
    const { device, engine } = setupManualStartup({}, { manualSpokenAnswers: true });
    engine.play();
    await device.audio.finishLoading();
    expect(engine.getView().phase).toBe('starting');
    await device.mic.grant();
    device.recognizer.emitStarted();
    await device.mic.emitCalibrated();
    expect(engine.getView().phase).toBe('ready');
  });

  it("spoken answers that fail to load: back to Home with the message, devices off, and no trial plays", async () => {
    const { device, engine } = setupManualStartup({}, { manualSpokenAnswers: true });
    engine.play();
    await device.mic.grant();
    device.recognizer.emitStarted();
    await device.mic.emitCalibrated();
    await device.audio.failLoading();
    expect(engine.getView()).toMatchObject({ phase: 'idle', problem: 'spoken-answers-unavailable', summary: null });
    expect(device.mic.running).toBe(false);
    expect(device.recognizer.running).toBe(false);
    expect(device.wakeLock.held).toBe(false);
    await device.clock.advance(10_000);
    expect(device.audio.calls).toEqual([]);

    // Play tries again.
    engine.play();
    expect(device.audio.loadCount).toBe(2);
    expect(engine.getView()).toMatchObject({ phase: 'starting', problem: null });
  });

  it('a load that fails after a pause is ignored, and Play loads them again', async () => {
    const { device, engine } = setupManualStartup({}, { manualSpokenAnswers: true });
    engine.play();
    engine.pause();
    await device.audio.failLoading();
    expect(engine.getView()).toMatchObject({ phase: 'paused', problem: null });

    engine.play();
    expect(device.audio.loadCount).toBe(2);
    await device.audio.finishLoading();
    await device.mic.grant();
    device.recognizer.emitStarted();
    await device.mic.emitCalibrated();
    expect(engine.getView().phase).toBe('ready');
  });

  it('a resume does not load the spoken answers again, and the gate does not wait for them', async () => {
    const { device, engine } = setupManualStartup({}, { manualSpokenAnswers: true });
    engine.play();
    await device.audio.finishLoading();
    await device.mic.grant();
    device.recognizer.emitStarted();
    await device.mic.emitCalibrated();
    await untilTone(device);
    engine.pause();

    await playUntilReadyPause(device, engine);
    expect(device.audio.loadCount).toBe(1);
    expect(engine.getView().phase).toBe('ready');
  });

  it('a pause while the spoken answers are loading, then the load finishing, changes nothing', async () => {
    const { device, engine } = setupManualStartup({}, { manualSpokenAnswers: true });
    engine.play();
    engine.pause();
    await device.audio.finishLoading();
    expect(engine.getView()).toMatchObject({ phase: 'paused', problem: null });
    await device.clock.advance(10_000);
    expect(device.audio.calls).toEqual([]);
  });

  it('a refused mic goes back to Home with the "microphone denied" message', async () => {
    const { device, engine } = setupManualStartup();
    engine.play();
    await device.mic.refuse();
    expect(engine.getView()).toMatchObject({ phase: 'idle', problem: 'mic-denied', summary: null });
    expect(device.recognizer.startCount).toBe(0);
    expect(device.wakeLock.held).toBe(false);
    await device.clock.advance(10_000);
    expect(device.audio.calls).toEqual([]);
  });

  it('a mic unavailable for another reason: the recognizer still starts, and the gate waits only for it', async () => {
    const { device, engine } = setupManualStartup();
    engine.play();
    await device.mic.fail();
    expect(device.recognizer.startCount).toBe(1);
    expect(engine.getView()).toMatchObject({ phase: 'starting', problem: null });
    device.recognizer.emitStarted();
    expect(engine.getView().phase).toBe('ready');
    await device.clock.advance(1000);
    expect(device.audio.playing?.kind).toBe('character');
  });

  it('pause during "Starting…": paused, nothing scored, devices off; Play goes through "Starting…" again', async () => {
    const { device, engine } = setupManualStartup();
    engine.play();
    await device.mic.grant();
    engine.pause();
    expect(engine.getView()).toMatchObject({ phase: 'paused', answer: null });
    expect(device.recognizer.running).toBe(false);
    expect(device.mic.running).toBe(false);
    expect(device.wakeLock.held).toBe(false);

    // The devices reporting in late changes nothing.
    device.recognizer.emitStarted();
    await device.mic.emitCalibrated();
    await device.clock.advance(10_000);
    expect(engine.getView().phase).toBe('paused');
    expect(device.audio.calls).toEqual([]);

    await playUntilReadyPause(device, engine);
    expect(engine.getView().phase).toBe('ready');
  });

  it('pause while the mic prompt is still showing, then the prompt being answered, changes nothing', async () => {
    const { device, engine } = setupManualStartup();
    engine.play();
    engine.pause();
    expect(engine.getView().phase).toBe('paused');
    expect(device.mic.prompting).toBe(false); // forgotten: a late grant can't start the recognizer
    expect(device.recognizer.startCount).toBe(0);
  });

  it('going to the background during "Starting…" pauses, with nothing scored and the devices off', async () => {
    const { device, engine } = setupManualStartup();
    engine.play();
    await device.mic.grant();
    engine.appBackgrounded();
    expect(engine.getView()).toMatchObject({ phase: 'paused', answer: null });
    expect(device.mic.running).toBe(false);
    expect(device.recognizer.running).toBe(false);
    expect(device.wakeLock.held).toBe(false);
    engine.stop();
    expect(engine.getView()).toMatchObject({ phase: 'idle', summary: null }); // nothing was scored
  });

  it('stop when paused by a problem before any trial was scored goes back to Home without the message', async () => {
    const { device, engine } = setupManualStartup();
    await playUntilReadyPause(device, engine);
    await nextTrial(device);
    for (let i = 0; i < 3; i++) device.recognizer.emitEnded();
    expect(engine.getView()).toMatchObject({ phase: 'paused', problem: 'recognizer-stopped' });
    engine.stop();
    expect(engine.getView()).toMatchObject({ phase: 'idle', problem: null, summary: null });
  });

  it('stop with no trial scored goes back to Home, with no summary', async () => {
    const stops = {
      'during "Starting…"': async (device: FakeDevice, engine: SessionEngine) => {
        engine.play();
        await device.mic.grant();
      },
      'during "Ready…"': playUntilReadyPause,
      'paused before the first trial': async (device: FakeDevice, engine: SessionEngine) => {
        await playUntilReadyPause(device, engine);
        await untilTone(device);
        engine.pause();
      },
      'during the first trial': async (device: FakeDevice, engine: SessionEngine) => {
        await playUntilReadyPause(device, engine);
        await nextTrial(device);
      },
    };
    for (const [when, before] of Object.entries(stops)) {
      const { device, engine } = setupManualStartup();
      await before(device, engine);
      engine.stop();
      expect(engine.getView(), when).toMatchObject({ phase: 'idle', summary: null, problem: null });
      expect(device.recognizer.running, when).toBe(false);
      expect(device.mic.running, when).toBe(false);
      await device.clock.advance(10_000);
      expect(device.audio.playing, when).toBeNull();

      await playUntilReadyPause(device, engine); // Play starts afresh
      expect(engine.getView().phase, when).toBe('ready');
    }
  });

  it('stop after a scored trial shows the summary, from "Starting…" after a resume too', async () => {
    const { device, engine } = setupManualStartup();
    await playUntilReadyPause(device, engine);
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]);
    engine.pause();
    engine.play();
    expect(engine.getView().phase).toBe('starting');
    engine.stop();
    expect(engine.getView()).toMatchObject({ phase: 'summary', summary: { correct: 1, total: 1 } });
  });
});

describe('session engine: voice-onset timing', () => {
  it('an onset with no word naming a character is a miss when the grace period ends', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(1500);
    device.mic.emitOnset(); // a cough at 1.5 s
    device.recognizer.emit(0, 'banana');

    await device.clock.advance(2499); // 2.5 s grace from the onset: still waiting at 3.999 s
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });

    await device.clock.advance(1);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { character: ch, correct: false } });
    expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch, natoWords: false });
  });

  it('a cough early in the window does not cut the time limit short', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(200);
    device.mic.emitOnset(); // a cough, no word: its grace period would end before the limit
    await device.clock.advance(1799); // just inside the 2 s limit
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: true });
  });

  it('a later onset replaces a cough: the answer is timed from it and gets its own grace period', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(500);
    device.mic.emitOnset(); // cough
    await device.clock.advance(1000);
    device.mic.emitOnset(); // the answer, at 1.5 s
    await device.clock.advance(2400); // 3.9 s: past the limit and the cough's grace, within the answer's
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: true, ttrMs: 1500 });
  });

  it('an onset after the limit does not replace an earlier one', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(1900);
    device.mic.emitOnset();
    await device.clock.advance(300);
    device.mic.emitOnset(); // after the limit: ignored
    await device.clock.advance(2199); // 2.5 s after the first onset
    expect(engine.getView().phase).toBe('listening');
    await device.clock.advance(1);
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: false });
  });

  it('an onset after the limit is a miss, even if the word follows', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(3200);
    device.mic.emitOnset();
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: false, ttrMs: null });
    expect(device.audio.calls.filter((c) => c.kind === 'chime')).toEqual([]);
  });

  it('an onset within the limit with the word arriving after the limit, within the grace period, is correct', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(1800);
    device.mic.emitOnset();
    await device.clock.advance(1900); // 3.7 s after the tone, 1.9 s after the onset
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });

    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { character: ch, correct: true } });
    expect(device.audio.playing).toEqual({ kind: 'chime' });
  });

  it('records the TTR from the tone ending to voice onset, not to recognition', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(850);
    device.mic.emitOnset();
    await device.clock.advance(800);
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: true, ttrMs: 850 });
  });

  it('without a detected onset, a word within the limit still counts, timed by recognition, with no TTR', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(1200);
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toEqual({ character: ch, correct: true, ttrMs: null });
  });

  it('play starts the mic level meter straight away; stop turns it off', async () => {
    const { device, engine } = setup();
    engine.play();
    expect(device.mic.running).toBe(true);
    await untilTone(device);
    engine.stop();
    expect(device.mic.running).toBe(false);
  });

  it('asks the mic to watch for onset from the moment each tone ends', async () => {
    const { device, engine } = setup();
    engine.play();
    await untilTone(device);
    expect(device.mic.watchingFrom).toBeNull();
    await device.clock.advance(70);
    await device.audio.finish();
    expect(device.mic.watchingFrom).toBe(device.clock.now());
  });

  it('keeps drilling, timed by recognition, if the mic cannot start', async () => {
    const device = createFakeDevice({ micFails: true });
    const engine = createSessionEngine({ device });
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(900);
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toEqual({ character: ch, correct: true, ttrMs: null });
  });
});

describe('session engine: recognizer resilience', () => {
  it('a recognizer that ends on its own restarts quietly, and the trial continues', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await untilTone(device);
    // Before the tone ended, the old recognizer session already held these words at index 0.
    device.recognizer.emit(0, NATO[ch], { final: true });
    await device.audio.finish();
    const before = device.audio.calls.length;

    device.recognizer.emitEnded();
    expect(device.recognizer.running).toBe(true);
    expect(device.recognizer.startCount).toBe(2);
    expect(engine.getView()).toMatchObject({ phase: 'listening', problem: null });
    expect(device.audio.calls).toHaveLength(before);

    // The new recognizer session numbers its results from 0 again: the same words are new speech.
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { character: ch, correct: true } });
  });

  it('3 failures in a row pause the session with a message; play clears it and starts again', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);

    device.recognizer.emitError({ kind: 'other', message: 'network' });
    device.recognizer.emitEnded();
    device.recognizer.emitEnded();
    expect(engine.getView()).toMatchObject({ phase: 'listening', problem: null });
    device.recognizer.emitError({ kind: 'other', message: 'network' });
    device.recognizer.emitEnded();

    expect(engine.getView()).toMatchObject({ phase: 'paused', problem: 'recognizer-stopped', answer: null });
    expect(device.recognizer.running).toBe(false);
    expect(device.mic.running).toBe(false);
    const count = device.audio.calls.length;
    await device.clock.advance(60_000);
    expect(device.audio.calls).toHaveLength(count);

    engine.play();
    expect(engine.getView()).toMatchObject({ phase: 'starting', problem: null });
    await device.clock.advance(0);
    expect(engine.getView()).toMatchObject({ phase: 'ready', problem: null });
    expect(device.recognizer.running).toBe(true);
  });

  it('a result from the recognizer resets the failure count', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    device.recognizer.emitEnded();
    device.recognizer.emitEnded();
    device.recognizer.emit(0, 'um');
    device.recognizer.emitEnded();
    device.recognizer.emitEnded();
    expect(engine.getView()).toMatchObject({ phase: 'listening', problem: null });
    expect(device.recognizer.running).toBe(true);
    device.recognizer.emitEnded();
    expect(engine.getView()).toMatchObject({ phase: 'paused', problem: 'recognizer-stopped' });
  });

  it('a recognizer that stops after listening for a while (routine on Android) never pauses the session', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    for (let i = 0; i < 6; i++) {
      await device.clock.advance(6000);
      if (i % 2) device.recognizer.emitError({ kind: 'no-speech' });
      device.recognizer.emitEnded();
      expect(engine.getView().problem).toBeNull();
      expect(device.recognizer.running).toBe(true);
    }
    expect(engine.getView().phase).not.toBe('paused');
  });

  it('a stop after a normal stretch of listening breaks a run of failures', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    device.recognizer.emitEnded();
    device.recognizer.emitEnded();
    await device.clock.advance(6000);
    device.recognizer.emitEnded(); // routine
    device.recognizer.emitEnded();
    device.recognizer.emitEnded();
    expect(engine.getView().problem).toBeNull();
    device.recognizer.emitEnded();
    expect(engine.getView()).toMatchObject({ phase: 'paused', problem: 'recognizer-stopped' });
  });

  it('errors count as failures however long the recognizer ran first', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    for (let i = 0; i < 3; i++) {
      expect(engine.getView().problem).toBeNull();
      await device.clock.advance(6000);
      device.recognizer.emitError({ kind: 'other', message: 'network' });
      device.recognizer.emitEnded();
    }
    expect(engine.getView()).toMatchObject({ phase: 'paused', problem: 'recognizer-stopped' });
  });

  it('pausing resets the failure count', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    device.recognizer.emitEnded();
    device.recognizer.emitEnded();
    engine.pause();
    engine.play();
    await device.clock.advance(0);
    device.recognizer.emitEnded();
    device.recognizer.emitEnded();
    expect(engine.getView()).toMatchObject({ phase: 'ready', problem: null });
  });
});

describe('session engine: setup errors', () => {
  it('without speech recognition, play does not start: Home shows the message', async () => {
    const device = createFakeDevice({ recognizerFails: { kind: 'unavailable' } });
    const engine = createSessionEngine({ device });
    engine.play();
    await device.clock.advance(0); // the recognizer starts once the mic is open
    expect(engine.getView()).toMatchObject({ phase: 'idle', problem: 'speech-unavailable' });
    expect(device.mic.running).toBe(false);
    await device.clock.advance(10_000);
    expect(device.audio.calls).toEqual([]);
    expect(device.wakeLock.held).toBe(false);
  });

  it('a refused permission reported by the recognizer after starting goes back to Home with the message', async () => {
    const { device, engine } = setup();
    engine.play();
    await device.clock.advance(300); // the permission prompt
    device.recognizer.emitError({ kind: 'not-allowed' });
    expect(engine.getView()).toMatchObject({ phase: 'idle', problem: 'mic-denied', summary: null });
    expect(device.recognizer.running).toBe(false);
    expect(device.mic.running).toBe(false);
    await device.clock.advance(10_000);
    expect(device.audio.calls).toEqual([]);

    engine.play();
    expect(engine.getView()).toMatchObject({ phase: 'starting', problem: null });
  });

  it('a refusal after answers have been scored pauses, keeping the score', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]);
    device.recognizer.emitError({ kind: 'not-allowed' });
    expect(engine.getView()).toMatchObject({ phase: 'paused', problem: 'mic-denied' });
    engine.stop();
    expect(engine.getView().summary).toMatchObject({ correct: 1, total: 1 });
  });

  it('a refused microphone goes back to Home with the message', async () => {
    const device = createFakeDevice({ micFails: 'not-allowed' });
    const engine = createSessionEngine({ device });
    engine.play();
    await device.clock.advance(0);
    expect(engine.getView()).toMatchObject({ phase: 'idle', problem: 'mic-denied' });
    expect(device.recognizer.running).toBe(false);
    await device.clock.advance(10_000);
    expect(device.audio.calls).toEqual([]);
  });
});
describe('session engine: fixed answer limit', () => {
  it('an onset at 1.9 s followed by a matching word is correct', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(1900);
    device.mic.emitOnset();
    await device.clock.advance(1000);
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toEqual({ character: ch, correct: true, ttrMs: 1900 });
  });

  it('an onset at 2.1 s is a miss, even if the matching word follows', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(2100);
    device.mic.emitOnset();
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toEqual({ character: ch, correct: false, ttrMs: null });
  });

  it('an onset just inside 2 s counts even when the mic reports it after 2 s', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    const toneEnd = device.clock.now();
    await device.clock.advance(2240);
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
    device.mic.emitOnset(toneEnd + 1990); // 250 ms of input delay, already taken off
    await device.clock.advance(800);
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toEqual({ character: ch, correct: true, ttrMs: 1990 });
  });

  it('without a detected onset, a word after 2 s does not count', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(2100);
    device.recognizer.emit(0, NATO[ch]);
    await device.clock.advance(200);
    expect(engine.getView().answer).toEqual({ character: ch, correct: false, ttrMs: null });
  });

  it('with no speech, the trial times out once an onset at 2 s would have been reported, and the spoken answer plays', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS - 1);
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
    await device.clock.advance(1);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { character: ch, correct: false } });
    expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch, natoWords: false });
  });

  it('the limit and the sweep are 2 s on every trial, whatever the earlier answers were', async () => {
    const { device, engine } = setup({ sessionLengthMs: 3_600_000 });
    engine.play();
    for (let i = 0; i < 12; i++) {
      const ch = await nextTrial(device);
      expect(engine.getView().timerBar).toMatchObject({ durationMs: ANSWER_LIMIT_MS });
      if (i < 6) {
        await device.clock.advance(TIMEOUT_MS); // six misses in a row
      } else {
        // ...then quick correct answers: an onset just inside 2 s still counts.
        await device.clock.advance(i === 11 ? 1990 : 300);
        device.mic.emitOnset();
        device.recognizer.emit(i, NATO[ch]);
        expect(engine.getView().answer).toMatchObject({ character: ch, correct: true });
      }
    }
    expect(ANSWER_LIMIT_MS).toBe(2000);
  });

  it('a correct answer timed by onset saves its TTR and when it happened', async () => {
    const device = createFakeDevice({ wallClockStartMs: 1_700_000_000_000 });
    const engine = createSessionEngine({ device });
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(700);
    device.mic.emitOnset();
    await device.clock.advance(800);
    device.recognizer.emit(0, NATO[ch]);
    const at = device.clock.wallMs();
    expect(savedOutcomes(device, ch)).toEqual([{ correct: true, ttrMs: 700, atMs: at }]);
  });

  it('a correct answer timed by recognition saves no TTR but still counts as correct', async () => {
    const device = createFakeDevice({ micFails: true });
    const engine = createSessionEngine({ device });
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(900);
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView().answer).toEqual({ character: ch, correct: true, ttrMs: null });
    expect(savedOutcomes(device, ch)).toEqual([{ correct: true, ttrMs: null, atMs: device.clock.wallMs() }]);
  });

  it('a miss saves no TTR', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS);
    expect(savedOutcomes(device, ch)).toEqual([{ correct: false, ttrMs: null, atMs: device.clock.wallMs() }]);
  });
});

/** The outcomes saved for `ch`, oldest first. */
const savedOutcomes = (device: FakeDevice, ch: string) =>
  (device.storage.doc as { stats: Record<string, { recent: unknown[] }> }).stats[ch].recent;

describe('session engine: confusions', () => {
  it('a wrong answer saves the character said', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[otherLetter(ch)]);
    expect(savedOutcomes(device, ch)).toEqual([
      { correct: false, ttrMs: null, said: otherLetter(ch), atMs: device.clock.wallMs() },
    ]);
  });

  it('the progress service reports (played → said) pairs with counts, most frequent first', () => {
    const miss = (said?: string) => ({ correct: false, ttrMs: null, ...(said && { said }), atMs: 1 });
    const hit = { correct: true, ttrMs: 400, atMs: 1 };
    const progress = savedProgress({
      version: 3,
      stats: {
        V: { recent: [miss('Z'), hit, miss('Z'), miss('B'), miss('Z'), miss()] },
        L: { recent: [miss('H'), miss('H'), hit] },
        E: { recent: [hit, miss()] },
      },
    });
    expect(progress.confusions()).toEqual([
      { played: 'V', said: 'Z', count: 3 },
      { played: 'L', said: 'H', count: 2 },
      { played: 'V', said: 'B', count: 1 },
    ]);
  });

  it('the Confusions report is empty with no wrong answers, and counts wrong answers from drills', async () => {
    const { device, engine, progress } = setup();
    expect(progress.confusions()).toEqual([]);
    engine.play();
    await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS); // a timeout: no confusion
    expect(progress.confusions()).toEqual([]);
    await device.audio.finish();
    await device.clock.advance(1000);
    const next = await nextTrial(device);
    device.recognizer.emit(0, NATO[otherLetter(next)]);
    expect(progress.confusions()).toEqual([{ played: next, said: otherLetter(next), count: 1 }]);
  });

  it('a timeout, and an onset with no word naming a character, save no character said', async () => {
    const timeout = setup();
    timeout.engine.play();
    const timedOut = await nextTrial(timeout.device);
    await timeout.device.clock.advance(TIMEOUT_MS);
    expect(savedOutcomes(timeout.device, timedOut)).toEqual([
      { correct: false, ttrMs: null, atMs: timeout.device.clock.wallMs() },
    ]);

    const cough = setup();
    cough.engine.play();
    const coughed = await nextTrial(cough.device);
    await cough.device.clock.advance(500);
    cough.device.mic.emitOnset();
    cough.device.recognizer.emit(0, 'banana');
    await cough.device.clock.advance(2500); // the grace period ends
    expect(savedOutcomes(cough.device, coughed)).toEqual([
      { correct: false, ttrMs: null, atMs: cough.device.clock.wallMs() },
    ]);
  });

  it('a Correction clears the character said: the button, or saying "right"', async () => {
    for (const correct of ['button', 'voice'] as const) {
      const { device, engine } = setup();
      engine.play();
      const ch = await nextTrial(device);
      device.recognizer.emit(0, NATO[otherLetter(ch)]);
      const missedAt = device.clock.wallMs();
      if (correct === 'button') engine.iWasRight();
      else {
        await device.audio.finish();
        device.recognizer.emit(1, 'right');
      }
      expect(savedOutcomes(device, ch)).toEqual([{ correct: true, ttrMs: null, atMs: missedAt }]);
    }
  });
});

describe('session engine: saved state', () => {
  it('saves one document with schema version 3 after each trial, with no time limit in it', async () => {
    const { device, engine } = setup();
    expect(device.storage.doc).toBeNull();
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]);
    expect(device.storage.doc).toMatchObject({ version: 3 });
    expect(device.storage.doc).not.toHaveProperty('timeLimitMs');
  });

  it('keeps the rest of the saved document when it saves a trial', async () => {
    const saved = {
      version: 3,
      settings: { wpm: 25, toneHz: 700, sessionMinutes: 10, lessons: ['BC1.1', 'BC2.2'] },
      stats: { K: { recent: [{ correct: true, ttrMs: 800, atMs: 5 }] } },
      iWasRightLog: [{ heard: 'sticks', character: '6', atMs: 1234 }],
      sessions: [{ startMs: 1, trials: 4, correct: 3, medianTtrMs: 800, percentInstant: 25, lessons: ['BC1.1'], wpm: 25 }],
      aliases: { added: { '6': ['sicks'] }, removed: { '5': ['ice'] } },
    };
    const device = createFakeDevice({ saved });
    const engine = createSessionEngine({ device });
    engine.play();
    await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS); // miss
    const missed = device.audio.lastCharacter!;
    const atMs = device.clock.wallMs();
    const before = missed === 'K' ? saved.stats.K.recent : [];
    expect(device.storage.doc).toEqual({
      ...saved,
      settings: { ...saved.settings, natoWords: false }, // saved before there was a choice
      stats: { ...saved.stats, [missed]: { recent: [...before, { correct: false, ttrMs: null, atMs }] } },
    });
  });

  it('ignores a document saved by the old version: default settings (BC1.1 only), empty stats', async () => {
    const old = {
      version: 1,
      settings: { wpm: 25, toneHz: 650, sessionMinutes: 10, groups: ['numbers'] },
      timeLimitMs: 2000,
      stats: { K: { recent: [{ correct: true, responseMs: 800, timeLimitMs: 2000 }] } },
      iWasRightLog: [{ heard: 'sticks', character: '6', atMs: 1234 }],
      aliases: { added: { '6': ['sicks'] }, removed: {} },
    };
    const progress = savedProgress(old);
    expect(progress.getSettings()).toEqual({ wpm: 30, toneHz: 700, sessionMinutes: 5, lessons: ['BC1.1'], natoWords: false });
    expect(progress.characterStats().every((s) => !s.tried)).toBe(true);
    expect(progress.activeAliases()['6'] ?? []).not.toContain('sicks');

    const device = createFakeDevice({ saved: old });
    const engine = createSessionEngine({ device });
    engine.play();
    const ch = await nextTrial(device);
    expect('REA').toContain(ch);
    device.recognizer.emit(0, NATO[ch]);
    expect(device.storage.doc).toMatchObject({ version: 3, iWasRightLog: [], settings: { wpm: 30, lessons: ['BC1.1'] } });
  });

  it('a version-2 document keeps settings, alias changes and the "I was right" log, and drops stats and session summaries', async () => {
    const old = {
      version: 2,
      settings: { wpm: 25, toneHz: 650, sessionMinutes: 10, lessons: ['BC2.6'] },
      stats: { '6': { recent: [{ correct: true, ttrMs: 800, atMs: 5 }] } },
      iWasRightLog: [{ heard: 'sticks', character: '6', atMs: 1234 }],
      sessions: [{ startMs: 1, trials: 4, correct: 3, medianTtrMs: 800, percentInstant: 25, lessons: ['BC1.1'], wpm: 25 }],
      aliases: { added: { '6': ['sicks'] }, removed: { '5': ['ice'] } },
    };
    const device = createFakeDevice({ saved: old });
    const { engine, progress } = createCore({ device });
    expect(progress.getSettings()).toEqual({ ...old.settings, natoWords: false });
    expect(progress.activeAliases()['6']).toContain('sicks');
    expect(progress.characterStats().every((s) => !s.tried)).toBe(true);
    expect(progress.sessionSummaries()).toEqual([]);

    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, ch);
    expect(device.storage.doc).toEqual({
      ...old,
      version: 3,
      settings: { ...old.settings, natoWords: false },
      stats: { [ch]: { recent: [{ correct: true, ttrMs: null, atMs: device.clock.wallMs() }] } },
      sessions: [],
    });
  });

  it.each([
    ['nothing saved', null],
    ['not an object', 'garbage'],
    ['an unknown schema version', { version: 99 }],
  ])('starts from the defaults when the saved document has %s', (_, saved) => {
    const progress = savedProgress(saved);
    expect(progress.getSettings()).toEqual({ wpm: 30, toneHz: 700, sessionMinutes: 5, lessons: ['BC1.1'], natoWords: false });
    expect(progress.characterStats().every((s) => !s.tried)).toBe(true);
  });

  it('reads a version-3 document forgivingly: a bad section falls back to its defaults', () => {
    const progress = savedProgress({
      version: 3,
      settings: 'loud',
      stats: { K: { recent: [{ correct: true, ttrMs: 800, atMs: 1 }, { correct: 'yes' }] } },
    });
    expect(progress.getSettings()).toEqual({ wpm: 30, toneHz: 700, sessionMinutes: 5, lessons: ['BC1.1'], natoWords: false });
    expect(progress.characterStats().find((s) => s.character === 'K')).toMatchObject({ tried: true, accuracy: 1 });
  });

  it('keeps drilling if storage cannot be read or written', async () => {
    const device = createFakeDevice();
    const broken = {
      ...device,
      storage: {
        load: () => {
          throw new Error('unreadable');
        },
        save: () => {
          throw new Error('quota exceeded');
        },
      },
    };
    const engine = createSessionEngine({ device: broken });
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { correct: true } });
  });
});

describe('session engine: scheduler', () => {
  it.each([1, 2, 3])('never plays the same character twice in a row (seed %i)', async (seed) => {
    const { device, engine } = setup({ lessons: ['BC2.4'], sessionLengthMs: 3_600_000 }, seed);
    engine.play();
    let previous = '';
    for (let i = 0; i < 80; i++) {
      const ch = await nextTrial(device);
      expect(ch).not.toBe(previous);
      previous = ch;
      if (i % 3 === 0) await device.clock.advance(TIMEOUT_MS); // miss
      else device.recognizer.emit(i, ch);
    }
  });

  it.each([1, 2, 3])('brings a missed character back within 3 to 5 trials (seed %i)', async (seed) => {
    const { device, engine } = setup({ sessionLengthMs: 3_600_000 }, seed);
    engine.play();
    const played: string[] = [];
    const missedAt: number[] = [];
    for (let i = 0; i < 60; i++) {
      const ch = await nextTrial(device);
      played.push(ch);
      if (i % 4 === 0) {
        missedAt.push(i);
        await device.clock.advance(TIMEOUT_MS);
      } else {
        device.recognizer.emit(i, NATO[ch]);
      }
    }
    for (const at of missedAt.filter((at) => at + 5 < played.length)) {
      expect(played.slice(at + 1, at + 6), `${played[at]} missed at trial ${at}`).toContain(played[at]);
    }
  });

  it.each([1, 2, 3, 4, 5])('a missed character whose return is dropped by Pause still comes back (seed %i)', async (seed) => {
    const { device, engine } = setup({ sessionLengthMs: 3_600_000 }, seed);
    engine.play();
    const missed = await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS); // miss: booked to come back
    let i = 0;
    for (;; i++) {
      const ch = await untilTone(device);
      if (ch === missed) break;
      expect(i, `${missed} came back`).toBeLessThan(5);
      await device.audio.finish();
      device.recognizer.emit(i, NATO[ch]);
    }
    engine.pause(); // its return is dropped unscored
    engine.play();
    // Still within 3–5 trials of the miss (or straight after the dropped one, never back to back).
    const next: string[] = [];
    for (let j = 0; j < 3; j++) {
      const ch = await nextTrial(device);
      next.push(ch);
      if (ch === missed) break;
      device.recognizer.emit(100 + j, NATO[ch]);
    }
    expect(next).toContain(missed);
  });

  /** Run `trials` trials, answering each as `answer(ch)` says; returns how often each character played. */
  async function drill(
    device: FakeDevice,
    trials: number,
    answer: (ch: string) => 'fast' | 'slow' | 'wrong',
    say: (ch: string) => string = (ch) => ch,
  ): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (let i = 0; i < trials; i++) {
      const ch = await nextTrial(device);
      counts[ch] = (counts[ch] ?? 0) + 1;
      const how = answer(ch);
      if (how === 'wrong') {
        await device.clock.advance(TIMEOUT_MS);
        continue;
      }
      const delay = how === 'fast' ? ANSWER_LIMIT_MS * 0.1 : ANSWER_LIMIT_MS * 0.95;
      await device.clock.advance(delay);
      device.mic.emitOnset();
      device.recognizer.emit(i, say(ch));
    }
    return counts;
  }

  it('plays characters answered slowly more often than ones answered quickly', async () => {
    const { device, engine } = setup({ lessons: ['BC1.1', 'BC1.2'], sessionLengthMs: 3_600_000 });
    engine.play();
    const slow = 'REA';
    const counts = await drill(device, 150, (ch) => (slow.includes(ch) ? 'slow' : 'fast'));
    const total = (chars: string) => [...chars].reduce((n, ch) => n + (counts[ch] ?? 0), 0);
    expect(total(slow)).toBeGreaterThan(total('TIN') * 1.5);
  });

  it('keeps giving strong characters a chance', async () => {
    const { device, engine } = setup({ lessons: ['BC1.1', 'BC1.2', 'BC1.3'], sessionLengthMs: 3_600_000 });
    engine.play();
    const counts = await drill(device, 150, (ch) => (ch === 'R' ? 'wrong' : 'fast'));
    expect(Object.keys(counts).sort().join('')).toBe('AEGINPRST');
    for (const ch of 'EATINPSG') expect(counts.R).toBeGreaterThan(counts[ch]);
  });

  const DAY_MS = 24 * 60 * 60 * 1000;
  const NOW = 1_000 * DAY_MS;
  /** `n` instant correct answers, last heard `agoMs` before NOW. */
  const instant = (n: number, agoMs = 0) => Array.from({ length: n }, () => ({ correct: true, ttrMs: 400, atMs: NOW - agoMs }));
  /** The app over saved stats, with BC1.1 to BC1.4 on (R E A T I N P S G L C D) and the wall clock at NOW. */
  function setupLetters(stats: Record<string, unknown>, seed: number) {
    const device = createFakeDevice({ seed, saved: { version: 3, stats }, wallClockStartMs: NOW });
    const { engine } = createCore({ device, settings: { lessons: ['BC1.1', 'BC1.2', 'BC1.3', 'BC1.4'], sessionLengthMs: 3_600_000 } });
    return { device, engine };
  }

  it.each([1, 2, 3])('plays untried characters first (seed %i)', async (seed) => {
    const strong = 'REATIN';
    const { device, engine } = setupLetters(Object.fromEntries([...strong].map((ch) => [ch, { recent: instant(10) }])), seed);
    engine.play();
    const counts = await drill(device, 20, () => 'fast');
    const total = (chars: string) => [...chars].reduce((n, ch) => n + (counts[ch] ?? 0), 0);
    expect(total('PSGLCD')).toBeGreaterThan(total(strong) * 2);
  });

  it.each([1, 2, 3])('plays characters left aside for weeks more often (seed %i)', async (seed) => {
    const faded = 'REATIN';
    const stats = Object.fromEntries([...'REATINPSGLCD'].map((ch) => [ch, { recent: instant(10, faded.includes(ch) ? 28 * DAY_MS : 0) }]));
    const { device, engine } = setupLetters(stats, seed);
    engine.play();
    const counts = await drill(device, 8, () => 'fast'); // one trial each restores them, so look early
    const total = (chars: string) => [...chars].reduce((n, ch) => n + (counts[ch] ?? 0), 0);
    expect(total(faded)).toBeGreaterThan(total('PSGLCD') * 1.5);
  });
});

describe('session engine: character stats', () => {
  it('lists every character, untried until it has been scored', () => {
    const { progress } = setup();
    const stats = progress.characterStats();
    expect(stats.map((s) => s.character).join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,/?<AR><SK><BT><BK>');
    for (const s of stats) expect(s).toMatchObject({ tried: false, strength: 0, accuracy: null, medianTtrMs: null });
  });

  it('records accuracy and median TTR per character, and they survive a new engine', async () => {
    const { device, engine, progress } = setup({ lessons: ['BC2.7'], sessionLengthMs: 3_600_000 });
    engine.play();
    await trialFor(device, '/');
    await device.clock.advance(600);
    device.mic.emitOnset();
    device.recognizer.emit(0, 'slash'); // correct in 600 ms
    await trialFor(device, '/');
    await device.clock.advance(1000);
    device.mic.emitOnset();
    device.recognizer.emit(1, 'slash'); // correct in 1000 ms
    await trialFor(device, '/');
    device.recognizer.emit(2, 'comma'); // wrong
    await trialFor(device, '/');
    await device.clock.advance(TIMEOUT_MS); // timed out

    const slash = (e: { characterStats(): { character: string }[] }) => e.characterStats().find((s) => s.character === '/');
    expect(slash(progress)).toMatchObject({ tried: true, accuracy: 0.5, medianTtrMs: 800 });

    const reloaded = savedProgress(device.storage.doc);
    expect(slash(reloaded)).toMatchObject({ tried: true, accuracy: 0.5, medianTtrMs: 800 });
  });
});

describe('progress: strength on the TTR scale', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const NOW = 1_000 * DAY_MS;
  /** A saved outcome scored `ago` ms before NOW. */
  const hit = (ttrMs: number | null, ago = 0) => ({ correct: true, ttrMs, atMs: NOW - ago });
  const miss = (ago = 0) => ({ correct: false, ttrMs: null, atMs: NOW - ago });

  /** The app over saved outcomes for K, with the wall clock at NOW. */
  function withK(recent: unknown[]) {
    const device = createFakeDevice({ saved: { version: 3, stats: { K: { recent } } }, wallClockStartMs: NOW });
    const { progress } = createCore({ device });
    const strengthOf = (ch = 'K') => progress.characterStats().find((s) => s.character === ch)!.strength;
    return { device, progress, strengthOf };
  }

  it("an untried character's strength is 0", () => {
    expect(withK([]).strengthOf('Q')).toBe(0);
  });

  it('is scaled down while there are fewer than 5 trials', () => {
    expect(withK([hit(400), hit(400), hit(400)]).strengthOf()).toBeCloseTo(0.6);
  });

  it('all correct with a median TTR at or under 900 ms gives 1', () => {
    expect(withK([hit(300), hit(900), hit(900), hit(1500), hit(850)]).strengthOf()).toBeCloseTo(1);
  });

  it('a median TTR at 2 s or more gives 0', () => {
    expect(withK([hit(2000), hit(2000), hit(2100), hit(500), hit(2000)]).strengthOf()).toBe(0);
  });

  it('is on a log scale between 900 ms and 2 s', () => {
    // ln(2000 / 1342) / ln(2000 / 900) ≈ 0.5
    expect(withK(Array.from({ length: 5 }, () => hit(1342))).strengthOf()).toBeCloseTo(0.5, 2);
  });

  it('is accuracy × speed over the last 10 trials only', () => {
    // Old misses beyond the last 10 don't count; 8 of the last 10 correct, all instant.
    const recent = [miss(), miss(), miss(), miss(), miss(), hit(400), hit(400), hit(400), miss(), hit(400), hit(400), hit(400), miss(), hit(400), hit(400)];
    expect(withK(recent).strengthOf()).toBeCloseTo(0.8);
  });

  it('one slow answer among 10 quick ones barely changes it', () => {
    const quick = Array.from({ length: 10 }, () => hit(450));
    const before = withK(quick).strengthOf();
    const after = withK([...quick, hit(1900)]).strengthOf();
    expect(before).toBeCloseTo(1);
    expect(after).toBeGreaterThan(0.95);
  });

  it('correct answers without a TTR count for accuracy only', () => {
    // No TTR at all: accuracy alone.
    expect(withK([hit(null), hit(null), hit(null), hit(null), miss()]).strengthOf()).toBeCloseTo(0.8);
    // Untimed answers don't pull the median TTR either way.
    expect(withK([hit(null), hit(null), hit(null), hit(500), hit(600)]).strengthOf()).toBeCloseTo(1);
  });

  it('halves for every 7 days since the character was last heard', async () => {
    const { device, strengthOf } = withK(Array.from({ length: 5 }, () => hit(400)));
    expect(strengthOf()).toBeCloseTo(1);
    await device.clock.advance(7 * DAY_MS);
    expect(strengthOf()).toBeCloseTo(0.5);
    await device.clock.advance(7 * DAY_MS);
    expect(strengthOf()).toBeCloseTo(0.25);
  });

  it('gives the median TTR of the correct answers that have one', () => {
    const { progress } = withK([hit(400), hit(900), hit(null), miss(), hit(1200)]);
    expect(progress.characterStats().find((s) => s.character === 'K')).toMatchObject({ medianTtrMs: 900 });
    expect(progress.characterStats().find((s) => s.character === 'Q')).toMatchObject({ medianTtrMs: null });
  });

  it('keeps the last 20 trials per character', async () => {
    // A miss, then 19 slow hits: one more trial pushes the miss out.
    const recent = [miss(), ...Array.from({ length: 19 }, () => hit(1900))];
    const device = createFakeDevice({ saved: { version: 3, stats: { '/': { recent } } }, wallClockStartMs: NOW });
    const { engine, progress } = createCore({ device, settings: { lessons: ['BC2.7'], sessionLengthMs: 3_600_000 } });
    engine.play();
    await trialFor(device, '/');
    device.recognizer.emit(0, 'slash');
    engine.stop();
    expect(progress.characterStats().find((s) => s.character === '/')).toMatchObject({ accuracy: 1 });
  });
});

describe('session engine: summary weakest characters', () => {
  it('lists the 3 weakest characters, weakest first', async () => {
    const { device, engine } = setup({ lessons: ['BC2.2', 'BC2.7'], sessionLengthMs: 3_600_000 });
    engine.play();
    for (let i = 0; i < 40; i++) {
      const ch = await nextTrial(device);
      if (ch === ',') {
        await device.clock.advance(TIMEOUT_MS); // always missed
        continue;
      }
      await device.clock.advance(ANSWER_LIMIT_MS * (ch === '/' ? 0.9 : 0.1)); // '/' only just in time
      device.mic.emitOnset();
      device.recognizer.emit(i, ch);
    }
    engine.stop();
    const { weakest } = engine.getView().summary!;
    expect(weakest).toHaveLength(3);
    expect(weakest.slice(0, 2)).toEqual([',', '/']);
  });

  it('ranks by strength on the TTR scale: a character heard only once is weaker than one missed once in 5', async () => {
    const NOW = 1_000 * 24 * 60 * 60 * 1000;
    const hit = { correct: true, ttrMs: 400, atMs: NOW };
    const stats = {
      '.': { recent: [hit] },
      ',': { recent: [hit, hit, hit, hit, { correct: false, ttrMs: null, atMs: NOW }] },
      '/': { recent: Array(10).fill(hit) },
      '?': { recent: Array(10).fill(hit) },
      ...Object.fromEntries([...'597316ZJ'].map((c) => [c, { recent: Array(10).fill(hit) }])),
    };
    const device = createFakeDevice({ saved: { version: 3, stats }, wallClockStartMs: NOW });
    // The lessons with . , / ? in them; their other characters are strong too.
    const lessons = ['BC2.2', 'BC2.4', 'BC2.6', 'BC2.7'];
    const { engine } = createCore({ device, settings: { lessons, sessionLengthMs: 3_600_000 } });
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(300);
    device.mic.emitOnset();
    device.recognizer.emit(0, ch);
    engine.stop();
    expect(engine.getView().summary!.weakest.slice(0, 2)).toEqual(['.', ',']);
  });

  it('lists fewer when fewer characters have been tried', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]);
    engine.stop();
    expect(engine.getView().summary!.weakest).toEqual([ch]);
  });
});




describe('session engine: "I was right"', () => {
  it('pressing within the window makes the miss correct, with no TTR, and changes nothing about the limit', async () => {
    const { device, engine } = setup({ sessionLengthMs: 3_600_000 });
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS); // miss
    const missedAt = device.clock.wallMs();
    expect(engine.getView()).toMatchObject({ answer: { character: ch, correct: false }, iWasRightAvailable: true });

    await device.clock.advance(1000);
    engine.iWasRight();

    expect(engine.getView()).toMatchObject({ answer: { character: ch, correct: true, ttrMs: null }, iWasRightAvailable: false });
    expect(savedOutcomes(device, ch)).toEqual([{ correct: true, ttrMs: null, atMs: missedAt }]);
    expect(device.storage.doc).not.toHaveProperty('timeLimitMs');

    // The next trial still has 2 s.
    await device.audio.finish();
    await nextTrial(device);
    expect(engine.getView().timerBar).toMatchObject({ durationMs: 2000 });
    await device.clock.advance(1999);
    expect(engine.getView().phase).toBe('listening');
  });

  it('a corrected miss counts as correct in the saved character stats', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(3000); // miss
    engine.iWasRight();

    const reloaded = savedProgress(device.storage.doc);
    expect(reloaded.characterStats().find((s) => s.character === ch)).toMatchObject({ tried: true, accuracy: 1 });
  });

  it('the button stays until the next character starts, however long the spoken answer, and pressing then does nothing', async () => {
    const { device, engine } = setup({ sessionLengthMs: 3_600_000 });
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(3000); // miss
    await device.clock.advance(5000); // a long spoken answer
    expect(engine.getView().iWasRightAvailable).toBe(true);
    await device.audio.finish();
    await device.clock.advance(799);
    expect(engine.getView().iWasRightAvailable).toBe(true);
    await device.clock.advance(1);
    expect(device.audio.playing?.kind).toBe('character');
    expect(engine.getView().iWasRightAvailable).toBe(false);

    engine.iWasRight();
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [] });
    expect(savedProgress(device.storage.doc).characterStats().find((s) => s.character === ch)).toMatchObject({ accuracy: 0 });
  });

  it('is not offered after a correct answer', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]);
    expect(engine.getView()).toMatchObject({ answer: { correct: true }, iWasRightAvailable: false });
    engine.iWasRight();
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [] });
  });

  it('the window closes when the next character starts or the session pauses', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    await device.clock.advance(3000); // miss
    await device.audio.finish(); // spoken answer
    await device.clock.advance(800); // next tone starts, within 1.5 s of the miss
    expect(device.audio.playing?.kind).toBe('character');
    expect(engine.getView().iWasRightAvailable).toBe(false);
    engine.iWasRight();
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [] });

    await device.audio.finish();
    await device.clock.advance(TIMEOUT_MS); // another miss
    expect(engine.getView().iWasRightAvailable).toBe(true);
    engine.pause();
    expect(engine.getView().iWasRightAvailable).toBe(false);
    engine.iWasRight();
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [] });
  });

  it('logs the correction with what was heard, the target and the date', async () => {
    const device = createFakeDevice({ wallClockStartMs: 1_800_000_000_000 });
    const engine = createSessionEngine({ device, settings: { lessons: B_D_K_LESSONS } });
    engine.play();
    await trialFor(device, 'D');
    device.recognizer.emit(500, 'Bravo'); // heard as another character: a miss
    await device.clock.advance(700);
    const pressedAt = 1_800_000_000_000 + device.clock.now();
    engine.iWasRight();

    expect(device.storage.doc).toMatchObject({ iWasRightLog: [{ heard: 'Bravo', character: 'D', atMs: pressedAt }] });
  });

  it('logs what was heard before a timeout, and appends to the existing log', async () => {
    const saved = { version: 3, iWasRightLog: [{ heard: 'sticks', character: '6', atMs: 1234 }] };
    const device = createFakeDevice({ saved });
    const engine = createSessionEngine({ device, settings: { lessons: B_D_K_LESSONS } });
    engine.play();
    await trialFor(device, 'D');
    device.recognizer.emit(500, 'flibbert'); // names no character
    await device.clock.advance(TIMEOUT_MS);
    engine.iWasRight();

    expect(device.storage.doc).toMatchObject({
      iWasRightLog: [
        { heard: 'sticks', character: '6', atMs: 1234 },
        { heard: 'flibbert', character: 'D' },
      ],
    });
  });

  it('the session summary counts the corrected trial as correct', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    await device.clock.advance(3000); // miss
    engine.iWasRight();
    await device.audio.finish(); // spoken answer
    await device.clock.advance(800);
    await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS); // a real miss
    engine.stop();

    expect(engine.getView().summary).toMatchObject({ correct: 1, total: 2 });
  });

  it('a miss that ends the session can still be overturned from the summary', async () => {
    const { device, engine, progress } = setup({ sessionLengthMs: 1 });
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(3000); // miss, and the session's time is up
    await device.audio.finish(); // spoken answer
    expect(engine.getView()).toMatchObject({ phase: 'feedback', iWasRightAvailable: true });
    await device.clock.advance(800); // the overturn window, then the summary
    expect(engine.getView()).toMatchObject({
      phase: 'summary',
      iWasRightAvailable: true,
      summary: { correct: 0, total: 1 },
    });

    engine.iWasRight();
    expect(engine.getView()).toMatchObject({
      phase: 'summary',
      iWasRightAvailable: false,
      summary: { correct: 1, total: 1 },
    });
    expect(progress.characterStats().find((s) => s.character === ch)).toMatchObject({ accuracy: 1 });
  });

  it('on the summary, the button still goes away after about 1.5 s', async () => {
    const { device, engine } = setup();
    engine.play();
    await nextTrial(device);
    await device.clock.advance(3000); // miss
    engine.stop();
    expect(engine.getView()).toMatchObject({ phase: 'summary', iWasRightAvailable: true });
    await device.clock.advance(1500);
    expect(engine.getView().iWasRightAvailable).toBe(false);
    engine.iWasRight();
    expect(engine.getView().summary).toMatchObject({ correct: 0, total: 1 });

    engine.closeSummary();
    expect(engine.getView()).toMatchObject({ phase: 'idle', iWasRightAvailable: false });
  });

  it('never puts what the recognizer heard into the view', async () => {
    const { device, engine } = setup();
    const views: unknown[] = [];
    engine.subscribe((v) => views.push(v));
    engine.play();
    await nextTrial(device);
    device.recognizer.emit(0, 'flibbert');
    await device.clock.advance(3000); // miss
    engine.iWasRight();
    await device.clock.advance(2000);

    expect(device.storage.doc).toMatchObject({ iWasRightLog: [{ heard: 'flibbert' }] });
    expect(views.length).toBeGreaterThan(0);
    expect(JSON.stringify(views)).not.toContain('flibbert');
  });
});

describe('session engine: saying "right"', () => {
  /** Play until a trial times out as a miss; its spoken answer is playing. Returns the character. */
  async function miss(device: FakeDevice): Promise<string> {
    const ch = await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS);
    return ch;
  }

  it('"right" after the spoken answer makes the same correction as the button, then the chime, then the next trial', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, 'flibbert');
    await device.clock.advance(3000); // miss
    await device.audio.finish(); // spoken answer
    const before = device.audio.calls.length;
    device.recognizer.emit(1, 'right');

    expect(engine.getView()).toMatchObject({
      phase: 'feedback',
      answer: { character: ch, correct: true },
      iWasRightAvailable: false,
    });
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [{ heard: 'flibbert', character: ch }] });
    expect(savedProgress(device.storage.doc).characterStats().find((s) => s.character === ch)).toMatchObject({ accuracy: 1 });
    expect(device.audio.playing).toEqual({ kind: 'chime' });

    await device.audio.finish();
    await device.clock.advance(799);
    expect(soundsSince(device, before)).toEqual([{ kind: 'chime' }]);
    await device.clock.advance(1);
    expect(device.audio.playing?.kind).toBe('character');
  });

  it('"right" anywhere in what is said counts: "I was right", "that\'s right"', async () => {
    for (const said of ['I was right', "That's right.", 'Right!']) {
      const { device, engine } = setup();
      engine.play();
      await miss(device);
      await device.audio.finish();
      device.recognizer.emit(0, said);
      expect(engine.getView().answer).toMatchObject({ correct: true });
    }
  });

  it('"right" heard during the spoken answer counts; the chime waits until the spoken answer ends', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await miss(device);
    device.recognizer.emit(0, 'I was right');
    expect(engine.getView()).toMatchObject({ answer: { character: ch, correct: true }, iWasRightAvailable: false });
    expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch, natoWords: false });

    await device.audio.finish();
    expect(device.audio.playing).toEqual({ kind: 'chime' });
    await device.audio.finish();
    await device.clock.advance(800);
    expect(device.audio.playing?.kind).toBe('character');
  });

  it('"right" added to the misheard answer counts, even as a final result straight away', async () => {
    const { device, engine } = setup({ lessons: B_D_K_LESSONS });
    engine.play();
    await trialFor(device, 'D');
    device.recognizer.emit(0, 'Bravo'); // misheard: a miss
    device.recognizer.emit(0, 'Bravo right', { final: true });
    expect(engine.getView().answer).toMatchObject({ character: 'D', correct: true });
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [{ heard: 'Bravo', character: 'D' }] });
  });

  it('repeating the character, or any other word, does not overturn the miss', async () => {
    const { device, engine } = setup({ lessons: B_D_K_LESSONS, sessionLengthMs: 3_600_000 });
    engine.play();
    await trialFor(device, 'B');
    await device.clock.advance(TIMEOUT_MS); // miss
    device.recognizer.emit(0, 'Bravo');
    await device.audio.finish();
    device.recognizer.emit(1, 'Bravo');
    device.recognizer.emit(2, 'wait');
    device.recognizer.emit(3, 'write');
    expect(engine.getView()).toMatchObject({ answer: { character: 'B', correct: false }, iWasRightAvailable: true });
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [] });
  });

  it('"right" after a correct answer, or once the window has closed, does nothing', async () => {
    const { device, engine } = setup();
    engine.play();
    const first = await nextTrial(device);
    device.recognizer.emit(0, NATO[first]);
    device.recognizer.emit(0, `${NATO[first]} right`);
    expect(engine.getView()).toMatchObject({ answer: { character: first, correct: true } });
    expect(device.audio.playing).toEqual({ kind: 'chime' });
    await device.audio.finish();
    expect(device.audio.playing).toBeNull();

    const second = await miss(device);
    await device.audio.finish();
    await device.clock.advance(800); // the next tone starts: the window has closed
    expect(device.audio.playing?.kind).toBe('character');
    device.recognizer.emit(1, 'right'); // during the tone
    await device.audio.finish();
    device.recognizer.emit(2, 'right'); // while listening: names no character
    expect(engine.getView()).toMatchObject({ phase: 'listening', answer: null });
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [] });
    expect(savedProgress(device.storage.doc).characterStats().find((s) => s.character === second)).toMatchObject({ accuracy: 0 });
  });

  it('a voice onset in the window holds the next trial for the grace period; without one the pace is unchanged', async () => {
    const { device, engine } = setup({ sessionLengthMs: 3_600_000 });
    engine.play();
    await miss(device);
    await device.clock.advance(300);
    device.mic.emitOnset(); // the user starts speaking during the spoken answer
    const onsetAt = device.clock.now();
    await device.audio.finish();
    await device.clock.advance(onsetAt + 2500 - device.clock.now() - 1);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', iWasRightAvailable: true });
    await device.clock.advance(1);
    expect(device.audio.playing?.kind).toBe('character');

    // No onset: the next trial 0.8 s after the spoken answer.
    await device.audio.finish();
    await device.clock.advance(TIMEOUT_MS); // another miss
    await device.audio.finish();
    await device.clock.advance(800);
    expect(device.audio.playing?.kind).toBe('character');
  });

  it('an onset in the gap after the spoken answer holds the next trial too, and "right" then ends the wait', async () => {
    const { device, engine } = setup();
    engine.play();
    await miss(device);
    await device.audio.finish();
    await device.clock.advance(600);
    device.mic.emitOnset();
    await device.clock.advance(1000); // past the usual 0.8 s
    expect(engine.getView()).toMatchObject({ phase: 'feedback', iWasRightAvailable: true });
    device.recognizer.emit(0, 'right');
    expect(device.audio.playing).toEqual({ kind: 'chime' });
    await device.audio.finish();
    await device.clock.advance(800);
    expect(device.audio.playing?.kind).toBe('character');
  });

  it('after the button, an onset no longer holds the next trial', async () => {
    const { device, engine } = setup();
    engine.play();
    await miss(device);
    device.mic.emitOnset();
    await device.audio.finish();
    engine.iWasRight();
    await device.clock.advance(800);
    expect(device.audio.playing?.kind).toBe('character');
  });

  it('on the last trial, the window and its wait come before the summary, and "right" there counts', async () => {
    const { device, engine } = setup({ sessionLengthMs: 1 });
    engine.play();
    const ch = await miss(device); // the session's time is up
    await device.audio.finish();
    device.mic.emitOnset();
    await device.clock.advance(1000);
    expect(engine.getView()).toMatchObject({ phase: 'feedback', iWasRightAvailable: true });
    device.recognizer.emit(0, 'I was right');
    await device.audio.finish(); // the chime
    expect(engine.getView()).toMatchObject({
      phase: 'summary',
      iWasRightAvailable: false,
      summary: { correct: 1, total: 1 },
    });
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [{ character: ch }] });
  });

  it('only one correction per miss: the button after "right", or "right" after the button, does nothing', async () => {
    for (const order of [['voice', 'button'], ['button', 'voice']] as const) {
      const { device, engine } = setup();
      engine.play();
      await miss(device);
      let index = 0;
      for (const way of order) {
        if (way === 'button') engine.iWasRight();
        else device.recognizer.emit(index++, 'right');
      }
      const view = engine.getView();
      expect(view.answer).toMatchObject({ correct: true });
      expect((device.storage.doc as { iWasRightLog: unknown[] }).iWasRightLog).toHaveLength(1);
      expect(view.summary).toBeNull();
    }
  });

  it('without a mic, "right" still counts if it is heard before the next trial', async () => {
    const device = createFakeDevice({ micFails: true });
    const { engine } = createCore({ device });
    engine.play();
    const ch = await miss(device);
    await device.audio.finish();
    await device.clock.advance(500);
    device.recognizer.emit(0, 'right');
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: true });
  });

  it('pausing closes the window: "right" heard afterwards does nothing', async () => {
    const { device, engine } = setup();
    engine.play();
    await miss(device);
    engine.pause();
    device.recognizer.emit(0, 'right');
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [] });
  });
});

describe('session engine: settings', () => {
  const savedWith = (settings: object) => ({ version: 3, settings: { wpm: 20, toneHz: 600, sessionMinutes: 5, lessons: ['BC1.1'], ...settings } });

  it('plays at the saved speed and tone, from the saved lessons', async () => {
    const device = createFakeDevice({ saved: savedWith({ wpm: 32, toneHz: 850, lessons: ['BC2.9'] }) });
    const engine = createSessionEngine({ device });
    engine.play();
    await untilTone(device);
    expect(device.audio.playing).toMatchObject({ kind: 'character', wpm: 32, hz: 850 });
    expect('04').toContain(device.audio.lastCharacter);
  });

  it('changed speed, tone and session length apply to the next session, and are saved', async () => {
    const { device, engine, progress } = setup();
    engine.play();
    await untilTone(device);
    engine.stop();
    engine.closeSummary();

    expect(progress.changeSettings({ wpm: 25, toneHz: 450, sessionMinutes: 1 })).toMatchObject({ wpm: 25, toneHz: 450, sessionMinutes: 1 });
    expect(progress.getSettings()).toEqual({ wpm: 25, toneHz: 450, sessionMinutes: 1, lessons: ['BC1.1'], natoWords: false });
    const startedMs = device.clock.now();
    engine.play();
    await untilTone(device);
    expect(device.audio.playing).toMatchObject({ kind: 'character', wpm: 25, hz: 450 });
    await untilSummary(device, engine);
    const lengthMs = device.clock.now() - startedMs;
    expect(lengthMs).toBeGreaterThanOrEqual(60_000);
    expect(lengthMs).toBeLessThan(75_000);

    const reloaded = savedProgress(device.storage.doc);
    expect(reloaded.getSettings()).toEqual({ wpm: 25, toneHz: 450, sessionMinutes: 1, lessons: ['BC1.1'], natoWords: false });
  });

  it('keeps numbers within their ranges', () => {
    const { progress } = setup();
    expect(progress.changeSettings({ wpm: 99, toneHz: 50, sessionMinutes: 0 })).toEqual({
      wpm: 40, toneHz: 400, sessionMinutes: 1, lessons: ['BC1.1'], natoWords: false,
    });
    expect(progress.changeSettings({ wpm: 2, toneHz: 5000, sessionMinutes: 45 })).toMatchObject({ wpm: 20, toneHz: 1000, sessionMinutes: 30 });
  });

  it('a letter is said by its letter name by default, including for settings saved before there was a choice', async () => {
    for (const saved of [undefined, savedWith({})]) {
      const device = createFakeDevice({ saved });
      const { engine, progress } = createCore({ device });
      expect(progress.getSettings().natoWords).toBe(false);
      engine.play();
      const ch = await nextTrial(device);
      await device.clock.advance(TIMEOUT_MS);
      expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch, natoWords: false });
    }
  });

  it('with NATO words turned on, a letter is said by its NATO word from the next session, and the choice is saved', async () => {
    const { device, engine, progress } = setup();
    progress.changeSettings({ natoWords: true });
    engine.play();
    const ch = await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS);
    expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch, natoWords: true });

    expect(savedProgress(device.storage.doc).getSettings().natoWords).toBe(true);
    expect(progress.changeSettings({ natoWords: false }).natoWords).toBe(false);
  });

  it('falls back to letter names if the saved choice is unreadable', () => {
    expect(savedProgress(savedWith({ natoWords: 'yes' })).getSettings().natoWords).toBe(false);
  });

  it.each([true, false])('accepts both the letter name and the NATO word as an answer, with NATO words %s', async (natoWords) => {
    for (const forms of [NATO, NAMES]) {
      const { device, engine, progress } = setup();
      progress.changeSettings({ natoWords });
      engine.play();
      const ch = await nextTrial(device);
      device.recognizer.emit(0, forms[ch]);
      expect(engine.getView().answer).toMatchObject({ character: ch, correct: true });
    }
  });
});

describe('session engine: hearing a character in Stats', () => {
  it('plays the character once at the saved speed and tone, unlocking audio first', () => {
    const { device, engine, progress } = setup();
    progress.changeSettings({ wpm: 24, toneHz: 550 });
    engine.previewCharacter('Q');
    expect(device.audio.prepareCount).toBe(1);
    expect(device.audio.calls).toEqual([{ kind: 'character', ch: 'Q', wpm: 24, hz: 550 }]);
    expect(engine.getView().phase).toBe('idle');
  });

  it('a second tap stops the one sounding and starts again', () => {
    const { device, engine } = setup();
    engine.previewCharacter('Q');
    engine.previewCharacter('7');
    expect(device.audio.calls.map((c) => c.kind === 'character' && c.ch)).toEqual(['Q', '7']);
    expect(device.audio.lastCharacter).toBe('7');
  });

  it('does nothing during a session', async () => {
    const { device, engine } = setup();
    engine.play();
    const ch = await untilTone(device);
    engine.previewCharacter(ch === 'Q' ? 'R' : 'Q');
    expect(device.audio.lastCharacter).toBe(ch);
    expect(device.audio.calls).toHaveLength(1);
  });

  it('Play stops a character still sounding', async () => {
    const { device, engine } = setup();
    engine.previewCharacter('Q');
    engine.play();
    expect(device.audio.playing).toBeNull();
    await untilTone(device);
    expect(engine.getView().phase).toBe('playing');
  });
});

describe('session engine: numbers and symbols', () => {
  /** Every lesson with a number or a symbol in it. */
  const NUMBER_AND_SYMBOL_LESSONS = ['BC2.2', 'BC2.4', 'BC2.6', 'BC2.7', 'BC2.8', 'BC2.9'];

  it.each([
    ['9', 'nine', 'an ordinary word'],
    ['9', 'niner', 'NATO'],
    ['3', 'tree', 'NATO'],
    ['4', 'fower', 'NATO'],
    ['8', 'eight', 'an ordinary word'],
    ['0', 'zero', 'NATO'],
    ['1', 'one', 'an ordinary word'],
    ['5', '5', 'the raw digit'],
    ['?', 'question mark', 'its name'],
    ['.', 'period', 'its name'],
    [',', 'comma', 'its name'],
    ['/', 'slash', 'its name'],
    ['/', '/', 'the raw symbol'],
    ['?', '?', 'the raw symbol'],
  ])('a %s trial is answered by "%s" (%s)', async (ch, said) => {
    const { device, engine } = setup({ lessons: NUMBER_AND_SYMBOL_LESSONS, sessionLengthMs: 3_600_000 });
    engine.play();
    await trialFor(device, ch);
    device.recognizer.emit(0, said);
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: true });
  });

  it.each(['0', '1', '4', '9', '.', ',', '/', '?'])('a missed %s gets its spoken answer', async (ch) => {
    const { device, engine } = setup({ lessons: NUMBER_AND_SYMBOL_LESSONS, sessionLengthMs: 3_600_000 });
    engine.play();
    await trialFor(device, ch);
    await device.clock.advance(TIMEOUT_MS);
    expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch, natoWords: false });
  });
});

describe('session engine: session summaries', () => {
  /** Answer the next trial correctly, with a voice onset `ttrMs` after the tone ends. */
  async function correctAfter(device: FakeDevice, index: number, ttrMs: number): Promise<string> {
    const ch = await nextTrial(device);
    await device.clock.advance(ttrMs);
    device.mic.emitOnset();
    device.recognizer.emit(index, NATO[ch]);
    return ch;
  }

  /** Miss the next trial by letting it time out. */
  async function timeOut(device: FakeDevice): Promise<string> {
    const ch = await nextTrial(device);
    await device.clock.advance(TIMEOUT_MS);
    return ch;
  }

  it('the summary view gives the session\'s median TTR and % instant', async () => {
    const { device, engine } = setup({ sessionLengthMs: 3_600_000 });
    engine.play();
    await correctAfter(device, 0, 400); // instant
    await correctAfter(device, 1, 1000);
    await correctAfter(device, 2, 900); // instant: exactly at the mark
    await correctAfter(device, 3, 1200);
    await timeOut(device); // a miss has no TTR
    engine.stop();
    expect(engine.getView().summary).toMatchObject({ correct: 4, total: 5, medianTtrMs: 950, percentInstant: 50 });
  });

  it('median TTR and % instant are null when the session has no TTR', async () => {
    const device = createFakeDevice({ micFails: true });
    const { engine } = createCore({ device });
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]); // correct, timed by recognition
    engine.stop();
    expect(engine.getView().summary).toMatchObject({ correct: 1, total: 1, medianTtrMs: null, percentInstant: null });
  });

  it('a session with no scored trial saves no summary', async () => {
    const { device, engine, progress } = setup();
    engine.play();
    await untilTone(device);
    engine.stop(); // back to Home: nothing scored
    expect(engine.getView().phase).toBe('idle');
    expect(progress.sessionSummaries()).toEqual([]);
  });

  it('an ended session saves one summary: start time, trials, correct, median TTR, % instant, lessons and WPM', async () => {
    const device = createFakeDevice({ wallClockStartMs: 1_700_000_000_000 });
    const { engine, progress } = createCore({ device, settings: { wpm: 25, lessons: ['BC1.1', 'BC1.2'], sessionLengthMs: 3_600_000 } });
    await device.clock.advance(5000);
    engine.play();
    const startMs = 1_700_000_005_000;
    await correctAfter(device, 0, 400);
    await correctAfter(device, 1, 1000);
    await timeOut(device);
    engine.stop();
    const saved = [{ startMs, trials: 3, correct: 2, medianTtrMs: 700, percentInstant: 50, lessons: ['BC1.1', 'BC1.2'], wpm: 25 }];
    expect(progress.sessionSummaries()).toEqual(saved);
    engine.closeSummary();
    expect(progress.sessionSummaries()).toEqual(saved); // closing the summary saves nothing more
  });

  it('a session timed by recognition saves null median TTR and % instant', async () => {
    const device = createFakeDevice({ micFails: true });
    const { engine, progress } = createCore({ device });
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, NATO[ch]);
    engine.stop();
    expect(progress.sessionSummaries()).toMatchObject([{ trials: 1, correct: 1, medianTtrMs: null, percentInstant: null }]);
  });

  it('a miss overturned from the summary updates the saved summary', async () => {
    const { device, engine, progress } = setup();
    engine.play();
    await timeOut(device);
    engine.stop();
    expect(progress.sessionSummaries()).toMatchObject([{ trials: 1, correct: 0 }]);
    engine.iWasRight();
    expect(progress.sessionSummaries()).toMatchObject([{ trials: 1, correct: 1 }]);
  });

  it('each session adds one summary, oldest first, and only the latest 200 are kept', async () => {
    const old = Array.from({ length: 200 }, (_, i) => ({
      startMs: i, trials: 10, correct: 5, medianTtrMs: 900, percentInstant: 20, lessons: ['BC1.1'], wpm: 30,
    }));
    const device = createFakeDevice({ saved: { version: 3, sessions: old }, wallClockStartMs: 1_000_000 });
    const { engine, progress } = createCore({ device });
    expect(progress.sessionSummaries()).toEqual(old);
    engine.play();
    await timeOut(device);
    engine.stop();
    const summaries = progress.sessionSummaries();
    expect(summaries).toHaveLength(200);
    expect(summaries[0]).toEqual(old[1]);
    expect(summaries[199]).toMatchObject({ startMs: 1_000_000, trials: 1, correct: 0 });
  });
});

describe('progress: session trend', () => {
  const summary = (startMs: number, trials: number, correct: number, medianTtrMs: number | null) => ({
    startMs, trials, correct, medianTtrMs, percentInstant: medianTtrMs === null ? null : 50, lessons: ['BC1.1'], wpm: 30,
  });

  it('is empty with no saved sessions', () => {
    expect(savedProgress({ version: 3 }).sessionTrend()).toEqual([]);
  });

  it('gives one point per saved session, oldest to newest, with accuracy and median TTR (null where there was none)', () => {
    const progress = savedProgress({
      version: 3,
      sessions: [summary(1000, 10, 5, 900), summary(2000, 4, 3, null), summary(3000, 20, 18, 550)],
    });
    expect(progress.sessionTrend()).toEqual([
      { startMs: 1000, accuracy: 0.5, medianTtrMs: 900 },
      { startMs: 2000, accuracy: 0.75, medianTtrMs: null },
      { startMs: 3000, accuracy: 0.9, medianTtrMs: 550 },
    ]);
  });

  it('drops saved sessions whose trial counts make no sense (no trials, more correct than trials, negative correct)', () => {
    const progress = savedProgress({
      version: 3,
      sessions: [
        summary(1000, 0, 0, null),
        summary(2000, 4, 5, 700),
        summary(3000, 4, -1, 700),
        summary(4000, 4, 2, 800),
      ],
    });
    expect(progress.sessionTrend()).toEqual([{ startMs: 4000, accuracy: 0.5, medianTtrMs: 800 }]);
    expect(progress.sessionSummaries()).toHaveLength(1);
  });
});

describe('progress: Home median TTR', () => {
  const hit = (ttrMs: number | null) => ({ correct: true, ttrMs, atMs: 1 });
  const miss = { correct: false, ttrMs: null, atMs: 1 };

  it('is the median TTR over the recent trials of the characters in the lessons that are on', () => {
    const progress = savedProgress({
      version: 3,
      settings: { wpm: 30, toneHz: 700, sessionMinutes: 5, lessons: ['BC1.1'] }, // R E A
      stats: {
        R: { recent: [hit(400), miss, hit(null)] },
        E: { recent: [hit(1000), hit(600)] },
        // Only the last 10 count (the strength window): the two 50s are older.
        A: { recent: [hit(50), hit(50), ...Array.from({ length: 10 }, () => hit(1500))] },
        T: { recent: [hit(100), hit(100), hit(100)] }, // lesson off: not counted
      },
    });
    // R 400 · E 600 1000 · A 1500 ×10 → 13 TTRs; the median is the 7th: 1500.
    expect(progress.recentMedianTtrMs()).toBe(1500);
  });

  it('counts only the lessons that are on: turning one on adds its characters', () => {
    const doc = {
      version: 3,
      settings: { wpm: 30, toneHz: 700, sessionMinutes: 5, lessons: ['BC1.1'] },
      stats: { R: { recent: [hit(400)] }, T: { recent: [hit(800), hit(900)] } },
    };
    const device = createFakeDevice({ saved: doc });
    const progress = createProgress(device);
    expect(progress.recentMedianTtrMs()).toBe(400);
    progress.changeSettings({ lessons: ['BC1.1', 'BC1.2'] }); // T I N
    expect(progress.recentMedianTtrMs()).toBe(800);
  });

  it('is null with no TTR', () => {
    expect(savedProgress(null).recentMedianTtrMs()).toBeNull();
    const progress = savedProgress({
      version: 3,
      settings: { wpm: 30, toneHz: 700, sessionMinutes: 5, lessons: ['BC1.1'] },
      stats: { R: { recent: [miss, hit(null)] }, T: { recent: [hit(500)] } },
    });
    expect(progress.recentMedianTtrMs()).toBeNull();
  });
});

describe('session engine: reset progress', () => {
  const saved = {
    version: 3,
    settings: { wpm: 25, toneHz: 700, sessionMinutes: 10, lessons: ['BC1.1', 'BC2.2'], natoWords: true },
    stats: { K: { recent: [{ correct: true, ttrMs: 800, atMs: 1 }] } },
    iWasRightLog: [{ heard: 'sticks', character: '6', atMs: 1234 }],
    sessions: [{ startMs: 1, trials: 4, correct: 3, medianTtrMs: 800, percentInstant: 25, lessons: ['BC1.1'], wpm: 25 }],
    aliases: { added: { '6': ['sicks'] }, removed: { '5': ['ice'] } },
  };

  it('clears stats, session summaries and the "I was right" log, and keeps settings and alias changes', () => {
    const device = createFakeDevice({ saved });
    const { progress } = createCore({ device });
    progress.resetProgress();
    expect(device.storage.doc).toEqual({
      version: 3,
      settings: saved.settings,
      stats: {},
      iWasRightLog: [],
      sessions: [],
      aliases: saved.aliases,
    });
    expect(progress.characterStats().every((s) => !s.tried)).toBe(true);
    expect(progress.sessionSummaries()).toEqual([]);
  });

  it('does nothing during a session', async () => {
    const device = createFakeDevice({ saved });
    const { engine, progress } = createCore({ device });
    engine.play();
    await untilTone(device);
    progress.resetProgress();
    expect(device.storage.doc).toMatchObject({ stats: saved.stats, iWasRightLog: saved.iWasRightLog, sessions: saved.sessions });
  });
});

describe('session engine: mishearing list', () => {
  let index = 5000;
  /** Play until `ch`, say `heard` (which names nothing), let it time out, then press "I was right". */
  async function correctMishearing(device: FakeDevice, engine: ReturnType<typeof createSessionEngine>, ch: string, heard: string) {
    await trialFor(device, ch);
    device.recognizer.emit(index++, heard);
    await device.clock.advance(TIMEOUT_MS);
    expect(engine.getView()).toMatchObject({ answer: { character: ch, correct: false }, iWasRightAvailable: true });
    engine.iWasRight();
  }

  it('a heard word corrected to the same character twice is suggested, with its count', async () => {
    const { device, engine, progress } = setup({ lessons: B_D_K_LESSONS, sessionLengthMs: 3_600_000 });
    engine.play();
    await correctMishearing(device, engine, 'D', 'Meal');
    await correctMishearing(device, engine, 'D', 'meal.');
    await correctMishearing(device, engine, 'D', 'meal');
    expect(progress.aliasSuggestions()).toEqual([{ word: 'meal', character: 'D', count: 3 }]);
  });

  it('a word corrected only once is not suggested, and silence is never suggested', async () => {
    const { device, engine, progress } = setup({ lessons: B_D_K_LESSONS, sessionLengthMs: 3_600_000 });
    engine.play();
    await correctMishearing(device, engine, 'D', 'meal');
    for (let i = 0; i < 2; i++) {
      await trialFor(device, 'K');
      await device.clock.advance(TIMEOUT_MS); // nothing heard
      engine.iWasRight();
    }
    expect(progress.aliasSuggestions()).toEqual([]);
  });

  it('a word corrected to two different characters once each is not suggested', async () => {
    const { device, engine, progress } = setup({ lessons: B_D_K_LESSONS, sessionLengthMs: 3_600_000 });
    engine.play();
    await correctMishearing(device, engine, 'D', 'meal');
    await correctMishearing(device, engine, 'K', 'meal');
    expect(progress.aliasSuggestions()).toEqual([]);
  });

  it("a word that is another character's answer or alias is never suggested", async () => {
    const saved = {
      version: 3,
      iWasRightLog: [
        ...[1, 2, 3].map((atMs) => ({ heard: 'Zulu', character: 'V', atMs })), // V heard as Z
        ...[4, 5].map((atMs) => ({ heard: 'sticks', character: 'S', atMs })), // built-in alias of 6
        ...[6, 7].map((atMs) => ({ heard: 'meal', character: 'M', atMs })), // added alias of D
      ],
      aliases: { added: { D: ['meal'] }, removed: {} },
    };
    expect(savedProgress(saved).aliasSuggestions()).toEqual([]);
  });

  it('Add: the alias is accepted from the next trial and the suggestion goes away', async () => {
    const { device, engine, progress } = setup({ lessons: B_D_K_LESSONS, sessionLengthMs: 3_600_000 });
    engine.play();
    await correctMishearing(device, engine, 'D', 'meal');
    await correctMishearing(device, engine, 'D', 'meal');
    progress.addAlias('D', 'meal');
    expect(progress.aliasSuggestions()).toEqual([]);
    expect(progress.aliasList().find((c) => c.character === 'D')?.aliases).toEqual([
      { word: 'deal', builtIn: true },
      { word: 'meal', builtIn: false },
    ]);

    await trialFor(device, 'D');
    device.recognizer.emit(index++, 'meal');
    expect(engine.getView().answer).toMatchObject({ character: 'D', correct: true });

    const reloaded = savedProgress(device.storage.doc);
    expect(reloaded.aliasList().find((c) => c.character === 'D')?.aliases).toContainEqual({ word: 'meal', builtIn: false });
  });

  it('Add ignores a word that already names another character', () => {
    const device = createFakeDevice();
    const { progress } = createCore({ device });
    progress.addAlias('V', 'zulu');
    progress.addAlias('S', 'sticks');
    expect(progress.aliasList().find((c) => c.character === 'V' || c.character === 'S')).toBeUndefined();
  });

  it('Remove a built-in alias: it is no longer accepted, and only the removal is saved', async () => {
    const { device, engine, progress } = setup({ lessons: ['BC2.6'], sessionLengthMs: 3_600_000 });
    progress.removeAlias('6', 'sticks');
    expect(progress.aliasList().find((c) => c.character === '6')).toBeUndefined();
    expect(device.storage.doc).toMatchObject({ aliases: { added: {}, removed: { '6': ['sticks'] } } });

    engine.play();
    await trialFor(device, '6');
    device.recognizer.emit(index++, 'sticks');
    await device.clock.advance(TIMEOUT_MS);
    expect(engine.getView().answer).toMatchObject({ character: '6', correct: false });
  });

  it('Remove an added alias: it is no longer accepted', async () => {
    const saved = { version: 3, aliases: { added: { D: ['meal'] }, removed: {} } };
    const device = createFakeDevice({ saved });
    const { engine, progress } = createCore({ device, settings: { lessons: B_D_K_LESSONS, sessionLengthMs: 3_600_000 } });
    progress.removeAlias('D', 'meal');
    expect(device.storage.doc).toMatchObject({ aliases: { added: {}, removed: {} } });
    engine.play();
    await trialFor(device, 'D');
    device.recognizer.emit(index++, 'meal');
    await device.clock.advance(TIMEOUT_MS);
    expect(engine.getView().answer).toMatchObject({ character: 'D', correct: false });
  });

  it('a removal during a session applies from the next trial', async () => {
    const { device, engine, progress } = setup({ lessons: ['BC2.6'], sessionLengthMs: 3_600_000 });
    engine.play();
    await trialFor(device, '6');
    progress.removeAlias('6', 'sticks');
    device.recognizer.emit(index++, 'sticks'); // this trial still uses the list it started with
    expect(engine.getView().answer).toMatchObject({ character: '6', correct: true });
  });

  it('lists the accepted mishearings by character in table order', () => {
    const progress = savedProgress(null);
    expect(progress.aliasList().map((c) => c.character)).toEqual(['D', 'T', '4', '5', '6', '7', '9', '/']);
    expect(progress.aliasList().find((c) => c.character === '5')?.aliases).toEqual([
      { word: 'fist', builtIn: true },
      { word: 'feist', builtIn: true },
      { word: 'ice', builtIn: true },
    ]);
  });

  it("a built-in alias shipped in a later update shows up without undoing the learner's removals", () => {
    const device = createFakeDevice();
    createProgress({ ...device, builtInAliases: { '5': ['fist', 'ice'] } }).removeAlias('5', 'ice');

    const updated = createProgress({
      ...createFakeDevice({ saved: device.storage.doc }),
      builtInAliases: { '5': ['fist', 'ice', 'fifes'] },
    });
    expect(updated.aliasList()).toEqual([
      { character: '5', aliases: [{ word: 'fist', builtIn: true }, { word: 'fifes', builtIn: true }] },
    ]);
  });
});

describe('session engine: prosigns', () => {
  const PROSIGN_NAMES: Record<string, string> = {
    '<AR>': 'end of message', '<SK>': 'end of contact', '<BT>': 'new paragraph', '<BK>': 'break',
  };

  it('with BC2.5 on, its prosigns are played and accepted by name', async () => {
    const { device, engine } = setup({ lessons: ['BC2.5'], sessionLengthMs: 3_600_000 });
    engine.play();
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const ch = await nextTrial(device);
      expect(Object.keys(PROSIGN_NAMES)).toContain(ch);
      seen.add(ch);
      device.recognizer.emit(i, `uh ${PROSIGN_NAMES[ch]}`);
      expect(engine.getView()).toMatchObject({ phase: 'feedback', answer: { character: ch, correct: true } });
      await device.audio.finish(); // chime
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('a miss on a prosign plays its spoken answer', async () => {
    const { device, engine } = setup({ lessons: ['BC2.5', 'BC2.8'], sessionLengthMs: 3_600_000 });
    engine.play();
    for (const [i, target] of Object.keys(PROSIGN_NAMES).entries()) {
      await trialFor(device, target);
      device.recognizer.emit(500 + i, 'Alfa Romeo'); // names A: a miss
      expect(engine.getView().answer).toMatchObject({ character: target, correct: false });
      expect(device.audio.playing).toEqual({ kind: 'spoken-answer', ch: target, natoWords: false });
      await device.audio.finish();
    }
  });

  it('a missed prosign can be overturned by saying "right"', async () => {
    const { device, engine } = setup({ lessons: ['BC2.5'] });
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, 'end of transmission');
    device.recognizer.emit(0, 'end of transmission', { final: true });
    await device.clock.advance(10_000); // times out: a miss
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: false });
    await device.audio.finish(); // spoken answer
    device.recognizer.emit(1, 'I was right');
    expect(engine.getView().answer).toMatchObject({ character: ch, correct: true });
    expect(device.storage.doc).toMatchObject({ iWasRightLog: [{ heard: 'end of transmission', character: ch }] });
  });
});

describe('session engine: Carousel lessons', () => {
  const SAID: Record<string, string> = {
    '<AR>': 'end of message', '<SK>': 'end of contact', '<BT>': 'new paragraph', '<BK>': 'break',
  };

  /** Characters played over `n` trials, every one answered correctly. */
  async function playedOver(device: FakeDevice, n: number): Promise<Set<string>> {
    const played = new Set<string>();
    for (let i = 0; i < n; i++) {
      const ch = await nextTrial(device);
      played.add(ch);
      device.recognizer.emit(3000 + i, SAID[ch] ?? ch);
      await device.audio.finish(); // chime
    }
    return played;
  }

  it('a new install plays only R, E and A (BC1.1)', async () => {
    const { device, engine, progress } = setup({ sessionLengthMs: 3_600_000 });
    expect(progress.getSettings().lessons).toEqual(['BC1.1']);
    engine.play();
    expect([...(await playedOver(device, 40))].sort()).toEqual(['A', 'E', 'R']);
  });

  it('plays only the characters of the lessons that are on', async () => {
    const { device, engine } = setup({ lessons: ['BC1.4', 'BC2.5'], sessionLengthMs: 3_600_000 });
    engine.play();
    expect([...(await playedOver(device, 80))].sort()).toEqual(['<AR>', '<BT>', '<SK>', 'C', 'D', 'L']);
  });

  it('a lesson change applies from the next session, and is saved', async () => {
    const { device, engine, progress } = setup({ sessionLengthMs: 3_600_000 });
    engine.play();
    await untilTone(device);
    expect(progress.changeSettings({ lessons: ['BC2.9'] })).toMatchObject({ lessons: ['BC2.9'] });
    await device.audio.finish();
    device.recognizer.emit(2999, device.audio.lastCharacter!);
    expect([...(await playedOver(device, 20))].every((ch) => 'REA'.includes(ch))).toBe(true);

    engine.stop();
    engine.closeSummary();
    engine.play();
    expect([...(await playedOver(device, 20))].sort()).toEqual(['0', '4']);
    expect(savedProgress(device.storage.doc).getSettings().lessons).toEqual(['BC2.9']);
  });

  it('the last lesson that is on cannot be turned off', () => {
    const { device, progress } = setup();
    expect(progress.canTurnOffLesson(progress.getSettings(), 'BC1.1')).toBe(false);
    expect(progress.changeSettings({ lessons: [] })).toMatchObject({ lessons: ['BC1.1'] });

    const two = progress.changeSettings({ lessons: ['BC1.1', 'BC2.3'] });
    expect(progress.canTurnOffLesson(two, 'BC1.1')).toBe(true);
    expect(progress.canTurnOffLesson(two, 'BC2.3')).toBe(true);
    const one = progress.changeSettings({ lessons: ['BC2.3'] });
    expect(progress.canTurnOffLesson(one, 'BC2.3')).toBe(false);
    expect(progress.changeSettings({ lessons: [] })).toMatchObject({ lessons: ['BC2.3'] });
    expect(savedProgress(device.storage.doc).getSettings().lessons).toEqual(['BC2.3']);
  });

  it('drops unknown lesson ids in a settings change, and keeps the lessons in course order', () => {
    const { progress } = setup();
    expect(progress.changeSettings({ lessons: ['BC2.2', 'BC9.9', 'letters', 'BC1.3'] })).toMatchObject({ lessons: ['BC1.3', 'BC2.2'] });
    expect(progress.changeSettings({ lessons: ['BC3.1'] })).toMatchObject({ lessons: ['BC1.3', 'BC2.2'] });
  });

  it('the character report is in table order and says whether each character\'s lesson is on', () => {
    const { progress } = setup();
    progress.changeSettings({ lessons: ['BC2.2', 'BC2.8'] });
    const report = progress.characterStats();
    expect(report.map((r) => r.character).join(' ')).toBe(
      'A B C D E F G H I J K L M N O P Q R S T U V W X Y Z 0 1 2 3 4 5 6 7 8 9 . , / ? <AR> <SK> <BT> <BK>',
    );
    expect(report.filter((r) => r.lessonOn).map((r) => r.character)).toEqual(['2', '5', '8', '9', ',', '<BK>']);
  });

  it('characters in lessons that are off keep their stats', async () => {
    const { device, engine, progress } = setup();
    engine.play();
    const ch = await nextTrial(device);
    device.recognizer.emit(0, ch);
    engine.stop();
    engine.closeSummary();
    progress.changeSettings({ lessons: ['BC2.9'] });
    expect(progress.characterStats().find((r) => r.character === ch)).toMatchObject({ tried: true, accuracy: 1, lessonOn: false });
  });
});
