import { useState } from 'react';
import type { Device } from '../core/device';

const WPM = 20;
const TONE_HZ = 600;
const DEMO_CHARACTER = 'K';

export function App({ device }: { device: Device }) {
  const [playing, setPlaying] = useState(false);

  async function play() {
    setPlaying(true);
    try {
      await device.audio.playCharacter(DEMO_CHARACTER, WPM, TONE_HZ);
    } finally {
      setPlaying(false);
    }
  }

  return (
    <main className="home">
      <h1>Copy That</h1>
      <button className="play" onClick={play} disabled={playing}>
        Play
      </button>
    </main>
  );
}
