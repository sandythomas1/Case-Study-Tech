import type { ReactNode } from 'react';
import { View } from 'react-native';

type GraphicProps = {
  size: number;
  // Leave out for a decorative graphic next to visible text. Give one for a graphic that stands
  // alone, such as an icon-only button's picture.
  label?: string;
  children: ReactNode;
};

// The accessibility wrapper every icon and avatar shares. Decorative graphics are hidden from
// screen readers on all three platforms; a labelled one is a single named image. The wrapper holds
// these props because the SVG renderer does not pass them through on every platform.
export function Graphic({ size, label, children }: GraphicProps) {
  const semantics = label
    ? ({ accessible: true, role: 'img', 'aria-label': label } as const)
    : ({ accessible: false, 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' } as const);
  return (
    <View testID="graphic" {...semantics} style={{ width: size, height: size }}>
      {children}
    </View>
  );
}
