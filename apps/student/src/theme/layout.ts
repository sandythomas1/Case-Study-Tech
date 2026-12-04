import { Platform, useWindowDimensions } from 'react-native';

// Sizes from the reference (tokens-assets.md, Spacing, size and layout).
export const layout = {
  pageMaxWidth: 1120,
  pagePadding: { wide: { top: 48, sides: 40 }, stacked: { top: 26, sides: 18 } },
  header: { web: 72, session: { wide: 66, stacked: 62 }, mobileTopBar: 58 },
  tabBar: { ios: 78, android: 76 },
  // Icon buttons are 42 px on web; native raises them to 44 pt and 48 dp (D-25).
  minControl: { button: 48, option: 52, tab: 44, iconButton: { web: 42, ios: 44, android: 48 } },
  dialog: { maxWidth: 460, padding: 32 },
  // The sign-in card on the wide layout (issue 164), and the note under it.
  focusCard: { maxWidth: 480, noteMaxWidth: 560 },
  wideBreakpoint: 700,
} as const;

export type LayoutMode = 'wide' | 'stacked';

// Web at 700 px and wider uses the web layout. Narrower web and every phone use the stacked
// (mobile) layout. The 700 px breakpoint is #58's proposal from tokens-assets.md, adopted for #58.
export function layoutModeFor(os: typeof Platform.OS, width: number): LayoutMode {
  return os === 'web' && Number.isFinite(width) && width >= layout.wideBreakpoint ? 'wide' : 'stacked';
}

export function useLayoutMode(): LayoutMode {
  const { width } = useWindowDimensions();
  return layoutModeFor(Platform.OS, width);
}

// The minimum size of an icon-only button on this platform.
export const iconButtonSize = Platform.select({
  ios: layout.minControl.iconButton.ios,
  android: layout.minControl.iconButton.android,
  default: layout.minControl.iconButton.web,
});
