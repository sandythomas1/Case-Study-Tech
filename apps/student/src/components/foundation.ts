import type { ComponentRef } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import { palette } from '../theme/palette';

// The shared pieces every primitive builds on. Page.tsx re-exports them, so screens keep
// importing from one place, and the primitives can use them without importing Page.tsx.

// Screen roles mapped onto the palette. Screens use these names, never raw colours.
export const colors = {
  background: palette.ivory,
  heading: palette.ink,
  body: palette.muted,
  accent: palette.teal,
  accentPressed: palette.tealDark,
  noticeBackground: palette.sage,
  noticeBorder: palette.teal,
  danger: palette.red,
  dangerPressed: palette.ink,
  surface: palette.white,
};

// The focus indicator for every interactive control: a 3px teal ring drawn 3px outside the
// control's own edge, so the page (ivory, or white in a dialog) shows as a gap between them. The
// control keeps its edge, so a button that already has a teal edge gains a second, separate ring
// when focused instead of looking almost the same.
export const focusStyles = StyleSheet.create({
  ring: {
    outlineColor: palette.teal,
    outlineWidth: 3,
    outlineStyle: 'solid',
    outlineOffset: 3,
  },
  // A white ring for controls on the ink keep-your-report card, where teal wouldn't show (#38).
  ringOnDark: {
    outlineColor: palette.white,
    outlineWidth: 3,
    outlineStyle: 'solid',
    outlineOffset: 3,
  },
  // The same ring drawn inside the control, for controls that sit flush with a screen edge (the tab
  // bar), where an outside ring would be clipped.
  insetRing: {
    outlineColor: palette.teal,
    outlineWidth: 3,
    outlineStyle: 'solid',
    outlineOffset: -6,
  },
});

export type FocusTarget = ComponentRef<typeof View>;

// Lets a heading take focus from code on the web without joining the Tab order. Native screen
// readers can already focus any element. React Native's Text props omit tabIndex, but the web
// build passes it through.
export const focusableFromCode: object = Platform.OS === 'web' ? { tabIndex: -1 } : {};

// Moves keyboard focus on web and screen-reader focus on iOS and Android.
export function moveFocus(target: FocusTarget | null) {
  if (!target) return;
  if (Platform.OS === 'web') target.focus();
  else AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
}
