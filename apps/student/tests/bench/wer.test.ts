import { corpusWer, normalizeWords, wordErrors } from '../../src/bench/wer';

describe('word normalization', () => {
  it('lowercases, drops punctuation and apostrophes, and splits on any spacing', () => {
    expect(normalizeWords("  Hi, thanks for coming!  It's   OK.\n")).toEqual(['hi', 'thanks', 'for', 'coming', 'its', 'ok']);
  });

  it('treats typographic apostrophes like plain ones', () => {
    expect(normalizeWords('don’t')).toEqual(normalizeWords("don't"));
  });

  it('splits hyphenated words', () => {
    expect(normalizeWords('check-in')).toEqual(['check', 'in']);
  });

  it('gives no words for empty or punctuation-only text', () => {
    expect(normalizeWords('')).toEqual([]);
    expect(normalizeWords(' ... ?! ')).toEqual([]);
  });
});

describe('word errors', () => {
  it('counts nothing for a perfect transcript, ignoring case and punctuation', () => {
    expect(wordErrors('What brings you here?', 'what brings you here')).toEqual({ errors: 0, words: 4 });
  });

  it('counts a substitution, a deletion and an insertion once each', () => {
    expect(wordErrors('a b c d', 'a x c d')).toEqual({ errors: 1, words: 4 });
    expect(wordErrors('a b c d', 'a c d')).toEqual({ errors: 1, words: 4 });
    expect(wordErrors('a b c d', 'a b c d e')).toEqual({ errors: 1, words: 4 });
  });

  it('counts every reference word as deleted for an empty transcript', () => {
    expect(wordErrors('one two three', '')).toEqual({ errors: 3, words: 3 });
  });

  it('counts every transcript word as inserted for an empty reference', () => {
    expect(wordErrors('', 'extra words')).toEqual({ errors: 2, words: 0 });
    expect(wordErrors('', '')).toEqual({ errors: 0, words: 0 });
  });

  it('uses the minimum edit distance', () => {
    // Shifting by one word is one deletion plus one insertion, not four substitutions.
    expect(wordErrors('a b c d', 'b c d e')).toEqual({ errors: 2, words: 4 });
  });

  it('handles repeated words (ties in the alignment)', () => {
    expect(wordErrors('the the the', 'the the')).toEqual({ errors: 1, words: 3 });
  });
});

describe('corpus WER', () => {
  it('has no rate without reference words', () => {
    expect(corpusWer([])).toBeUndefined();
    expect(corpusWer([{ errors: 2, words: 0 }])).toBeUndefined();
  });

  it('is the total errors over the total reference words, not a mean of per-turn rates', () => {
    // Per-turn rates 1/2 and 0/8 average to 0.25; the corpus rate is 1/10.
    expect(corpusWer([{ errors: 1, words: 2 }, { errors: 0, words: 8 }])).toBeCloseTo(0.1);
  });

  it('can exceed 1 when the transcript inserts many words', () => {
    expect(corpusWer([{ errors: 5, words: 2 }])).toBe(2.5);
  });

  it('is 0 for a single perfect turn', () => {
    expect(corpusWer([{ errors: 0, words: 6 }])).toBe(0);
  });
});
