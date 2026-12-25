import { useState, useSyncExternalStore } from 'react';
import type { Core } from '../core/app';
import type { Problem, SessionEngine, Summary, ViewState } from '../core/engine';
import { LESSONS, type Lesson } from '../core/lessons';
import { morseCode } from '../core/morse';
import type { CharacterProgress, Progress, TrendPoint } from '../core/progress';
import { SETTING_RANGES, type SavedSettings } from '../core/savedState';
import type { CharacterReport } from '../core/stats';
import { displayCharacter, isProsign } from './display';
import { Confusions } from './Confusions';
import { SessionTrend } from './SessionTrend';
import type { Confusion } from '../core/confusions';

// The "phosphor scope" look: a dark instrument panel with a round CRT screen as the centrepiece.

const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' s';
/** A TTR in seconds, or a dash when there is none. */
const secondsOrDash = (ms: number | null) => (ms === null ? '—' : seconds(ms));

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
      ⚠ {PROBLEM_MESSAGES[problem]}
    </p>
  ) : null;
}

/** A row of labelled instrument readouts. A boolean value is drawn as a lamp. */
function Readouts({ items }: { items: [label: string, value: string | boolean][] }) {
  return (
    <div className="readouts">
      {items.map(([label, value]) => (
        <div key={label} className="readout">
          <small>{label}</small>
          {typeof value === 'boolean' ? <i className={value ? 'lamp on' : 'lamp'} /> : <b>{value}</b>}
        </div>
      ))}
    </div>
  );
}

/**
 * A character's keying waveform: dit = 1 unit on, dah = 3, 1 unit off between elements; with no
 * code, a flat line. Only ever drawn after the answer: during the tone it would give the answer away.
 */
function Trace({ code, className }: { code: string | null; className: string }) {
  let d = 'M0 22 H100';
  if (code) {
    const u = 100 / (code.split('').reduce((n, s) => n + (s === '.' ? 1 : 3) + 1, 0) + 2);
    let x = u * 1.5;
    d = `M0 22 H${x}`;
    for (const s of code) {
      const w = (s === '.' ? 1 : 3) * u;
      d += ` V8 H${x + w} V22`;
      x += w + u;
      d += ` H${x}`;
    }
    d += ' H100';
  }
  return (
    <svg className={className} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function App({ engine, progress }: Core) {
  const view = useSyncExternalStore(engine.subscribe, engine.getView);
  const [screen, setScreen] = useState<'home' | 'stats' | 'settings'>('home');

  if (view.phase === 'idle' && screen === 'stats') {
    return (
      <StatsScreen
        stats={progress.characterStats()}
        confusions={progress.confusions()}
        trend={progress.sessionTrend()}
        onBack={() => setScreen('home')}
      />
    );
  }
  if (view.phase === 'idle' && screen === 'settings') {
    return <SettingsScreen progress={progress} onBack={() => setScreen('home')} />;
  }
  if (view.phase === 'idle') {
    const settings = progress.getSettings();
    return (
      <main className="page home">
        <Readouts
          items={[
            ['MEDIAN TTR', secondsOrDash(progress.recentMedianTtrMs())],
            ['WPM', String(settings.wpm)],
            ['TONE', String(settings.toneHz)],
          ]}
        />
        <div className="crt">
          <div className="graticule" />
          <Trace code={null} className="trace idle" />
          <div className="crt-text">
            <h1>COPY THAT</h1>
            <p>ICR TRAINER</p>
          </div>
        </div>
        <ProblemMessage problem={view.problem} />
        <button className="btn big" onClick={() => engine.play()}>
          ▶ PLAY
        </button>
        <nav className="row">
          <button className="btn" onClick={() => setScreen('stats')}>
            STATS
          </button>
          <button className="btn" onClick={() => setScreen('settings')}>
            SETTINGS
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
      return 'STARTING…';
    case 'ready':
      return 'READY…';
    case 'playing':
      return 'LISTEN';
    case 'listening':
      return 'SAY IT';
    case 'paused':
      return 'PAUSED';
    default:
      return '';
  }
}

function Session({ view, engine }: { view: ViewState; engine: SessionEngine }) {
  const { answer } = view;
  const paused = view.phase === 'paused';
  const transmitting = view.phase === 'playing';
  const crtState = answer ? (answer.correct ? 'correct' : 'miss') : transmitting ? 'transmitting' : '';
  return (
    <main className="page session">
      <Readouts
        items={[
          ['TX', transmitting],
          ['RX', view.phase === 'listening'],
        ]}
      />
      <ProblemMessage problem={view.problem} />
      <div className={`crt ${crtState}`}>
        <div className="graticule" />
        {/* Sweeps round the screen's edge over the 2 s answer limit (a CSS animation, restarted each trial). */}
        {view.timerBar && (
          <div key={view.timerBar.trial} className="sweep" style={{ animationDuration: `${view.timerBar.durationMs}ms` }} />
        )}
        {answer ? (
          <div className="answer" key={`${answer.character} ${answer.correct}`}>
            <span className={isProsign(answer.character) ? 'prosign' : undefined}>{displayCharacter(answer.character)}</span>
            <Trace code={morseCode(answer.character)} className="trace" />
          </div>
        ) : (
          <div className="crt-text">
            <p className="status">{status(view)}</p>
          </div>
        )}
      </div>
      <IWasRight view={view} engine={engine} />
      <div className="row">
        {paused ? (
          <button className="btn big" onClick={() => engine.play()}>
            ▶ PLAY
          </button>
        ) : (
          <button className="btn big" onClick={() => engine.pause()}>
            ❚❚ PAUSE
          </button>
        )}
        <button className="btn big dim" onClick={() => engine.stop()}>
          ■ STOP
        </button>
      </div>
    </main>
  );
}

function IWasRight({ view, engine }: { view: ViewState; engine: SessionEngine }) {
  return (
    <div className="i-was-right-slot">
      {view.iWasRightAvailable && (
        <button className="btn amber" onClick={() => engine.iWasRight()}>
          I WAS RIGHT
        </button>
      )}
    </div>
  );
}

function SummaryScreen({ view, summary, engine }: { view: ViewState; summary: Summary; engine: SessionEngine }) {
  const percent = summary.total ? Math.round((summary.correct / summary.total) * 100) : 0;
  const lines = [
    '> SESSION COMPLETE',
    `> COPIED ........ ${summary.correct}/${summary.total}  (${percent}%)`,
    `> MEDIAN TTR .... ${secondsOrDash(summary.medianTtrMs)}`,
    `> INSTANT ....... ${summary.percentInstant === null ? '—' : `${Math.round(summary.percentInstant)}%`}`,
    ...(summary.weakest.length > 0 ? [`> WEAKEST ....... ${summary.weakest.map(displayCharacter).join('  ')}`] : []),
  ];
  return (
    <main className="page summary">
      <h1 className="visually-hidden">Session done</h1>
      <pre className="printout">
        {/* Keyed by content, so an "I was right" on the summary reprints the changed line. */}
        {lines.map((line, i) => (
          <span key={line} style={{ animationDelay: `${i * 180}ms` }}>
            {line + '\n'}
          </span>
        ))}
        <span className="cursor" style={{ animationDelay: `${lines.length * 180}ms` }}>
          {'> _'}
        </span>
      </pre>
      <IWasRight view={view} engine={engine} />
      <button className="btn big" onClick={() => engine.closeSummary()}>
        DONE
      </button>
    </main>
  );
}

const percentOrDash = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);

/**
 * A matrix of characters lit by strength, in table order; characters in lessons that are off are
 * dimmed but can still be tapped. Tapping one shows its details in the panel above.
 */
function StatsScreen({
  stats,
  confusions,
  trend,
  onBack,
}: {
  stats: CharacterProgress[];
  confusions: Confusion[];
  trend: TrendPoint[];
  onBack: () => void;
}) {
  const [selected, setSelected] = useState(() => stats.find((s) => s.tried)?.character ?? stats[0].character);
  const s = stats.find((x) => x.character === selected)!;
  return (
    <main className="page stats">
      <h1 className="visually-hidden">Stats</h1>
      <section className="inspect" aria-live="polite">
        <span className={isProsign(s.character) ? 'inspect-char prosign' : 'inspect-char'}>{displayCharacter(s.character)}</span>
        <Trace code={morseCode(s.character)} className="trace small" />
        <Readouts
          items={[
            ['ACCURACY', percentOrDash(s.accuracy)],
            ['MEDIAN TTR', secondsOrDash(s.medianTtrMs)],
            ['STRENGTH', percentOrDash(s.tried ? s.strength : null)],
          ]}
        />
      </section>
      <ul className="matrix">
        {stats.map((x) => (
          <li key={x.character}>
            <button
              className={[x.tried ? '' : 'untried', x.lessonOn ? '' : 'off'].join(' ').trim() || undefined}
              aria-pressed={x.character === selected}
              style={{ ['--strength' as string]: x.strength }}
              onClick={() => setSelected(x.character)}
            >
              {displayCharacter(x.character)}
            </button>
          </li>
        ))}
      </ul>
      <p className="legend">BRIGHTER = STRONGER · TAP A CHARACTER</p>
      <TtrChart stats={stats} />
      <Confusions confusions={confusions} />
      <SessionTrend trend={trend} />
      <button className="btn" onClick={onBack}>
        ◀ BACK
      </button>
    </main>
  );
}

/** The chart's scale runs from 0 to this; slower medians are drawn at the end. */
const TTR_SCALE_MS = 2500;
const ttrPercent = (ms: number) => `${(Math.min(ms, TTR_SCALE_MS) / TTR_SCALE_MS) * 100}%`;

/** Each character's median TTR as a bar, against lines at 600 ms (instant) and 2 s (the limit). */
function TtrChart({ stats }: { stats: CharacterReport[] }) {
  const timed = stats.filter((x) => x.medianTtrMs !== null);
  return (
    <section className="panel-section ttr-chart">
      <h2>MEDIAN TTR</h2>
      {timed.length === 0 ? (
        <p className="note">No timed answers yet.</p>
      ) : (
        <div className="ttr-plot">
          <div className="ttr-overlay" aria-hidden="true">
            <span className="ttr-line" style={{ left: ttrPercent(600) }} />
            <span className="ttr-line limit" style={{ left: ttrPercent(2000) }} />
          </div>
          <ul>
            {timed.map((x) => (
              <li key={x.character} aria-label={`${displayCharacter(x.character)}: ${seconds(x.medianTtrMs!)}`}>
                <span className="ttr-char">{displayCharacter(x.character)}</span>
                <span className="ttr-track">
                  <span
                    className={'ttr-bar' + (x.medianTtrMs! <= 600 ? ' instant' : '')}
                    style={{ width: ttrPercent(x.medianTtrMs!) }}
                  />
                </span>
              </li>
            ))}
          </ul>
          <div className="ttr-axis" aria-hidden="true">
            <span style={{ left: ttrPercent(600) }}>0.6 s</span>
            <span style={{ left: ttrPercent(2000) }}>2 s</span>
          </div>
        </div>
      )}
    </section>
  );
}

/** A lesson's toggle label: "BC1.4 · L C D", prosigns with their overbar. */
const lessonLabel = (l: Lesson) => `${l.id} · ${l.characters.map(displayCharacter).join(' ')}`;
/** The Carousel's two blocks, BC1 and BC2. */
const LESSON_BLOCKS = ['BC1', 'BC2'].map((block) => ({ block, lessons: LESSONS.filter((l) => l.id.startsWith(`${block}.`)) }));

function SettingsScreen({ progress, onBack }: { progress: Progress; onBack: () => void }) {
  const [settings, setSettings] = useState<SavedSettings>(() => progress.getSettings());
  const change = (c: Partial<SavedSettings>) => setSettings(progress.changeSettings(c));
  const toggleLesson = (id: string, on: boolean) =>
    change({ lessons: on ? [...settings.lessons, id] : settings.lessons.filter((x) => x !== id) });
  const [revision, setRevision] = useState(0);

  return (
    <main className="page settings">
      <h1 className="visually-hidden">Settings</h1>
      <section className="knobs">
        <RangeSetting
          label="SPEED"
          unit="WPM"
          value={settings.wpm}
          range={SETTING_RANGES.wpm}
          onChange={(wpm) => change({ wpm })}
        />
        <RangeSetting
          label="TONE"
          unit="HZ"
          step={10}
          value={settings.toneHz}
          range={SETTING_RANGES.toneHz}
          onChange={(toneHz) => change({ toneHz })}
        />
        <RangeSetting
          label="SESSION"
          unit="MIN"
          value={settings.sessionMinutes}
          range={SETTING_RANGES.sessionMinutes}
          onChange={(sessionMinutes) => change({ sessionMinutes })}
        />
      </section>
      <section className="panel-section lessons">
        <h2>LICW BEGINNERS' CAROUSEL</h2>
        {LESSON_BLOCKS.map(({ block, lessons }) => (
          <fieldset key={block} className="lesson-block">
            <legend className="visually-hidden">{block}</legend>
            {lessons.map((l) => {
              const on = settings.lessons.includes(l.id);
              const locked = on && !progress.canTurnOffLesson(settings, l.id);
              return (
                <button
                  key={l.id}
                  role="switch"
                  aria-checked={on}
                  className="lesson-toggle"
                  disabled={locked}
                  onClick={() => toggleLesson(l.id, !on)}
                >
                  <i className={on ? 'lamp on' : 'lamp'} />
                  {lessonLabel(l)}
                </button>
              );
            })}
          </fieldset>
        ))}
        <p className="note">Changes apply from the next session.</p>
      </section>

      <MishearingList key={revision} progress={progress} />

      <section className="panel-section">
        <h2>PROGRESS</h2>
        <ResetProgress
          onReset={() => {
            progress.resetProgress();
            setRevision((r) => r + 1); // the "I was right" log is gone: refresh the suggestions
          }}
        />
      </section>

      <button className="btn" onClick={onBack}>
        ◀ BACK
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
    <section className="panel-section aliases">
      <h2>ACCEPTED MISHEARINGS</h2>
      <p className="note">Words the recognizer hears that count as the character.</p>
      {suggestions.length > 0 && (
        <ul className="alias-suggestions" aria-label="Suggestions">
          {suggestions.map((s) => (
            <li key={`${s.character} ${s.word}`}>
              <span>
                “{s.word}” → {displayCharacter(s.character)}, corrected {s.count} times
              </span>
              <button className="btn small amber" onClick={() => act(() => progress.addAlias(s.character, s.word))}>
                + ADD
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.length === 0 ? (
        <p className="note">None.</p>
      ) : (
        <dl className="alias-list">
          {list.map(({ character, aliases }) => (
            <div key={character} className="alias-row">
              <dt>{displayCharacter(character)}</dt>
              <dd>
                {aliases.map(({ word }) => (
                  <span key={word} className="alias">
                    {word}
                    <button
                      className="alias-remove"
                      aria-label={`Remove “${word}” for ${displayCharacter(character)}`}
                      onClick={() => act(() => progress.removeAlias(character, word))}
                    >
                      ✕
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
    <label className="knob">
      <small>{props.label}</small>
      <b>
        {props.value}
        <i>{props.unit}</i>
      </b>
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
        <p>Clear all character stats and the “I was right” log? Settings and aliases are kept.</p>
        <button
          className="btn danger solid"
          onClick={() => {
            onReset();
            setState('done');
          }}
        >
          RESET
        </button>
        <button className="btn" onClick={() => setState('idle')}>
          CANCEL
        </button>
      </div>
    );
  }
  return (
    <>
      <button className="btn danger" onClick={() => setState('confirming')}>
        RESET PROGRESS
      </button>
      {state === 'done' && <p className="note">Progress reset.</p>}
    </>
  );
}
