import { useState, useSyncExternalStore } from 'react';
import type { Device } from '../core/device';
import { createSessionEngine, type SessionEngine, type ViewState } from '../core/engine';

const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s';

export function App({ device }: { device: Device }) {
  const [engine] = useState<SessionEngine>(() => createSessionEngine({ device }));
  const view = useSyncExternalStore(engine.subscribe, engine.getView);

  if (view.phase === 'idle') {
    return (
      <main className="home">
        <h1>Copy That</h1>
        <button className="play" onClick={() => engine.play()}>
          Play
        </button>
        <p className="limit">Time limit {seconds(view.timeLimitMs)}</p>
      </main>
    );
  }
  return <Session view={view} engine={engine} />;
}

function status(view: ViewState): string {
  switch (view.phase) {
    case 'ready':
      return 'Ready…';
    case 'playing':
      return 'Listen';
    case 'listening':
      return 'Say it';
    default:
      return '';
  }
}

function Session({ view, engine }: { view: ViewState; engine: SessionEngine }) {
  const { answer } = view;
  return (
    <main className="session">
      <p className="limit">Time limit {seconds(view.timeLimitMs)}</p>
      <div className="stage">
        {answer ? (
          <span className={answer.correct ? 'answer correct' : 'answer miss'}>{answer.character}</span>
        ) : (
          <span className="status">{status(view)}</span>
        )}
      </div>
      <button className="stop" onClick={() => engine.stop()}>
        Stop
      </button>
    </main>
  );
}
