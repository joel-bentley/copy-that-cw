// The session trend's lines: SVG path data for a series of per-session values.

export interface TrendPlot {
  width: number;
  height: number;
  /** The value drawn at the top; larger values are drawn there too. */
  max: number;
}

/** Where session `i` of `count` sits across the plot, oldest at the left. */
export const trendX = (i: number, count: number, width: number) => (count < 2 ? width / 2 : (i / (count - 1)) * width);

/** Where `value` sits up the plot, 0 at the bottom. */
export const trendY = (value: number, { height, max }: TrendPlot) => height - (Math.min(value, max) / max) * height;

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * One SVG path per run of sessions that have a value, oldest to newest: a session with no value
 * (null) breaks the line, leaving a gap rather than dropping to zero.
 */
export function trendLine(values: readonly (number | null)[], plot: TrendPlot): string[] {
  const paths: string[] = [];
  let current: string[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (current.length > 0) paths.push(current.join(' '));
      current = [];
      return;
    }
    const point = `${round(trendX(i, values.length, plot.width))},${round(trendY(v, plot))}`;
    current.push((current.length === 0 ? 'M' : 'L') + point);
  });
  if (current.length > 0) paths.push(current.join(' '));
  return paths;
}
