import { describe, expect, it } from 'vitest';
import { BLUETOOTH, delayForMic, NOT_BLUETOOTH } from './route';

describe('audio route delay from the mic label', () => {
  it.each(['AirPods', "Sam's AirPods Pro", 'Bluetooth headset', 'WH-1000XM5', 'Sam’s buds'])('%s is Bluetooth', (label) => {
    expect(delayForMic(label)).toBe(BLUETOOTH);
  });

  it.each(['iPhone Microphone', 'Headset Microphone', 'Wired headset', 'Speakerphone', 'USB audio', 'Default', ''])(
    '"%s" is not Bluetooth',
    (label) => {
      expect(delayForMic(label)).toBe(NOT_BLUETOOTH);
    },
  );
});
