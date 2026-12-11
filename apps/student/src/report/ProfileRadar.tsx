import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Text as SvgText } from 'react-native-svg';
import { Graphic } from '../components/icons/Graphic';
import { palette } from '../theme/palette';
import { fontStack, typography } from '../theme/typography';
import { spacing } from '../theme/spacing';
import { reportCopy as copy } from './copy';
import { radarGeometry } from './radarGeometry';

type ProfileRadarProps = {
  // In the category list's order, so axis A is the list's row A (captures *-20 to *-22).
  levels: readonly { letter: string; name: string; level: number }[];
  max: number;
  size?: number;
};

const inset = 30;

// The six categories' levels as one named image (W39), with its caption (W38): the rings, the
// spokes, the lettered axes, the levels' shape and a dot on each level. Shown only when every level
// shows, so it never draws a guessed or zero level. Everything inside is hidden from screen readers;
// the image's name carries every level in words.
export function ProfileRadar({ levels, max, size = 220 }: ProfileRadarProps) {
  const geometry = radarGeometry({ levels: levels.map(({ level }) => level), max, size, inset, labelGap: 16 });
  const { x, y } = geometry.center;
  return (
    <View style={styles.radar}>
      <Graphic size={size} label={copy.W39(levels, max)}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} testID="profile-radar">
          {geometry.rings.map((ring, index) => (
            <Polygon
              key={ring}
              points={ring}
              stroke={palette.border}
              strokeWidth={1}
              fill={index === geometry.rings.length - 1 ? palette.white : 'none'}
            />
          ))}
          {geometry.axes.map((axis) => (
            <Line key={`${axis.x},${axis.y}`} x1={x} y1={y} x2={axis.x} y2={axis.y} stroke={palette.border} strokeWidth={1} />
          ))}
          <Polygon testID="profile-radar-shape" points={geometry.shape} stroke={palette.teal} strokeWidth={2.5} fill={palette.sage} fillOpacity={0.85} />
          {geometry.points.map((point, index) => (
            <Circle key={`dot-${levels[index].letter}`} testID="profile-radar-dot" cx={point.x} cy={point.y} r={4} fill={palette.teal} />
          ))}
          {geometry.labels.map((label, index) => (
            <SvgText
              key={`letter-${levels[index].letter}`}
              testID={`profile-radar-letter-${levels[index].letter}`}
              x={label.x}
              y={label.y + 5}
              textAnchor="middle"
              fontSize={14}
              fontWeight="700"
              fontFamily={fontStack.body}
              fill={palette.ink}
            >
              {levels[index].letter}
            </SvgText>
          ))}
        </Svg>
      </Graphic>
      <Text style={styles.caption}>{copy.W38}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  radar: { alignItems: 'center', gap: spacing[2] },
  caption: { ...typography.small, color: palette.muted },
});
