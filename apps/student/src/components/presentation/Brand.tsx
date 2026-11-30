import { StyleSheet, Text, View } from 'react-native';
import { palette } from '../../theme/palette';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { Icon } from '../icons/Icon';

type BrandProps = {
  // The product name, supplied by the screen so this component adds no words of its own.
  name: string;
};

// The product mark: a decorative sparkle beside the name. The name is plain text, not a heading,
// because each screen's own title is its first heading.
export function Brand({ name }: BrandProps) {
  return (
    <View style={styles.brand}>
      <Icon name="sparkle" size={22} color={palette.teal} />
      <Text style={styles.name}>{name}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  name: { ...typography.brand, color: palette.ink },
});
