// WCAG 2.x contrast ratio between two #RRGGBB colours.
// https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

function channel(value: string) {
  const srgb = parseInt(value, 16) / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string) {
  const match = HEX.exec(hex);
  if (!match) throw new Error(`Expected a #RRGGBB colour, got "${hex}".`);
  const [, r, g, b] = match;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(foreground: string, background: string) {
  const [lighter, darker] = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}
