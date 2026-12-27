// Browser mic level adapter: getUserMedia + AnalyserNode, polled for voice onset.
// Lifted from the Step 0 test page (spike/speech-test). Runs alongside speech recognition.
import type { MicError, MicLevel, Unsubscribe } from '../core/device';
import { audioContext } from './audio';
import { routeDelay, setRouteFromMic } from './route';

const CALIBRATE_MS = 600; // noise-floor calibration window
const CALIBRATE_STEP_MS = 20;
const FLOOR_PERCENTILE = 0.9;
const THRESHOLD_FACTOR = 4; // onset = level above 4 × the noise floor ...
const MIN_THRESHOLD = 0.01; // ... and never below this absolute RMS level
const GUARD_MS = 120; // ignore the tone's echo just after the user hears it end
const POLL_MS = 10;
const REARM_SILENCE_MS = 250; // after an onset, this much quiet before the next one can fire

interface Open {
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  buf: Float32Array<ArrayBuffer>;
  threshold: number | null; // null until calibrated
}

export function createBrowserMic(): MicLevel {
  const listeners = new Set<(atMs: number) => void>();
  const calibratedListeners = new Set<() => void>();
  let open: Open | null = null;
  let generation = 0; // bumped by stop(), so a start() still in flight gives up
  let watchFrom: number | null = null;
  // After an onset, the next waits until the level has stayed under the threshold for a while
  // (a cough, then the answer). Null while armed.
  let quietSince: number | null = null;
  let armed = true;
  let poll: number | null = null;

  function level(m: Open): number {
    m.analyser.getFloatTimeDomainData(m.buf);
    let sum = 0;
    for (const v of m.buf) sum += v * v;
    return Math.sqrt(sum / m.buf.length);
  }

  function stopPolling() {
    if (poll !== null) window.clearInterval(poll);
    poll = null;
  }

  function tick() {
    if (!open || open.threshold === null || watchFrom === null) return;
    const now = performance.now();
    // What the meter shows now was said (or echoed) this much earlier.
    const atMs = now - routeDelay().inputMs;
    if (atMs < watchFrom + GUARD_MS) return;
    const loud = level(open) > open.threshold;
    if (!armed) {
      if (loud) quietSince = null;
      else if (quietSince === null) quietSince = now;
      else if (now - quietSince >= REARM_SILENCE_MS) armed = true;
      return;
    }
    if (loud) {
      armed = false;
      quietSince = null;
      for (const l of [...listeners]) l(atMs);
    }
  }

  function startPolling() {
    if (poll === null) poll = window.setInterval(tick, POLL_MS);
  }

  const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

  /** Measure the noise floor for a moment, set the onset threshold, then report calibrated. */
  async function calibrate(m: Open, g: number) {
    const samples: number[] = [];
    const t0 = performance.now();
    while (performance.now() - t0 < CALIBRATE_MS) {
      samples.push(level(m));
      await sleep(CALIBRATE_STEP_MS);
      if (g !== generation) return;
    }
    samples.sort((a, b) => a - b);
    const floor = samples[Math.floor(samples.length * FLOOR_PERCENTILE)] ?? 0;
    m.threshold = Math.max(floor * THRESHOLD_FACTOR, MIN_THRESHOLD);
    for (const l of [...calibratedListeners]) l();
  }

  return {
    async start() {
      const g = ++generation;
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
      } catch (e) {
        // Permission refused (or blocked for this site): the core shows a message.
        const name = (e as { name?: unknown } | null)?.name;
        if (name === 'NotAllowedError' || name === 'SecurityError') throw { kind: 'not-allowed' } satisfies MicError;
        throw e;
      }
      if (g !== generation) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      setRouteFromMic(stream.getAudioTracks()[0]?.label ?? '');
      const ac = audioContext();
      const source = ac.createMediaStreamSource(stream);
      const analyser = ac.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const m: Open = { stream, source, analyser, buf: new Float32Array(analyser.fftSize), threshold: null };
      open = m;
      void calibrate(m, g); // the mic is open: resolve now, and report calibration when done
    },
    stop() {
      generation++;
      watchFrom = null;
      stopPolling();
      if (open) {
        open.source.disconnect();
        for (const t of open.stream.getTracks()) t.stop();
        open = null;
      }
    },
    watchFrom(fromMs) {
      watchFrom = fromMs;
      armed = true;
      quietSince = null;
      startPolling();
    },
    onCalibrated(listener): Unsubscribe {
      calibratedListeners.add(listener);
      return () => calibratedListeners.delete(listener);
    },
    onVoiceOnset(listener): Unsubscribe {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
