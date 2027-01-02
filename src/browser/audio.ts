// Browser audio adapter: Web Audio oscillator tones, and the recorded spoken answers played through Web Audio.
import type { Audio } from '../core/device';
import { toneSchedule } from '../core/morse';
import { routeDelay } from './route';
import { loadSpokenAnswers, spokenAnswerClip } from './spokenAnswers';

const RAMP_S = 0.005; // ~5 ms attack/release to avoid clicks
const LEVEL = 0.5;
const LEAD_S = 0.05; // schedule slightly ahead so the first ramp isn't clipped

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };
type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

let ctx: AudioContext | null = null;
/** Sounds (oscillators and clips) started and not yet ended, so stop() can silence them. */
const active = new Set<AudioScheduledSourceNode>();

/**
 * The shared AudioContext. On iOS, `audioSession.type` must be 'play-and-record'
 * before the context is created, or tones obey the silent switch and fight the mic
 * for the audio route. Call first from a user gesture (e.g. the Play button).
 */
export function audioContext(): AudioContext {
  const nav = navigator as AudioSessionNavigator;
  if (nav.audioSession && nav.audioSession.type !== 'play-and-record') {
    try {
      nav.audioSession.type = 'play-and-record';
    } catch (e) {
      console.warn('audioSession failed', e);
    }
  }
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
    if (!Ctor) throw new Error('Web Audio is not available');
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Play a sequence of tones on one oscillator; resolves when the oscillator stops. */
function playTones(tones: { startS: number; durationS: number; hz: number }[]) {
  const ac = audioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  gain.gain.value = 0;
  osc.connect(gain).connect(ac.destination);
  const t0 = ac.currentTime + LEAD_S;
  let end = t0;
  for (const { startS, durationS, hz } of tones) {
    const s = t0 + startS;
    const e = s + durationS;
    osc.frequency.setValueAtTime(hz, s);
    gain.gain.setValueAtTime(0, s);
    gain.gain.linearRampToValueAtTime(LEVEL, s + RAMP_S);
    gain.gain.setValueAtTime(LEVEL, e - RAMP_S);
    gain.gain.linearRampToValueAtTime(0, e);
    end = Math.max(end, e);
  }
  osc.start(t0);
  osc.stop(end + 0.02);
  active.add(osc);
  return new Promise<void>((resolve) => {
    osc.onended = () => {
      active.delete(osc);
      osc.disconnect();
      gain.disconnect();
      resolve();
    };
  });
}

/**
 * One struck note: a 4 ms attack to `peak`, then an exponential decay that falls about
 * 60 dB over `decayS`. Resolves when the note stops.
 */
function playStruck({ startS, hz, decayS, peak }: { startS: number; hz: number; decayS: number; peak: number }) {
  const ac = audioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'triangle';
  osc.frequency.value = hz;
  const attackS = 0.004;
  const s = ac.currentTime + LEAD_S + startS;
  gain.gain.setValueAtTime(0, s);
  gain.gain.linearRampToValueAtTime(peak, s + attackS);
  gain.gain.setTargetAtTime(0, s + attackS, decayS / 6.9);
  osc.connect(gain).connect(ac.destination);
  osc.start(s);
  osc.stop(s + attackS + decayS);
  active.add(osc);
  return new Promise<void>((resolve) => {
    osc.onended = () => {
      active.delete(osc);
      osc.disconnect();
      gain.disconnect();
      resolve();
    };
  });
}

export function createBrowserAudio(): Audio {
  return {
    prepare() {
      audioContext();
    },
    loadSpokenAnswers() {
      return loadSpokenAnswers(audioContext());
    },
    async playCharacter(ch, wpm, hz) {
      const { tones } = toneSchedule(ch, wpm);
      await playTones(tones.map((t) => ({ startS: t.startMs / 1000, durationS: t.durationMs / 1000, hz })));
      // The oscillator has ended, but the sound is still on its way to the ear.
      const { outputMs } = routeDelay();
      if (outputMs > 0) await new Promise((resolve) => window.setTimeout(resolve, outputMs));
    },
    playChime() {
      // A quick rising triad (C6 E6 G6) of struck triangle-wave notes that ring out, so it
      // doesn't sound like a Morse element (a flat sine tone).
      return Promise.all(
        [1047, 1319, 1568].map((hz, i) => playStruck({ startS: i * 0.06, hz, decayS: 0.3, peak: 0.18 })),
      ).then(() => undefined);
    },
    playSpokenAnswer(ch, natoWords) {
      const buffer = spokenAnswerClip(ch, natoWords);
      if (!buffer) return Promise.resolve(); // not loaded: the engine never plays before they are
      const ac = audioContext();
      const src = ac.createBufferSource();
      src.buffer = buffer;
      src.connect(ac.destination);
      src.start();
      active.add(src);
      return new Promise<void>((resolve) => {
        src.onended = () => {
          active.delete(src);
          src.disconnect();
          resolve();
        };
      });
    },
    stop() {
      // Stopping fires each sound's 'ended', which resolves its promise.
      for (const node of [...active]) {
        try {
          node.stop();
        } catch {
          // not started yet or already stopped
        }
      }
    },
  };
}
