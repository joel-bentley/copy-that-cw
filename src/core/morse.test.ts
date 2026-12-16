import { describe, expect, it } from 'vitest';
import { ditMs, morseCode, toneSchedule } from './morse';

describe('morseCode', () => {
  it('maps letters to their code', () => {
    expect(morseCode('A')).toBe('.-');
    expect(morseCode('B')).toBe('-...');
    expect(morseCode('Q')).toBe('--.-');
  });

  it('maps digits and the four symbols', () => {
    expect(morseCode('0')).toBe('-----');
    expect(morseCode('9')).toBe('----.');
    expect(morseCode('.')).toBe('.-.-.-');
    expect(morseCode(',')).toBe('--..--');
    expect(morseCode('/')).toBe('-..-.');
    expect(morseCode('?')).toBe('..--..');
  });

  it('rejects characters it has no code for', () => {
    expect(() => morseCode('!')).toThrow();
  });
});

describe('ditMs', () => {
  it('is 1200 / WPM milliseconds', () => {
    expect(ditMs(20)).toBe(60);
    expect(ditMs(5)).toBe(240);
    expect(ditMs(40)).toBe(30);
  });
});

describe('toneSchedule', () => {
  it('lays out dits and dahs with one-dit gaps at 20 WPM', () => {
    // A = .-  → dit (60) gap (60) dah (180)
    expect(toneSchedule('A', 20)).toEqual({
      tones: [
        { startMs: 0, durationMs: 60 },
        { startMs: 120, durationMs: 180 },
      ],
      totalMs: 300,
    });
  });

  it('has no trailing gap after the last element', () => {
    // E = . at 10 WPM → one 120 ms dit
    expect(toneSchedule('E', 10)).toEqual({ tones: [{ startMs: 0, durationMs: 120 }], totalMs: 120 });
  });

  it('times a long character end to end', () => {
    // 0 = ----- at 20 WPM: 5 dahs (900) + 4 gaps (240)
    expect(toneSchedule('0', 20).totalMs).toBe(1140);
  });
});
