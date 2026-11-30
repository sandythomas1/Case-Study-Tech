// The score ring's shape, kept pure so it is tested apart from any renderer (AC4). The reference
// ring was off centre and showed a percentage (D-1). Here the ring is centred in its box, its arc
// starts at the top and runs clockwise, and its length is the value over the scale's maximum.

type Point = { x: number; y: number };

export type RingGeometry = {
  center: Point;
  radius: number;
  strokeWidth: number;
  circumference: number;
  // 0 to 1: how much of the ring the arc covers.
  fraction: number;
  arcLength: number;
  start: Point;
  end: Point;
  // An SVG path for the arc, or null when there is no arc (zero) or a whole ring (`full`).
  arcPath: string | null;
  full: boolean;
};

type RingInput = { value: number; max: number; size: number; strokeWidth: number };

const round = (value: number) => Math.round(value * 1000) / 1000;

// Anything that is not a finite value on a positive scale draws no arc.
function fractionOf(value: number, max: number) {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
}

export function ringGeometry({ value, max, size, strokeWidth }: RingInput): RingGeometry {
  const half = size / 2;
  const center = { x: half, y: half };
  const radius = Math.max(0, half - strokeWidth / 2);
  const circumference = 2 * Math.PI * radius;
  const fraction = fractionOf(value, max);
  // Angles are measured clockwise from the top of the ring.
  const angle = 2 * Math.PI * fraction;
  const start = { x: center.x, y: center.y - radius };
  const end = { x: center.x + radius * Math.sin(angle), y: center.y - radius * Math.cos(angle) };
  const full = fraction >= 1;
  const largeArc = fraction > 0.5 ? 1 : 0;
  const arcPath = fraction > 0 && !full
    ? `M${round(start.x)} ${round(start.y)}A${round(radius)} ${round(radius)} 0 ${largeArc} 1 ${round(end.x)} ${round(end.y)}`
    : null;
  return { center, radius, strokeWidth, circumference, fraction, arcLength: circumference * fraction, start, end, arcPath, full };
}
