import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { ScreenHistory } from '../browser/screenHistory';
import type { Core } from '../core/app';
import type { Problem, SessionEngine, Summary, ViewState } from '../core/engine';
import { LESSON_BLOCKS, LESSONS, type Lesson } from '../core/lessons';
import { morseCode } from '../core/morse';
import type { CharacterProgress, Progress, TrendPoint } from '../core/progress';
import { SETTING_RANGES, type SavedSettings } from '../core/savedState';
import type { CharacterReport } from '../core/stats';
import { displayCharacter, isProsign } from './display';
import { Confusions } from './Confusions';
import { SessionTrend } from './SessionTrend';
import { TopBar } from './TopBar';
import { percentOrDash, seconds, secondsOrDash } from './format';
import { TTR_MARKS, TTR_SCALE_MS } from './ttrScale';
import type { Confusion } from '../core/confusions';

// The "phosphor scope" look: a dark instrument panel with a round CRT screen as the centrepiece.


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
 * "CQ" as bursts of tone on a flat line, in the baseline's viewBox units. Dah = 3 dits, gap between
 * elements = 1 dit, gap between letters = 3 dits. A real tone has far too many cycles to draw.
 */
function cqWaveform() {
  const y = 22;
  const dit = 2.7;
  const amplitude = 5.4;
  const cyclesPerDit = 3;
  const samplesPerDit = 36;
  const edge = 0.3; // how long a burst takes to rise and fall, in dits
  const lengths = ['C', 'Q'].map((ch) => [...morseCode(ch)].map((s) => (s === '.' ? 1 : 3)));
  const total = lengths.reduce((n, l) => n + l.reduce((m, len) => m + len, 0) + l.length - 1, 0) + 3;
  let x = (100 - total * dit) / 2;
  let line = 'M0 ' + y;
  let bursts = '';
  for (const letter of lengths) {
    for (const len of letter) {
      line += ` H${x.toFixed(2)}`;
      bursts += `M${x.toFixed(2)} ${y}`;
      for (let i = 1; i <= len * samplesPerDit; i++) {
        const t = i / samplesPerDit;
        const envelope = Math.min(1, t / edge, (len - t) / edge);
        const dy = amplitude * envelope * Math.sin(2 * Math.PI * cyclesPerDit * t);
        bursts += `L${(x + t * dit).toFixed(2)} ${(y - dy).toFixed(2)}`;
      }
      x += len * dit;
      line += ` M${x.toFixed(2)} ${y}`;
      x += dit;
    }
    x += 2 * dit;
  }
  return { line: line + ' H100', bursts };
}
const CQ_WAVEFORM = cqWaveform();

/**
 * The line on Home's CRT, with "CQ" on it as a sound waveform. Only decoration: everywhere else,
 * Morse is only ever heard (see DESIGN.md).
 */
function Baseline() {
  return (
    <svg className="baseline" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <path d={CQ_WAVEFORM.line} />
      <path className="bursts" d={CQ_WAVEFORM.bursts} />
    </svg>
  );
}

export function App({ engine, progress, screens }: Core & { screens: ScreenHistory }) {
  const view = useSyncExternalStore(engine.subscribe, engine.getView);
  const screen = useSyncExternalStore(screens.subscribe, screens.current);
  // Each screen opens at its top. The braces matter: in newer Chromium scrollTo returns a promise,
  // and React would take a returned value for the effect's clean-up and crash.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);

  if (view.phase === 'idle' && screen === 'stats') {
    return (
      <StatsScreen
        stats={progress.characterStats()}
        confusions={progress.confusions()}
        trend={progress.sessionTrend()}
        onPlayCharacter={(ch) => engine.previewCharacter(ch)}
        onBack={screens.back}
      />
    );
  }
  if (view.phase === 'idle' && screen === 'settings') {
    return <SettingsScreen progress={progress} onBack={screens.back} />;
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
          <Baseline />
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
          <button className="btn" onClick={() => screens.open('stats')}>
            STATS
          </button>
          <button className="btn" onClick={() => screens.open('settings')}>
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

/**
 * A matrix of characters lit by strength, in table order; characters in lessons that are off are
 * dimmed but can still be tapped. Tapping one shows its details in the panel above, where Play sounds it.
 */
function StatsScreen({
  stats,
  confusions,
  trend,
  onPlayCharacter,
  onBack,
}: {
  stats: CharacterProgress[];
  confusions: Confusion[];
  trend: TrendPoint[];
  onPlayCharacter: (ch: string) => void;
  onBack: () => void;
}) {
  const [selected, setSelected] = useState(() => stats.find((s) => s.tried)?.character ?? stats[0].character);
  const s = stats.find((x) => x.character === selected)!;
  return (
    <>
      <TopBar title="Stats" onBack={onBack} />
      <main className="page stats">
        <section className="inspect" aria-live="polite">
          <span className={isProsign(s.character) ? 'inspect-char prosign' : 'inspect-char'}>{displayCharacter(s.character)}</span>
          <button
            className="btn small"
            aria-label={`Play ${displayCharacter(s.character)}`}
            onClick={() => onPlayCharacter(s.character)}
          >
            ▶ PLAY
          </button>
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
      </main>
    </>
  );
}

const ttrPercent = (ms: number) => `${(Math.min(ms, TTR_SCALE_MS) / TTR_SCALE_MS) * 100}%`;

/** Each character's median TTR as a bar, against lines at the instant mark and the answer limit. */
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
            <span className="ttr-line" style={{ left: ttrPercent(TTR_MARKS.instant.ms) }} />
            <span className="ttr-line limit" style={{ left: ttrPercent(TTR_MARKS.limit.ms) }} />
          </div>
          <ul>
            {timed.map((x) => (
              <li key={x.character} aria-label={`${displayCharacter(x.character)}: ${seconds(x.medianTtrMs!)}`}>
                <span className="ttr-char">{displayCharacter(x.character)}</span>
                <span className="ttr-track">
                  <span
                    className={'ttr-bar' + (x.medianTtrMs! <= TTR_MARKS.instant.ms ? ' instant' : '')}
                    style={{ width: ttrPercent(x.medianTtrMs!) }}
                  />
                </span>
              </li>
            ))}
          </ul>
          <div className="ttr-axis" aria-hidden="true">
            <span style={{ left: ttrPercent(TTR_MARKS.instant.ms) }}>{TTR_MARKS.instant.label}</span>
            <span style={{ left: ttrPercent(TTR_MARKS.limit.ms) }}>{TTR_MARKS.limit.label}</span>
          </div>
        </div>
      )}
    </section>
  );
}

/** A lesson's toggle label: "BC1.4 · L C D", prosigns with their overbar. */
const lessonLabel = (l: Lesson) => `${l.id} · ${l.characters.map(displayCharacter).join(' ')}`;
/** The lessons grouped by Carousel block, in course order. */
const LESSONS_BY_BLOCK = LESSON_BLOCKS.map((block) => ({ block, lessons: LESSONS.filter((l) => l.block === block) }));

function SettingsScreen({ progress, onBack }: { progress: Progress; onBack: () => void }) {
  const [settings, setSettings] = useState<SavedSettings>(() => progress.getSettings());
  const change = (c: Partial<SavedSettings>) => setSettings(progress.changeSettings(c));
  const toggleLesson = (id: string, on: boolean) =>
    change({ lessons: on ? [...settings.lessons, id] : settings.lessons.filter((x) => x !== id) });
  const [revision, setRevision] = useState(0);

  return (
    <>
      <TopBar title="Settings" onBack={onBack} />
      <main className="page settings">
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
        <section className="panel-section">
          <h2 id="letter-speech">MISSED LETTERS ARE SPOKEN AS</h2>
          <div
            role="radiogroup"
            aria-labelledby="letter-speech"
            aria-describedby="letter-speech-note"
            className="split-choice"
          >
            {[
              { natoWords: false, label: 'LETTER NAME', example: '“K”' },
              { natoWords: true, label: 'NATO WORD', example: '“Kilo”' },
            ].map(({ natoWords, label, example }) => {
              const chosen = settings.natoWords === natoWords;
              return (
                <label key={label}>
                  <input
                    type="radio"
                    name="letter-speech"
                    className="visually-hidden"
                    checked={chosen}
                    onChange={() => change({ natoWords })}
                  />
                  <i className={chosen ? 'lamp on' : 'lamp'} />
                  <span>
                    {label} <small>{example}</small>
                  </span>
                </label>
              );
            })}
          </div>
          <p className="note" id="letter-speech-note">
            The app says the answer after a miss. You can answer either way.
          </p>
        </section>
        <section className="panel-section lessons">
          <h2>CHARACTERS TO PRACTICE</h2>
          <p className="note">
            Turn on one or more lessons from the Long Island CW Club (LICW) Beginners' Carousel.
          </p>
          {LESSONS_BY_BLOCK.map(({ block, lessons }) => (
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
                    className="lamp-toggle"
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
      </main>
    </>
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
