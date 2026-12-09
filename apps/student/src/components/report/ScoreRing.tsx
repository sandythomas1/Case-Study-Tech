import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { palette } from '../../theme/palette';
import { typography } from '../../theme/typography';
import { Graphic } from '../icons/Graphic';
import { ringGeometry } from './scoreRingGeometry';

type ScoreRingProps = {
  // Sets the arc's length, as value over max. Never shown.
  value: number;
  max: number;
  // The text in the middle: the report's own rounded `display`, shown exactly as given (D-1).
  display: string;
  size?: number;
  strokeWidth?: number;
  // Makes the ring one named image. Leave it out when the score is already written beside it.
  label?: string;
  // A short line under the score, such as "of 5", so the ring reads as a score on the scale and
  // never as a percentage (RISK-05). Supplied by the report screen.
  caption?: string;
};

// A centred ring whose arc is the score's share of the scale. It never shows a percentage.
export function ScoreRing({ value, max, display, size = 132, strokeWidth = 12, label, caption }: ScoreRingProps) {
  const ring = ringGeometry({ value, max, size, strokeWidth });
  const { x, y } = ring.center;
  return (
    <Graphic size={size} label={label}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} testID="score-ring">
        <Circle testID="score-ring-track" cx={x} cy={y} r={ring.radius} stroke={palette.white} strokeWidth={strokeWidth} fill="none" />
        {ring.full ? (
          <Circle testID="score-ring-arc" cx={x} cy={y} r={ring.radius} stroke={palette.teal} strokeWidth={strokeWidth} fill="none" />
        ) : null}
        {ring.arcPath ? (
          <Path testID="score-ring-arc" d={ring.arcPath} stroke={palette.teal} strokeWidth={strokeWidth} strokeLinecap="round" fill="none" />
        ) : null}
      </Svg>
      <View style={styles.middle}>
        <Text style={[styles.display, { fontSize: size / 4, lineHeight: size / 3.4 }]}>{display}</Text>
        {caption ? <Text style={[styles.caption, { fontSize: size / 10, lineHeight: size / 8 }]}>{caption}</Text> : null}
      </View>
    </Graphic>
  );
}

const styles = StyleSheet.create({
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  display: { ...typography.score, letterSpacing: 0, color: palette.ink, textAlign: 'center' },
  caption: { ...typography.meta, fontWeight: '600', color: palette.muted, textAlign: 'center' },
});
