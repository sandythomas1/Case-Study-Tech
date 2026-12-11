// A 4 px spacing scale. The reference has no scale, only common values (8, 10, 12, 14, 16, 18, 20,
// 24, 28, 32, 40); the odd steps round to their nearest 4 px neighbour (10 to 12, 14 to 16, 18 to 20).
// Keys are multiples of 4 px: spacing[4] is 16.
export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  7: 28,
  8: 32,
  10: 40,
  12: 48,
} as const;
