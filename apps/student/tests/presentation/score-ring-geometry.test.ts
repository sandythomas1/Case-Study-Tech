import { ringGeometry } from '../../src/components/report/scoreRingGeometry';

const ring = (value: number, max = 5) => ringGeometry({ value, max, size: 120, strokeWidth: 10 });

describe('ringGeometry (AC4: the score ring is centred and proportional)', () => {
  it('centres the ring in its box and keeps the stroke inside it', () => {
    const geometry = ring(3.55);
    expect(geometry.center).toEqual({ x: 60, y: 60 });
    expect(geometry.radius).toBe(55);
    expect(geometry.center.x - geometry.radius - geometry.strokeWidth / 2).toBe(0);
    expect(geometry.center.x + geometry.radius + geometry.strokeWidth / 2).toBe(120);
  });

  it('starts every arc at the top of the ring and runs clockwise', () => {
    for (const value of [0.5, 1, 2.5, 3.55, 4.9]) {
      const geometry = ring(value);
      expect(geometry.start).toEqual({ x: 60, y: 5 });
      expect(geometry.arcPath).toMatch(/^M60 5A55 55 0 [01] 1 /);
    }
  });

  it('draws an arc whose length is the value over the scale maximum', () => {
    const geometry = ring(3.55);
    expect(geometry.fraction).toBeCloseTo(0.71, 10);
    expect(geometry.circumference).toBeCloseTo(2 * Math.PI * 55, 10);
    expect(geometry.arcLength).toBeCloseTo(0.71 * 2 * Math.PI * 55, 10);
  });

  it('ends a half-scale arc at the bottom with the short sweep', () => {
    const geometry = ring(2.5);
    expect(geometry.end.x).toBeCloseTo(60, 10);
    expect(geometry.end.y).toBeCloseTo(115, 10);
    expect(geometry.arcPath).toBe('M60 5A55 55 0 0 1 60 115');
  });

  it('ends a three-quarter arc at the left with the long sweep', () => {
    const geometry = ring(3.75);
    expect(geometry.end.x).toBeCloseTo(5, 10);
    expect(geometry.end.y).toBeCloseTo(60, 10);
    expect(geometry.arcPath).toBe('M60 5A55 55 0 1 1 5 60');
  });

  it('draws no arc at zero', () => {
    expect(ring(0)).toMatchObject({ fraction: 0, arcLength: 0, arcPath: null, full: false });
  });

  it('draws the whole ring at the scale maximum', () => {
    expect(ring(5)).toMatchObject({ fraction: 1, arcPath: null, full: true });
    expect(ring(5).arcLength).toBeCloseTo(ring(5).circumference, 10);
  });

  it.each([
    ['above the maximum', 7, 5, 1],
    ['below zero', -2, 5, 0],
    ['not a number', Number.NaN, 5, 0],
    ['infinite', Number.POSITIVE_INFINITY, 5, 0],
    ['on a scale with no maximum', 3, 0, 0],
    ['on a negative scale', 3, -5, 0],
    ['on a scale that is not a number', 3, Number.NaN, 0],
  ])('clamps a value %s', (_case, value, max, fraction) => {
    expect(ring(value, max).fraction).toBe(fraction);
  });

  it('follows the supplied scale rather than assuming five', () => {
    expect(ringGeometry({ value: 3, max: 4, size: 100, strokeWidth: 8 }).fraction).toBe(0.75);
  });

  it('never gives a negative radius for a stroke wider than the box', () => {
    expect(ringGeometry({ value: 1, max: 5, size: 10, strokeWidth: 30 }).radius).toBe(0);
  });
});
