// The Stats screen's session trend: accuracy and median TTR, one point per saved session, oldest
// at the left. Two strips share the session axis rather than one chart with two scales.
import type { TrendPoint } from '../core/progress';
import { percentOrDash, secondsOrDash } from './format';
import { trendLine, trendX, trendY, type TrendPlot } from './trendLine';
import { TTR_MARKS, TTR_SCALE_MS } from './ttrScale';

const WIDTH = 300;
const HEIGHT = 60;
const ACCURACY: TrendPlot = { width: WIDTH, height: HEIGHT, max: 1 };
/** The TTR strip is on the same scale as the median TTR chart; slower medians sit at the top. */
const TTR: TrendPlot = { width: WIDTH, height: HEIGHT, max: TTR_SCALE_MS };

export function SessionTrend({ trend }: { trend: TrendPoint[] }) {
  const latest = trend[trend.length - 1];
  return (
    <section className="panel-section session-trend">
      <h2>SESSION TREND</h2>
      {trend.length < 2 ? (
        <p className="note">The trend appears after a few sessions.</p>
      ) : (
        <>
          <Strip
            label="ACCURACY"
            reading={percentOrDash(latest.accuracy)}
            values={trend.map((p) => p.accuracy)}
            plot={ACCURACY}
            marks={[{ value: 0.9, label: '90%' }]}
            describe={`Accuracy over ${trend.length} sessions, latest ${percentOrDash(latest.accuracy)}`}
          />
          <Strip
            label="MEDIAN TTR"
            reading={secondsOrDash(latest.medianTtrMs)}
            values={trend.map((p) => p.medianTtrMs)}
            plot={TTR}
            marks={[
              { value: TTR_MARKS.instant.ms, label: TTR_MARKS.instant.label },
              { value: TTR_MARKS.limit.ms, label: TTR_MARKS.limit.label, limit: true },
            ]}
            describe={`Median TTR over ${trend.length} sessions`}
          />
          <p className="legend">OLDEST ◀ {trend.length} SESSIONS ▶ LATEST</p>
        </>
      )}
    </section>
  );
}

function Strip(props: {
  label: string;
  reading: string;
  values: (number | null)[];
  plot: TrendPlot;
  marks: { value: number; label: string; limit?: boolean }[];
  describe: string;
}) {
  const { values, plot } = props;
  return (
    <figure className="trend-strip">
      <figcaption>
        <span>{props.label}</span>
        <span className="trend-reading">{props.reading}</span>
      </figcaption>
      <div className="trend-plot">
        <svg viewBox={`0 0 ${plot.width} ${plot.height}`} preserveAspectRatio="none" role="img" aria-label={props.describe}>
          {props.marks.map((m) => (
            <line
              key={m.label}
              className={'trend-mark' + (m.limit ? ' limit' : '')}
              x1={0}
              x2={plot.width}
              y1={trendY(m.value, plot)}
              y2={trendY(m.value, plot)}
            />
          ))}
          {trendLine(values, plot).map((d) => (
            <path key={d} className="trend-line" d={d} />
          ))}
          {values.map((v, i) =>
            v === null ? null : (
              // A zero-length stroke with round caps: a dot that stays round when the plot stretches.
              <path key={i} className="trend-dot" d={`M${trendX(i, values.length, plot.width)},${trendY(v, plot)} h0`} />
            ),
          )}
        </svg>
        <div className="trend-marks" aria-hidden="true">
          {props.marks.map((m) => (
            <span key={m.label} style={{ top: `${(trendY(m.value, plot) / plot.height) * 100}%` }}>
              {m.label}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}
