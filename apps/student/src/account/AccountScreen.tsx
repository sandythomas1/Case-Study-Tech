import { useContext, useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { documentTitle } from '../access/copy';
import { AdminEntry } from '../admin/AdminEntry';
import { ArrivalFocus } from '../components/arrivalFocus';
import { moveFocus, styles as pageStyles, type FocusTarget } from '../components/Page';
import { PageHeader } from '../components/presentation/PageHeader';
import { useDocumentTitle } from '../components/useDocumentTitle';
import { layout } from '../theme/layout';
import { spacing } from '../theme/spacing';
import { AccountActions } from './AccountActions';
import { accountCopy as copy } from './copy';

// The width of the reference's account column (*-27).
const READING_WIDTH = 680;

// The Account tab (reference *-27): Sign out and Delete account as rows on one card. It shows no
// name, email or other identity (owner, 2026-12-14). The admin also gets the way to the access
// requests (#76).
export function AccountScreen() {
  const heading = useRef<FocusTarget>(null);
  const takeArrivalFocus = useContext(ArrivalFocus);
  useDocumentTitle(documentTitle(copy.eyebrow));

  useEffect(() => {
    if (takeArrivalFocus()) moveFocus(heading.current);
  }, [takeArrivalFocus]);

  return (
    <SafeAreaView role="main" style={pageStyles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={pageStyles.scroll}>
        <View style={styles.content}>
          <PageHeader eyebrow={copy.eyebrow} title={copy.title} headingRef={heading} />
          <AdminEntry />
          <AccountActions layout="rows" />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: Math.min(layout.pageMaxWidth, READING_WIDTH),
    alignSelf: 'center',
    gap: spacing[6],
    paddingVertical: spacing[4],
  },
});
