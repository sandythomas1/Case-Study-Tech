import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { palette } from '../../theme/palette';
import { spacing } from '../../theme/spacing';
import { Banner } from '../Banner';
import { StatusText } from '../Page';

type LoadingProps = {
  state: 'loading';
  // Such as "Preparing your feedback." Announced politely once.
  message: string;
};

type MessageProps = {
  // failure: the attempt could not be graded, read out at once. unavailable: there is nothing to
  // show yet or at all, announced politely.
  state: 'failure' | 'unavailable';
  title: string;
  message?: string;
  // Usually Buttons for the contract's `actions`, chosen by the report screen.
  actions?: ReactNode;
};

export type ReportStatePanelProps = LoadingProps | MessageProps;

// What a report screen shows instead of a report. The words and the actions come from the screen,
// which maps the contract's state, failure reason and actions to them.
export function ReportStatePanel(props: ReportStatePanelProps) {
  if (props.state === 'loading') {
    return (
      <View testID="report-state" style={styles.loading}>
        <ActivityIndicator color={palette.teal} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden />
        <StatusText announcement={props.message}>{props.message}</StatusText>
      </View>
    );
  }
  const { state, title, message, actions } = props;
  return (
    <View testID="report-state" style={styles.panel}>
      <Banner tone={state === 'failure' ? 'warning' : 'info'} title={title}>{message}</Banner>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  panel: { gap: spacing[4] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
});
