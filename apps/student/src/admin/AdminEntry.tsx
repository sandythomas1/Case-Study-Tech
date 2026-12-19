import { Link } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { focusStyles } from '../components/foundation';
import { Icon } from '../components/icons/Icon';
import { palette } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { useLayoutMode } from '../theme/layout';
import { typeFor, typography } from '../theme/typography';
import { useIsAdmin } from './adminStatus';
import { adminCopy as copy } from './copy';
import { adminStatus } from './runtime';

export const ACCESS_REQUESTS_ROUTE = '/admin/access-requests';

// The admin's way to the access-request queue (#76, owner decision O1 a): an "Admin" section with
// one link, on the Account tab and the access screen. It shows only after the server said this
// account is the admin, and disappears as soon as that is no longer known. Hiding is a convenience:
// the server enforces who may list and decide (#73).
export function AdminEntry() {
  const admin = useIsAdmin(adminStatus);
  const mode = useLayoutMode();
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  if (!admin) return null;
  return (
    <View style={styles.section} testID="admin-entry">
      <Text role="heading" aria-level={2} style={[typeFor('h2', mode), styles.heading]}>
        {copy.entry.heading}
      </Text>
      <Link href={ACCESS_REQUESTS_ROUTE} asChild>
        <Pressable
          accessibilityRole="link"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          // Router's asChild slot needs a flattened object rather than a style callback.
          style={StyleSheet.flatten([styles.link, focused && focusStyles.ring, pressed && styles.pressed])}
        >
          <Text style={styles.label}>{copy.entry.link}</Text>
          <Icon name="chevron" size={20} color={palette.teal} />
        </Pressable>
      </Link>
    </View>
  );
}

// The link looks like the "Back to library" link (BackLink), with a trailing chevron.
const styles = StyleSheet.create({
  section: { gap: spacing[2], alignSelf: 'stretch' },
  heading: { color: palette.ink },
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
