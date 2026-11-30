import { useState } from 'react';
import { PlatformPressable } from 'expo-router/react-navigation';
import type { BottomTabBarButtonProps } from 'expo-router/tabs';
import { focusStyles } from './foundation';

// The tab bar's default button with the shared focus ring added, so tabs match every other
// control instead of showing the browser's default outline. The ring is drawn inside the item
// because the tab bar sits on the bottom edge of the screen. Everything else is React Navigation's.
export function TabButton({ onFocus, onBlur, style, ...props }: BottomTabBarButtonProps) {
  const [focused, setFocused] = useState(false);
  return (
    <PlatformPressable
      {...props}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      style={[style, focused && focusStyles.insetRing]}
    />
  );
}
