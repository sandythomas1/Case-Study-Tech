// Word error rate for the speech bake-off (#20): how far a provider's transcript of a synthetic clip
// is from the script line the clip was made from. Only the counts leave this module.

export type WordErrors = Readonly<{ errors: number; words: number }>;

// Lowercased words with punctuation dropped. Apostrophes are removed rather than split on, so
// "don't" and "dont" match; any other non-letter, non-digit character separates words.
export function normalizeWords(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');
}

// The minimum number of word substitutions, deletions and insertions that turn the transcript into
// the reference, and the number of reference words.
export function wordErrors(reference: string, hypothesis: string): WordErrors {
  const expected = normalizeWords(reference);
  const heard = normalizeWords(hypothesis);
  // One row of the edit-distance table at a time: distances from a prefix of `expected` to each
  // prefix of `heard`.
  let previous = Array.from({ length: heard.length + 1 }, (_, j) => j);
  for (let i = 1; i <= expected.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= heard.length; j += 1) {
      const substitution = previous[j - 1] + (expected[i - 1] === heard[j - 1] ? 0 : 1);
      current.push(Math.min(substitution, previous[j] + 1, current[j - 1] + 1));
    }
    previous = current;
  }
  return { errors: previous[heard.length], words: expected.length };
}

// Total errors over total reference words across turns, or undefined with no reference words. A
// mean of per-turn rates would weight a two-word line like a twenty-word one.
export function corpusWer(turns: readonly WordErrors[]): number | undefined {
  const words = turns.reduce((sum, turn) => sum + turn.words, 0);
  if (words === 0) return undefined;
  return turns.reduce((sum, turn) => sum + turn.errors, 0) / words;
}
