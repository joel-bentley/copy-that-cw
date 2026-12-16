// Browser audio adapter: Web Audio oscillator tones and speechSynthesis.
import type { Audio } from '../core/device';
import { toneSchedule } from '../core/morse';

const RAMP_S = 0.005; // ~5 ms attack/release to avoid clicks
const LEVEL = 0.5;
const LEAD_S = 0.05; // schedule slightly ahead so the first ramp isn't clipped

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };
type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

let ctx: AudioContext | null = null;
/** Oscillators started and not yet ended, so stop() can silence them. */
const active = new Set<OscillatorNode>();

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
function playTones(tones: { startS: number; durationS: number; hz: number }[], type: OscillatorType = 'sine') {
  const ac = audioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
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

export function createBrowserAudio(): Audio {
  return {
    prepare() {
      audioContext();
      // iOS only lets speechSynthesis talk later if it first spoke inside a user gesture.
      if ('speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance('');
        u.volume = 0;
        speechSynthesis.speak(u);
      }
    },
    playCharacter(ch, wpm, hz) {
      const { tones } = toneSchedule(ch, wpm);
      return playTones(tones.map((t) => ({ startS: t.startMs / 1000, durationS: t.durationMs / 1000, hz })));
    },
    playChime() {
      // Two rising notes (E5 → A5).
      return playTones([
        { startS: 0, durationS: 0.1, hz: 659 },
        { startS: 0.12, durationS: 0.16, hz: 880 },
      ]);
    },
    playBuzz() {
      return playTones([{ startS: 0, durationS: 0.3, hz: 150 }], 'square');
    },
    speak(text) {
      return new Promise<void>((resolve) => {
        if (!('speechSynthesis' in window)) return resolve();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'en-US';
        u.onend = () => resolve();
        u.onerror = () => resolve();
        speechSynthesis.speak(u);
      });
    },
    stop() {
      // Stopping fires each oscillator's 'ended'; cancelling fires the utterance's end/error.
      for (const osc of [...active]) {
        try {
          osc.stop();
        } catch {
          // not started yet or already stopped
        }
      }
      if ('speechSynthesis' in window) speechSynthesis.cancel();
    },
  };
}
