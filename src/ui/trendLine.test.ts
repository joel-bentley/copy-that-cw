import { describe, expect, it } from 'vitest';
import { trendLine } from './trendLine';

// A 100 × 50 plot: x runs over the sessions, y from `max` at the top to 0 at the bottom.
const plot = { width: 100, height: 50, max: 2 };

describe('session trend lines', () => {
  it('spreads the sessions oldest to newest across the width, scaled to the height', () => {
    expect(trendLine([0, 1, 2], plot)).toEqual(['M0,50 L50,25 L100,0']);
  });

  it('leaves a gap where a session has no value, not a zero', () => {
    expect(trendLine([1, 2, null, 1, 0], plot)).toEqual(['M0,25 L25,0', 'M75,25 L100,50']);
  });

  it('draws values above the scale at the top', () => {
    expect(trendLine([4, 1], plot)).toEqual(['M0,0 L100,25']);
  });
});
