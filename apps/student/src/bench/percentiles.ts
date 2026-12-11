// Nearest-rank percentiles for the speech bake-off (#20). Nearest rank always reports a value that
// was actually measured, never one interpolated between two turns.

function checkPercentile(percentile: number) {
  if (!(percentile > 0 && percentile <= 100)) throw new RangeError('A percentile must be above 0 and at most 100.');
}

function checkValues(values: readonly number[]) {
  if (!values.every(Number.isFinite)) throw new RangeError('Every value must be a finite number.');
}

// The value at rank ceil(p / 100 × n) of the sorted values, counted from 1, or undefined for none.
export function nearestRank(values: readonly number[], percentile: number): number | undefined {
  checkPercentile(percentile);
  checkValues(values);
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  // p × n is multiplied before dividing, so a whole rank such as 95 × 20 / 100 stays exact.
  const rank = Math.max(1, Math.ceil((percentile * sorted.length) / 100));
  return sorted[rank - 1];
}

export const median = (values: readonly number[]) => nearestRank(values, 50);

export type Summary = Readonly<{ n: number; p50: number | null; p95: number | null }>;

// n, p50 and p95, with null where there are no values, so the summary serializes to JSON as is.
export function summarize(values: readonly number[]): Summary {
  return { n: values.length, p50: nearestRank(values, 50) ?? null, p95: nearestRank(values, 95) ?? null };
}
