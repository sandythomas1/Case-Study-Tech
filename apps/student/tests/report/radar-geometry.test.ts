import { radarGeometry } from '../../src/report/radarGeometry';

const radar = (levels: number[], max = 5) => radarGeometry({ levels, max, size: 200, inset: 10 });

describe('radarGeometry (D-7: the radar is drawn from the real levels)', () => {
  it('centres the radar and starts the first axis at the top', () => {
    const geometry = radar([5, 5, 5, 5, 5, 5]);
    expect(geometry.center).toEqual({ x: 100, y: 100 });
    expect(geometry.radius).toBe(90);
    expect(geometry.axes[0].x).toBeCloseTo(100, 10);
    expect(geometry.axes[0].y).toBeCloseTo(10, 10);
  });

  it('runs clockwise: the second of six axes points up and to the right', () => {
    const [, second] = radar([1, 1, 1, 1, 1, 1]).axes;
    expect(second.x).toBeGreaterThan(100);
    expect(second.y).toBeLessThan(100);
  });

  it('places each level at level / max along its axis', () => {
    const geometry = radar([5, 4, 3, 2, 1, 5]);
    geometry.points.forEach((point, index) => {
      const distance = Math.hypot(point.x - 100, point.y - 100);
      expect(distance).toBeCloseTo((90 * [5, 4, 3, 2, 1, 5][index]) / 5, 8);
    });
  });

  it('draws one outline per whole level', () => {
    expect(radar([3, 3, 3, 3, 3, 3]).rings).toHaveLength(5);
    expect(radar([3, 3, 3, 3, 3, 3], 4).rings).toHaveLength(4);
  });

  it('clamps a level outside the scale, and draws nothing for one that is not a number', () => {
    const geometry = radar([9, -1, Number.NaN, 5, 5, 5]);
    expect(Math.hypot(geometry.points[0].x - 100, geometry.points[0].y - 100)).toBeCloseTo(90, 8);
    expect(geometry.points[1]).toEqual({ x: 100, y: 100 });
    expect(geometry.points[2]).toEqual({ x: 100, y: 100 });
  });

  it('places each axis letter just beyond its axis, in axis order', () => {
    const geometry = radarGeometry({ levels: [5, 5, 5, 5, 5, 5], max: 5, size: 200, inset: 30, labelGap: 16 });
    expect(geometry.labels).toHaveLength(6);
    expect(geometry.labels[0].x).toBeCloseTo(100, 8);
    expect(geometry.labels[0].y).toBeCloseTo(100 - 70 - 16, 8);
    expect(geometry.labels[3].y).toBeCloseTo(100 + 70 + 16, 8);
  });

  it('gives the shape as SVG polygon points', () => {
    expect(radar([5, 5, 5, 5, 5, 5]).shape.split(' ')).toHaveLength(6);
    expect(radar([5, 5, 5, 5, 5, 5]).shape.startsWith('100,10 ')).toBe(true);
  });
});
