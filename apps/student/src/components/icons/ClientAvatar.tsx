import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { avatarColours } from '../../theme/palette';
import { Graphic } from './Graphic';

export const avatarTones = ['sage', 'lavender', 'amber'] as const;
export type AvatarTone = (typeof avatarTones)[number];

type ClientAvatarProps = {
  // The colourway, matching the scenario card's tone: sage for routine intake, lavender for the
  // resistant client, amber for crisis risk.
  tone: AvatarTone;
  size?: number;
  // The teal sparkle badge and lavender dot from the large reference avatar.
  badge?: boolean;
  // Leave out when the client's name shows next to the avatar (D-19). Give one only when it stands
  // alone, so it is never named twice.
  label?: string;
};

// A simulated client's portrait: an original drawing of a fictional person, made for the app from
// the reference captures (PA-8). One drawing, recoloured per tone, on a 220 by 220 grid.
export function ClientAvatar({ tone, size = 96, badge = true, label }: ClientAvatarProps) {
  const shared = avatarColours.shared;
  const colours = avatarColours[tone];
  return (
    <Graphic size={size} label={label}>
      <Svg testID="client-avatar" width={size} height={size} viewBox="0 0 220 220">
        <Circle cx={110} cy={110} r={110} fill={shared.ring} />
        <Circle testID="avatar-background" cx={110} cy={110} r={100} fill={colours.background} />
        <Path
          testID="avatar-hair"
          d="M66 98c0-30 20-50 44-50s44 20 44 50c0 14-4 26-10 34H76c-6-8-10-20-10-34Z"
          fill={colours.hair}
        />
        <Rect x={96} y={118} width={28} height={30} rx={10} fill={shared.neck} />
        <Path
          testID="avatar-clothing"
          d="M44 182c10-28 36-42 66-42s56 14 66 42c-17 18-40 28-66 28s-49-10-66-28Z"
          fill={colours.clothing}
        />
        <Path d="M110 62c18 0 32 17 32 38s-14 38-32 38-32-17-32-38 14-38 32-38Z" fill={shared.skin} />
        <Path d="M76 94c4-22 18-36 36-36s30 12 34 30c-14-8-30-10-46-6-10 3-18 7-24 12Z" fill={colours.hair} />
        <Circle cx={98} cy={104} r={3.4} fill={shared.eyes} />
        <Circle cx={122} cy={104} r={3.4} fill={shared.eyes} />
        <Path d="M101 120c5 5 13 5 18 0" fill="none" stroke={shared.mouth} strokeWidth={3} strokeLinecap="round" />
        {badge ? (
          <G testID="avatar-badge">
            <Circle cx={40} cy={58} r={9} fill={shared.dot} />
            <Circle cx={176} cy={44} r={20} fill={shared.badge} />
            <Path
              d="M176 34c.5 3.4 2 5.5 6 6-4 .5-5.5 2.6-6 6-.5-3.4-2-5.5-6-6 4-.5 5.5-2.6 6-6Z"
              fill={shared.badgeMark}
            />
          </G>
        ) : null}
      </Svg>
    </Graphic>
  );
}
