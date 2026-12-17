// Renders candidate "correct" sounds to WAV files, for comparing them by ear with ffplay.
// Usage: node spike/chime-test/render.mjs <out-dir> [toneHz=600] [wpm=25] [pauseS=0.9]
// Writes <id>.wav (the sound alone) and <id>-drill.wav (three trials: a Morse character,
// a pause where the Learner answers, the sound, then the next character).
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [outDir, toneHzArg = '600', wpmArg = '25', pauseArg = '0.9'] = process.argv.slice(2);
if (!outDir) {
  console.error('usage: node render.mjs <out-dir> [toneHz] [wpm] [pauseS]');
  process.exit(1);
}
const TONE_HZ = +toneHzArg, WPM = +wpmArg, PAUSE_S = +pauseArg;
const SR = 44100;
const TONE_LEVEL = 0.5; // the app's Morse tone level
const RAMP_S = 0.005;

/** A mix buffer that grows as sounds are added. Each voice is a function of time from its start. */
class Mix {
  constructor() { this.data = new Float32Array(SR * 2); }
  ensure(n) {
    if (n <= this.data.length) return;
    const d = new Float32Array(Math.max(n, this.data.length * 2));
    d.set(this.data); this.data = d;
  }
  /** Adds sample(i) for i in [0, n) starting at time t; returns the end time. */
  add(t, durS, sample) {
    const s0 = Math.round(t * SR), n = Math.ceil(durS * SR);
    this.ensure(s0 + n);
    for (let i = 0; i < n; i++) this.data[s0 + i] += sample(i);
    return t + durS;
  }
}

/** Phase-accumulating oscillator. */
function osc(type, hzAt) {
  let phase = 0;
  return (i) => {
    phase += hzAt(i) / SR;
    const p = phase % 1;
    if (type === 'sine') return Math.sin(2 * Math.PI * p);
    if (type === 'triangle') return 1 - 4 * Math.abs(p - 0.5);
    if (type === 'square') return p < 0.5 ? 1 : -1;
    throw new Error(type);
  };
}

/** Flat-envelope note, like the app's Morse tones and current chime. */
function flat(m, t, dur, hz, level = TONE_LEVEL) {
  const o = osc('sine', () => hz), r = RAMP_S * SR, n = dur * SR;
  m.add(t, dur, (i) => o(i) * level * Math.min(1, i / r, (n - i) / r));
  return t + dur;
}

/** Struck note: fast attack, exponential decay. partials: [ratio, amp, decayScale]; decay ≈ time to fall 60 dB. */
function struck(m, t, hz, { decay = 0.4, peak = 0.35, attack = 0.004, type = 'sine', partials = [[1, 1, 1]], filter } = {}) {
  let end = t;
  for (const [ratio, amp, dScale] of partials) {
    const d = decay * dScale, o = osc(type, () => hz * ratio), a = attack * SR, tau = (d / 6.9) * SR;
    const f = filter?.();
    const e = m.add(t, attack + d, (i) => {
      const env = i < a ? i / a : Math.exp(-(i - a) / tau);
      const x = o(i) * peak * amp * env;
      return f ? f(x) : x;
    });
    end = Math.max(end, e);
  }
  return end;
}

/** RBJ biquad (bandpass with 0 dB peak, or lowpass). */
function biquad(kind, freq, q) {
  const w = (2 * Math.PI * freq) / SR, al = Math.sin(w) / (2 * q), c = Math.cos(w);
  let b0, b1, b2;
  if (kind === 'bandpass') { b0 = al; b1 = 0; b2 = -al; } else { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

function noise(m, t, dur, { peak = 0.4, freq = 2000, q = 4 } = {}) {
  const f = biquad('bandpass', freq, q), tau = (dur / 5) * SR;
  return m.add(t, dur, (i) => f(Math.random() * 2 - 1) * peak * Math.exp(-i / tau));
}

const MARIMBA = [[1, 1, 1], [4, 0.25, 0.25], [10, 0.06, 0.1]];
const BELL = [[1, 1, 1], [2, 0.35, 0.6], [3, 0.15, 0.4], [4.2, 0.08, 0.3]];
const GLASS = [[1, 1, 1], [2.32, 0.4, 0.5], [4.25, 0.2, 0.3], [6.63, 0.08, 0.2]];

// Each takes (mix, t0, toneHz) and returns when it ends.
const CANDIDATES = [
  ['01-current', 'Current: two flat sine notes, E5 → A5', (m, t) => { flat(m, t, 0.1, 659); return flat(m, t + 0.12, 0.16, 880); }],
  ['02-bell-pair', 'Bell pair, E5 → A5 (same notes, struck)', (m, t) => {
    struck(m, t, 659, { decay: 0.35, peak: 0.28, partials: BELL });
    return struck(m, t + 0.09, 880, { decay: 0.5, peak: 0.3, partials: BELL });
  }],
  ['03-marimba', 'Marimba, one note (A5)', (m, t) => struck(m, t, 880, { decay: 0.28, peak: 0.45, partials: MARIMBA })],
  ['04-marimba-up', 'Marimba, up a fifth (C6 → G6)', (m, t) => {
    struck(m, t, 1047, { decay: 0.2, peak: 0.38, partials: MARIMBA });
    return struck(m, t + 0.08, 1568, { decay: 0.3, peak: 0.38, partials: MARIMBA });
  }],
  ['05-triad', 'Rising triad (C6 E6 G6)', (m, t) => {
    let e = t;
    [1047, 1319, 1568].forEach((hz, i) => { e = struck(m, t + i * 0.06, hz, { type: 'triangle', decay: 0.3, peak: 0.25 }); });
    return e;
  }],
  ['05b-triad-quiet', 'Rising triad, quieter (the one the app uses)', (m, t) => {
    let e = t;
    [1047, 1319, 1568].forEach((hz, i) => { e = struck(m, t + i * 0.06, hz, { type: 'triangle', decay: 0.3, peak: 0.18 }); });
    return e;
  }],
  ['06-glass', 'Glass ping (A6)', (m, t) => struck(m, t, 1760, { decay: 0.45, peak: 0.22, partials: GLASS })],
  ['07-soft-chord', 'Soft chord (A5 + E6 together)', (m, t) => {
    const a = struck(m, t, 880, { type: 'triangle', attack: 0.012, decay: 0.45, peak: 0.22 });
    return Math.max(a, struck(m, t, 1319, { type: 'triangle', attack: 0.012, decay: 0.4, peak: 0.16 }));
  }],
  ['08-tock', 'Woodblock tock', (m, t) => {
    noise(m, t, 0.03, { peak: 0.5, freq: 1800, q: 6 });
    return struck(m, t, 1100, { decay: 0.08, peak: 0.45 });
  }],
  ['09-pop', 'Bubble pop', (m, t) => {
    const sweep = 0.07 * SR, o = osc('sine', (i) => 400 * Math.pow(1400 / 400, Math.min(1, i / sweep)));
    const a = 0.005 * SR, hold = 0.03 * SR, tau = 0.025 * SR;
    return m.add(t, 0.15, (i) => o(i) * 0.45 * (i < a ? i / a : i < hold ? 1 : Math.exp(-(i - hold) / tau)));
  }],
  ['10-tone-relative', 'Follows the tone: a fifth then an octave above it', (m, t, hz) => {
    struck(m, t, hz * 1.5, { decay: 0.22, peak: 0.38, partials: MARIMBA });
    return struck(m, t + 0.08, hz * 2, { decay: 0.32, peak: 0.38, partials: MARIMBA });
  }],
  ['11-coin', 'Arcade coin (B5 → E6)', (m, t) => {
    const lp = () => biquad('lowpass', 3000, 0.707);
    struck(m, t, 988, { type: 'square', decay: 0.06, peak: 0.35, attack: 0.002, filter: lp });
    return struck(m, t + 0.06, 1319, { type: 'square', decay: 0.35, peak: 0.35, attack: 0.002, filter: lp });
  }],
];

const CODES = { K: '-.-', R: '.-.', S: '...', B: '-...', Q: '--.-' };
function morse(m, t, ch) {
  const dit = 1.2 / WPM;
  let e = t;
  for (const sym of CODES[ch]) { e = flat(m, t, sym === '.' ? dit : 3 * dit, TONE_HZ); t = e + dit; }
  return e;
}

function writeWav(path, mix, endS) {
  const n = Math.ceil((endS + 0.15) * SR), buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const x = mix.data[i] ?? 0;
    peak = Math.max(peak, Math.abs(x));
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2);
  }
  writeFileSync(path, buf);
  return peak;
}

mkdirSync(outDir, { recursive: true });
for (const [id, name, play] of CANDIDATES) {
  const alone = new Mix();
  const end = play(alone, 0.05, TONE_HZ);
  const peak = writeWav(join(outDir, `${id}.wav`), alone, end);

  const drill = new Mix();
  let t = 0.1;
  for (const ch of ['K', 'R', 'B']) { t = morse(drill, t, ch); t = play(drill, t + PAUSE_S, TONE_HZ) + 0.5; }
  writeWav(join(outDir, `${id}-drill.wav`), drill, t);

  console.log(`${id.padEnd(17)} ${String(Math.round((end - 0.05) * 1000)).padStart(4)} ms  peak ${peak.toFixed(2)}  ${name}`);
}
