import { Link } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { focusStyles } from '../components/foundation';
import { Icon } from '../components/icons/Icon';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { preparationCopy } from './copy';

// "Back to library" (Fig. 4). It goes back to the library already open below this screen, or opens
// it in this screen's place after a deep link, so Back never lands on Preparation again.
export function BackLink() {
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  return (
    <Link href="/library" dismissTo asChild>
      <Pressable
        accessibilityRole="link"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        // Router's asChild slot needs a flattened object rather than a style callback.
        style={StyleSheet.flatten([styles.link, focused && focusStyles.ring, pressed && styles.pressed])}
      >
        <Icon name="back" size={20} color={palette.teal} />
        <Text style={styles.label}>{preparationCopy.back}</Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  link: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing[2],
    borderWidth: 3,
    borderColor: 'transparent',
    borderRadius: radii.control,
    paddingRight: spacing[2],
  },
  pressed: { backgroundColor: palette.sage },
  label: { ...typography.label, color: palette.teal },
});
