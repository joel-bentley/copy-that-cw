import { useState, useSyncExternalStore } from 'react';
import type { Core } from '../core/app';
import type { Problem, SessionEngine, Summary, ViewState } from '../core/engine';
import type { Group } from '../core/forms';
import type { Progress } from '../core/progress';
import { SETTING_RANGES, type SavedSettings } from '../core/savedState';
import type { CharacterReport } from '../core/stats';

const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s';

function TimeLimit({ ms }: { ms: number }) {
  return <p className="limit">Time limit {seconds(ms)}</p>;
}

const PROBLEM_MESSAGES: Record<Problem, string> = {
  'recognizer-stopped': 'Speech recognition stopped – check connection, then press Play',
  'speech-unavailable':
    'Speech recognition isn’t available. On iPhone, turn on Dictation in iOS Settings (General › Keyboard), then press Play.',
  'mic-denied': 'Microphone access needed. Allow the microphone for this site in your settings, then press Play.',
  'spoken-answers-unavailable': 'Couldn’t load the spoken answers – check your connection, then press Play',
};

function ProblemMessage({ problem }: { problem: Problem | null }) {
  return problem ? (
    <p className="problem" role="alert">
      {PROBLEM_MESSAGES[problem]}
    </p>
  ) : null;
}

export function App({ engine, progress }: Core) {
  const view = useSyncExternalStore(engine.subscribe, engine.getView);
  const [screen, setScreen] = useState<'home' | 'stats' | 'settings'>('home');

  if (view.phase === 'idle' && screen === 'stats') {
    return <StatsScreen stats={progress.characterStats()} onBack={() => setScreen('home')} />;
  }
  if (view.phase === 'idle' && screen === 'settings') {
    return <SettingsScreen progress={progress} onBack={() => setScreen('home')} />;
  }
  if (view.phase === 'idle') {
    return (
      <main className="home">
        <h1>Copy That</h1>
        <ProblemMessage problem={view.problem} />
        <button className="play" onClick={() => engine.play()}>
          Play
        </button>
        <TimeLimit ms={view.timeLimitMs} />
        <nav className="links">
          <button className="link" onClick={() => setScreen('stats')}>
            Stats
          </button>
          <button className="link" onClick={() => setScreen('settings')}>
            Settings
          </button>
        </nav>
      </main>
    );
  }
  if (view.phase === 'summary' && view.summary) {
    return <SummaryScreen view={view} summary={view.summary} engine={engine} />;
  }
  return <Session view={view} engine={engine} />;
}

function status(view: ViewState): string {
  switch (view.phase) {
    case 'starting':
      return 'Starting…';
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

/** Empties over the time limit while the app listens for an answer (a CSS animation, restarted each trial). */
function TimerBar({ bar }: { bar: ViewState['timerBar'] }) {
  return (
    <div className="timer-bar" aria-hidden="true">
      {bar && <div key={bar.trial} className="timer-bar-fill" style={{ animationDuration: `${bar.durationMs}ms` }} />}
    </div>
  );
}

function Session({ view, engine }: { view: ViewState; engine: SessionEngine }) {
  const { answer } = view;
  const paused = view.phase === 'paused';
  return (
    <main className="session">
      <TimeLimit ms={view.timeLimitMs} />
      <TimerBar bar={view.timerBar} />
      <ProblemMessage problem={view.problem} />
      <div className="stage">
        {answer ? (
          <span className={answer.correct ? 'answer correct' : 'answer miss'}>{answer.character}</span>
        ) : (
          <span className="status">{status(view)}</span>
        )}
      </div>
      <IWasRight view={view} engine={engine} />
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

function IWasRight({ view, engine }: { view: ViewState; engine: SessionEngine }) {
  return (
    <div className="i-was-right-slot">
      {view.iWasRightAvailable && (
        <button className="i-was-right" onClick={() => engine.iWasRight()}>
          I was right
        </button>
      )}
    </div>
  );
}

function SummaryScreen({ view, summary, engine }: { view: ViewState; summary: Summary; engine: SessionEngine }) {
  return (
    <main className="summary">
      <h1>Session done</h1>
      <p className="score">
        {summary.correct} / {summary.total} correct
      </p>
      <p className="limit">
        Time limit {seconds(summary.startTimeLimitMs)} → {seconds(summary.endTimeLimitMs)}
      </p>
      {summary.weakest.length > 0 && <p className="weakest">Weakest: {summary.weakest.join(' ')}</p>}
      <IWasRight view={view} engine={engine} />
      <button className="play" onClick={() => engine.closeSummary()}>
        Done
      </button>
    </main>
  );
}

/** Red (weak) through amber to green (strong). */
const strengthColor = (strength: number) => `hsl(${Math.round(strength * 120)} 70% 42%)`;

function StatsScreen({ stats, onBack }: { stats: CharacterReport[]; onBack: () => void }) {
  return (
    <main className="stats">
      <h1>Stats</h1>
      <ul className="stats-grid">
        {stats.map((s) => (
          <li
            key={s.character}
            className={s.tried ? 'cell' : 'cell untried'}
            style={s.strength === null ? undefined : { background: strengthColor(s.strength) }}
          >
            <span className="cell-char">{s.character}</span>
            <span className="cell-detail">{s.accuracy === null ? '—' : `${Math.round(s.accuracy * 100)}%`}</span>
            <span className="cell-detail">{s.averageResponseMs === null ? '—' : seconds(s.averageResponseMs)}</span>
          </li>
        ))}
      </ul>
      <button className="play" onClick={onBack}>
        Back
      </button>
    </main>
  );
}

const GROUP_LABELS: Record<Group, string> = { letters: 'Letters', numbers: 'Numbers', symbols: 'Symbols' };

function SettingsScreen({ progress, onBack }: { progress: Progress; onBack: () => void }) {
  const [settings, setSettings] = useState<SavedSettings>(() => progress.getSettings());
  const change = (c: Partial<SavedSettings>) => setSettings(progress.changeSettings(c));
  const toggleGroup = (g: Group, on: boolean) =>
    change({ groups: on ? [...settings.groups, g] : settings.groups.filter((x) => x !== g) });
  const [revision, setRevision] = useState(0);

  return (
    <main className="settings">
      <h1>Settings</h1>
      <section>
        <RangeSetting
          label="Character speed"
          unit="WPM"
          value={settings.wpm}
          range={SETTING_RANGES.wpm}
          onChange={(wpm) => change({ wpm })}
        />
        <RangeSetting
          label="Tone"
          unit="Hz"
          step={10}
          value={settings.toneHz}
          range={SETTING_RANGES.toneHz}
          onChange={(toneHz) => change({ toneHz })}
        />
        <RangeSetting
          label="Session length"
          unit="min"
          value={settings.sessionMinutes}
          range={SETTING_RANGES.sessionMinutes}
          onChange={(sessionMinutes) => change({ sessionMinutes })}
        />
        <fieldset className="groups">
          <legend>Characters</legend>
          {(Object.keys(GROUP_LABELS) as Group[]).map((g) => {
            const on = settings.groups.includes(g);
            const locked = on && !progress.canTurnOffGroup(settings, g);
            return (
              <label key={g}>
                <input
                  type="checkbox"
                  role="switch"
                  checked={on}
                  disabled={locked}
                  onChange={(e) => toggleGroup(g, e.target.checked)}
                />
                {GROUP_LABELS[g]}
              </label>
            );
          })}
        </fieldset>
      </section>

      <MishearingList key={revision} progress={progress} />

      <section>
        <h2>Progress</h2>
        <ResetProgress
          onReset={() => {
            progress.resetProgress();
            setRevision((r) => r + 1); // the "I was right" log is gone: refresh the suggestions
          }}
        />
      </section>

      <button className="play" onClick={onBack}>
        Back
      </button>
    </main>
  );
}

/** Accepted mishearings by character (each removable) and suggestions from "I was right" corrections. */
function MishearingList({ progress }: { progress: Progress }) {
  const read = () => ({ list: progress.aliasList(), suggestions: progress.aliasSuggestions() });
  const [{ list, suggestions }, setState] = useState(read);
  const act = (fn: () => void) => {
    fn();
    setState(read());
  };

  return (
    <section className="aliases">
      <h2>Accepted mishearings</h2>
      <p className="aliases-note">Words the recognizer hears that count as the character.</p>
      {suggestions.length > 0 && (
        <ul className="alias-suggestions" aria-label="Suggestions">
          {suggestions.map((s) => (
            <li key={`${s.character} ${s.word}`}>
              <span>
                “{s.word}” → <strong>{s.character}</strong>, corrected {s.count} times
              </span>
              <button className="alias-add" onClick={() => act(() => progress.addAlias(s.character, s.word))}>
                Add
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.length === 0 ? (
        <p className="aliases-note">None.</p>
      ) : (
        <dl className="alias-list">
          {list.map(({ character, aliases }) => (
            <div key={character} className="alias-row">
              <dt>{character}</dt>
              <dd>
                {aliases.map(({ word }) => (
                  <span key={word} className="alias">
                    {word}
                    <button
                      className="alias-remove"
                      aria-label={`Remove “${word}” for ${character}`}
                      onClick={() => act(() => progress.removeAlias(character, word))}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function RangeSetting(props: {
  label: string;
  unit: string;
  value: number;
  range: { min: number; max: number };
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="setting">
      <span>{props.label}</span>
      <span className="setting-value">
        {props.value} {props.unit}
      </span>
      <input
        type="range"
        min={props.range.min}
        max={props.range.max}
        step={props.step ?? 1}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  );
}

function ResetProgress({ onReset }: { onReset: () => void }) {
  const [state, setState] = useState<'idle' | 'confirming' | 'done'>('idle');
  if (state === 'confirming') {
    return (
      <div className="reset-confirm" role="alertdialog" aria-label="Reset progress">
        <p>Clear all character stats, the time limit and the “I was right” log? Settings and aliases are kept.</p>
        <button
          className="reset confirm"
          onClick={() => {
            onReset();
            setState('done');
          }}
        >
          Reset
        </button>
        <button className="link" onClick={() => setState('idle')}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <>
      <button className="reset" onClick={() => setState('confirming')}>
        Reset progress
      </button>
      {state === 'done' && <p className="limit">Progress reset.</p>}
    </>
  );
}
