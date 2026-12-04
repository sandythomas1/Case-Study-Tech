import { median, nearestRank, summarize } from '../../src/bench/percentiles';

describe('nearest-rank percentiles', () => {
  it('has no percentile for no values', () => {
    expect(nearestRank([], 50)).toBeUndefined();
    expect(nearestRank([], 95)).toBeUndefined();
  });

  it('returns the only value for every percentile of a single value', () => {
    expect(nearestRank([42], 1)).toBe(42);
    expect(nearestRank([42], 50)).toBe(42);
    expect(nearestRank([42], 95)).toBe(42);
    expect(nearestRank([42], 100)).toBe(42);
  });

  it('picks an observed value, never an interpolated one', () => {
    // n = 4: p50 is rank ceil(2) = 2, so 20, not the interpolated 25.
    expect(nearestRank([40, 10, 30, 20], 50)).toBe(20);
  });

  it('uses rank ceil(p / 100 × n), counted from 1', () => {
    const values = Array.from({ length: 30 }, (_, i) => 30 - i); // 30..1, unsorted
    expect(nearestRank(values, 50)).toBe(15); // ceil(15) = 15
    expect(nearestRank(values, 95)).toBe(29); // ceil(28.5) = 29
    expect(nearestRank(values, 100)).toBe(30);
  });

  it('lands exactly on a whole rank without floating-point drift', () => {
    const values = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(nearestRank(values, 95)).toBe(19); // 95 × 20 / 100 = 19 exactly
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(nearestRank(hundred, 95)).toBe(95);
  });

  it('handles ties', () => {
    expect(nearestRank([5, 5, 5, 5], 50)).toBe(5);
    expect(nearestRank([1, 7, 7, 7, 9], 50)).toBe(7);
    expect(nearestRank([1, 7, 7, 7, 9], 95)).toBe(9);
  });

  it('does not reorder the caller’s values', () => {
    const values = [3, 1, 2];
    nearestRank(values, 50);
    expect(values).toEqual([3, 1, 2]);
  });

  it.each([0, -5, 100.5, Number.NaN])('refuses the percentile %p', (p) => {
    expect(() => nearestRank([1, 2], p)).toThrow(RangeError);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])('refuses a value of %p', (bad) => {
    expect(() => nearestRank([1, bad], 50)).toThrow(RangeError);
  });

  it('gives the median as the nearest-rank p50', () => {
    expect(median([9, 1, 5])).toBe(5);
    expect(median([])).toBeUndefined();
  });

  it('summarizes n, p50 and p95, with null for no values', () => {
    expect(summarize([])).toEqual({ n: 0, p50: null, p95: null });
    expect(summarize([7])).toEqual({ n: 1, p50: 7, p95: 7 });
    expect(summarize([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual({ n: 10, p50: 5, p95: 10 });
  });
});
