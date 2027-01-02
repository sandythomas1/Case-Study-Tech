import { StyleSheet, View } from 'react-native';
import { layout } from '../../theme/layout';
import { palette } from '../../theme/palette';
import { spacing } from '../../theme/spacing';
import { Brand } from './Brand';
import { HeaderTabs, type HeaderTab } from './Navigation';

type WebHeaderProps = {
  // The product name, supplied by the screen so this component adds no words of its own.
  brand: string;
  // Names the navigation landmark.
  label: string;
  items: readonly HeaderTab[];
};

// The wide web layout's header (reference web-03, web-25, web-27): the brand at the start and the
// section links centred, the current one marked (D-23). It shows no account identity (#60 F-4).
export function WebHeader({ brand, label, items }: WebHeaderProps) {
  return (
    <View testID="web-header" role="banner" style={styles.header}>
      <View style={styles.side}>
        <Brand name={brand} />
      </View>
      <HeaderTabs label={label} items={items} />
      <View style={styles.side} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
    minHeight: layout.header.web,
    paddingHorizontal: layout.pagePadding.wide.sides,
    backgroundColor: palette.white,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  side: { flex: 1, flexDirection: 'row' },
});
