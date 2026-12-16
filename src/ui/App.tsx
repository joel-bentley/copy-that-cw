import { useEffect, useState, useSyncExternalStore } from 'react';
import { onAppBackgrounded } from '../browser/lifecycle';
import type { Device } from '../core/device';
import { createSessionEngine, type Problem, type SessionEngine, type Summary, type ViewState } from '../core/engine';

const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s';

const PROBLEM_MESSAGES: Record<Problem, string> = {
  'recognizer-stopped': 'Speech recognition stopped – check connection, then press Play',
  'speech-unavailable':
    'Speech recognition isn’t available. On iPhone, turn on Dictation in iOS Settings (General › Keyboard), then press Play.',
  'mic-denied': 'Microphone access needed. Allow the microphone for this site in your settings, then press Play.',
};

function ProblemMessage({ problem }: { problem: Problem | null }) {
  return problem ? (
    <p className="problem" role="alert">
      {PROBLEM_MESSAGES[problem]}
    </p>
  ) : null;
}

export function App({ device }: { device: Device }) {
  const [engine] = useState<SessionEngine>(() => createSessionEngine({ device }));
  const view = useSyncExternalStore(engine.subscribe, engine.getView);
  useEffect(() => onAppBackgrounded(() => engine.appBackgrounded()), [engine]);

  if (view.phase === 'idle') {
    return (
      <main className="home">
        <h1>Copy That</h1>
        <ProblemMessage problem={view.problem} />
        <button className="play" onClick={() => engine.play()}>
          Play
        </button>
        <p className="limit">Time limit {seconds(view.timeLimitMs)}</p>
      </main>
    );
  }
  if (view.phase === 'summary' && view.summary) {
    return <SummaryScreen summary={view.summary} onDone={() => engine.closeSummary()} />;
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
    case 'paused':
      return 'Paused';
    default:
      return '';
  }
}

function Session({ view, engine }: { view: ViewState; engine: SessionEngine }) {
  const { answer } = view;
  const paused = view.phase === 'paused';
  return (
    <main className="session">
      <p className="limit">Time limit {seconds(view.timeLimitMs)}</p>
      <ProblemMessage problem={view.problem} />
      <div className="stage">
        {answer ? (
          <span className={answer.correct ? 'answer correct' : 'answer miss'}>{answer.character}</span>
        ) : (
          <span className="status">{status(view)}</span>
        )}
      </div>
      <div className="i-was-right-slot">
        {view.iWasRightAvailable && (
          <button className="i-was-right" onClick={() => engine.iWasRight()}>
            I was right
          </button>
        )}
      </div>
      <div className="controls">
        {paused ? (
          <button className="play" onClick={() => engine.play()}>
            Play
          </button>
        ) : (
          <button className="pause" onClick={() => engine.pause()}>
            Pause
          </button>
        )}
        <button className="stop" onClick={() => engine.stop()}>
          Stop
        </button>
      </div>
    </main>
  );
}

function SummaryScreen({ summary, onDone }: { summary: Summary; onDone: () => void }) {
  return (
    <main className="summary">
      <h1>Session done</h1>
      <p className="score">
        {summary.correct} / {summary.total} correct
      </p>
      <p className="limit">
        Time limit {seconds(summary.startTimeLimitMs)} → {seconds(summary.endTimeLimitMs)}
      </p>
      {/* Weakest characters: filled in by ticket 07. */}
      {summary.weakest.length > 0 && <p className="weakest">Weakest: {summary.weakest.join(' ')}</p>}
      <button className="play" onClick={onDone}>
        Done
      </button>
    </main>
  );
}
