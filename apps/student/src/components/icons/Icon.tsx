import type { ReactNode } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { palette } from '../../theme/palette';
import { Graphic } from './Graphic';

// The fourteen icons named in docs/design/figma-reference/tokens-assets.md (Icons), redrawn for the
// app from the captures and the shape descriptions. No prototype markup is copied (PA-8). Every icon
// is stroke only on a 24 by 24 grid, 1.8 wide with round caps and joins.
const shapes = {
  // An open book with a centre spine.
  library: (
    <>
      <Path d="M12 6.6C10.2 5.3 7.6 4.7 4 4.9v13.2c3.6-.2 6.2.4 8 1.7 1.8-1.3 4.4-1.9 8-1.7V4.9c-3.6-.2-6.2.4-8 1.7Z" />
      <Path d="M12 6.6v13.2" />
    </>
  ),
  // A clock face whose rim turns back on itself, with an arrowhead at the gap.
  history: (
    <>
      <Path d="M4 12a8 8 0 1 0 2.34-5.66" />
      <Path d="M6.3 3.1v3.3h3.3" />
      <Path d="M12 8v4.2l2.8 1.8" />
    </>
  ),
  // Head and shoulders.
  account: (
    <>
      <Circle cx={12} cy={8} r={3.6} />
      <Path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6" />
    </>
  ),
  back: <Path d="M14.5 5.5 8 12l6.5 6.5" />,
  check: <Path d="m5 12.5 4.2 4.2L19 7" />,
  // A microphone capsule on a stand.
  mic: (
    <>
      <Rect x={9} y={3.5} width={6} height={11} rx={3} />
      <Path d="M6 11.5a6 6 0 0 0 12 0" />
      <Path d="M12 17.5V21M9 21h6" />
    </>
  ),
  // Three signal arcs over a dot.
  wifi: (
    <>
      <Path d="M3.5 9.5a12 12 0 0 1 17 0" />
      <Path d="M6.5 12.8a7.5 7.5 0 0 1 11 0" />
      <Path d="M9.5 16a3.2 3.2 0 0 1 5 0" />
      <Path d="M12 19.2h.01" />
    </>
  ),
  // A paper plane with its fold.
  send: (
    <>
      <Path d="M20.5 3.5 3.5 10.6l7 2.9 2.9 7 7.1-17Z" />
      <Path d="m20.5 3.5-10 10" />
    </>
  ),
  // An arrow down into a tray.
  download: (
    <>
      <Path d="M12 4v10.5" />
      <Path d="M7.5 10.5 12 15l4.5-4.5" />
      <Path d="M4.5 15.5v3A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-3" />
    </>
  ),
  // Three dots joined by two lines.
  share: (
    <>
      <Circle cx={18} cy={5.5} r={2.5} />
      <Circle cx={6} cy={12} r={2.5} />
      <Circle cx={18} cy={18.5} r={2.5} />
      <Path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1" />
    </>
  ),
  chevron: <Path d="M9.5 5.5 16 12l-6.5 6.5" />,
  // A shield with a check mark inside.
  shield: (
    <>
      <Path d="M12 3.2 19 6v5.4c0 4.4-2.9 8-7 9.4-4.1-1.4-7-5-7-9.4V6l7-2.8Z" />
      <Path d="m8.8 12.2 2.2 2.2 4.2-4.4" />
    </>
  ),
  // A four-point star with curved sides.
  sparkle: <Path d="M12 4c.7 4.6 2.7 7.3 8 8-5.3.7-7.3 3.4-8 8-.7-4.6-2.7-7.3-8-8 5.3-.7 7.3-3.4 8-8Z" />,
  close: <Path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof shapes;
export const iconNames = Object.keys(shapes) as IconName[];

type IconProps = {
  name: IconName;
  // Stroke colour. Pass the colour of the text beside the icon.
  color?: string;
  size?: number;
  // Leave out next to a visible label. Give a name when the icon stands alone.
  label?: string;
};

export function Icon({ name, color = palette.ink, size = 24, label }: IconProps) {
  return (
    <Graphic size={size} label={label}>
      <Svg
        testID={`icon-${name}`}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {shapes[name]}
      </Svg>
    </Graphic>
  );
}
