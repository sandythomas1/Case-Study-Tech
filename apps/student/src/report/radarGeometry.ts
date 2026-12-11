// The skill profile radar's shape, kept pure so it is tested apart from any renderer (D-7: the
// radar is drawn from the report's real levels, never a placeholder). One axis per category,
// starting at the top and running clockwise; a level's point sits at level / max along its axis.

type Point = { x: number; y: number };

export type RadarGeometry = {
  center: Point;
  radius: number;
  // The end of each axis, at the scale's maximum.
  axes: Point[];
  // One outline per whole level, 1 to max, as SVG polygon points.
  rings: string[];
  // The levels' shape, as SVG polygon points.
  shape: string;
  // Each level's point, where the reference draws a dot.
  points: Point[];
  // Where each axis's letter sits, just beyond the end of the axis.
  labels: Point[];
};

const round = (value: number) => Math.round(value * 1000) / 1000;
const asPoints = (points: Point[]) => points.map(({ x, y }) => `${round(x)},${round(y)}`).join(' ');

type RadarInput = {
  levels: readonly number[];
  max: number;
  size: number;
  // Room left between the outer ring and the box, for the axis letters.
  inset: number;
  // How far beyond the outer ring the letters sit. Defaults to half the inset.
  labelGap?: number;
};

export function radarGeometry({ levels, max, size, inset, labelGap = inset / 2 }: RadarInput): RadarGeometry {
  const half = size / 2;
  const center = { x: half, y: half };
  const radius = Math.max(0, half - inset);
  const count = levels.length;
  const at = (index: number, distance: number): Point => {
    const angle = (2 * Math.PI * index) / count;
    return { x: center.x + distance * Math.sin(angle), y: center.y - distance * Math.cos(angle) };
  };
  const share = (level: number) => (Number.isFinite(level) && max > 0 ? Math.min(1, Math.max(0, level / max)) : 0);
  const axes = levels.map((_, index) => at(index, radius));
  const rings = Array.from({ length: Math.max(0, Math.floor(max)) }, (_, step) =>
    asPoints(levels.map((_, index) => at(index, (radius * (step + 1)) / max))),
  );
  const points = levels.map((level, index) => at(index, radius * share(level)));
  const labels = levels.map((_, index) => at(index, radius + labelGap));
  return { center, radius, axes, rings, shape: asPoints(points), points, labels };
}
