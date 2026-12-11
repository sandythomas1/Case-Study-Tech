import { Platform, type ViewStyle } from 'react-native';
import { shadowTints, withAlpha } from './palette';

// The reference shadows (tokens-assets.md, Shadows), in one platform-neutral shape.
export const shadowTokens = {
  // Floating notes.
  card: { offsetY: 8, blur: 24, opacity: 0.08, tint: 'ink' },
  // Dialogs.
  dialog: { offsetY: 24, blur: 80, opacity: 0.18, tint: 'black' },
  // The bottom sheet, which casts upward.
  sheet: { offsetY: -10, blur: 35, opacity: 0.12, tint: 'ink' },
} as const;

export type ShadowName = keyof typeof shadowTokens;

// Android has no blur or offset, only an elevation that it shades itself. These approximate the
// reference depth.
const androidElevation: Record<ShadowName, number> = { card: 4, dialog: 12, sheet: 8 };

// Web draws the reference box shadow. iOS uses its shadow properties, whose radius is about half a
// CSS blur. Android uses elevation.
export function elevationFor(name: ShadowName, os: typeof Platform.OS = Platform.OS): ViewStyle {
  const { offsetY, blur, opacity, tint } = shadowTokens[name];
  const colour = shadowTints[tint];
  if (os === 'web') return { boxShadow: `0px ${offsetY}px ${blur}px ${withAlpha(colour, opacity)}` };
  if (os === 'android') return { elevation: androidElevation[name], shadowColor: colour };
  return {
    shadowColor: colour,
    shadowOffset: { width: 0, height: offsetY },
    shadowOpacity: opacity,
    shadowRadius: blur / 2,
  };
}

export const elevation = {
  card: elevationFor('card'),
  dialog: elevationFor('dialog'),
  sheet: elevationFor('sheet'),
} as const;
