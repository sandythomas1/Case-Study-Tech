import { useCallback, useEffect, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { elevation } from '../theme/elevation';
import { layout, useLayoutMode } from '../theme/layout';
import { palette, scrim } from '../theme/palette';
import { radii } from '../theme/radii';
import { spacing } from '../theme/spacing';
import { typeFor } from '../theme/typography';
import { Button, type ButtonTone } from './Button';
import { moveFocus, type FocusTarget } from './foundation';
import { styles as pageStyles } from './Page';

type DialogProps = {
  visible: boolean;
  // Shown as the heading and used as the dialog's accessible name.
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm(): void;
  confirmTone?: ButtonTone;
  cancelLabel?: string;
  // Cancel, Escape on web and the Android back button all call this.
  onCancel(): void;
  // The confirmed action is running: the confirm button reports busy and nothing can close the dialog.
  busy?: boolean;
  // Where focus goes when the dialog closes, usually the control that opened it.
  returnFocusTo?: RefObject<FocusTarget | null>;
  // Called once the dialog has fully closed. On web that is after the fade, when React Native Web
  // has released its focus trap and put focus back, so a focus move made here sticks.
  onClosed?(): void;
};

// A modal confirmation. On open, focus moves to Cancel, the safe choice. On web, React Native Web's
// Modal traps Tab inside the dialog and closes it on Escape.
export function Dialog({
  visible,
  title,
  children,
  confirmLabel,
  onConfirm,
  confirmTone = 'primary',
  cancelLabel = 'Cancel',
  onCancel,
  busy = false,
  returnFocusTo,
  onClosed,
}: DialogProps) {
  const cancelButton = useRef<FocusTarget>(null);
  const mode = useLayoutMode();
  const wasVisible = useRef(false);

  const closedRef = useRef(onClosed);
  closedRef.current = onClosed;
  const returnRef = useRef(returnFocusTo);
  returnRef.current = returnFocusTo;
  const backdrop = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (wasVisible.current && !visible) {
      if (Platform.OS === 'web') {
        // The dialog fades out for a moment, and its focus trap holds on until it is gone. Let go of
        // the pressed button now, so nothing in the closing dialog is focused or read out; focus moves
        // on in `dismissed`, once the trap has been released.
        const element = backdrop.current as unknown as HTMLElement | null;
        const focused = document.activeElement as HTMLElement | null;
        if (focused && element?.contains(focused)) focused.blur();
      } else {
        if (returnRef.current) moveFocus(returnRef.current.current);
        closedRef.current?.();
      }
    }
    wasVisible.current = visible;
  }, [visible]);
  const dismissed = useCallback(() => {
    if (returnRef.current) moveFocus(returnRef.current.current);
    closedRef.current?.();
  }, []);

  // Stable, because the web Modal re-runs onShow whenever the callback changes.
  const focusCancel = useCallback(() => moveFocus(cancelButton.current), []);

  // React Native Web makes the Modal's own element the dialog, so name that one on web.
  // iOS and Android need the role and modal flag on the view inside the Modal.
  const webDialog = Platform.OS === 'web';
  const dialogSemantics = webDialog
    ? {}
    : ({ role: 'dialog', 'aria-modal': true, 'aria-label': title, accessibilityViewIsModal: true } as const);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      aria-label={webDialog ? title : undefined}
      onShow={focusCancel}
      onDismiss={Platform.OS === 'web' ? dismissed : undefined}
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
    >
      <View ref={backdrop} style={styles.backdrop}>
        <View {...dialogSemantics} style={styles.dialog}>
          <Text accessibilityRole="header" style={[typeFor('cardTitle', mode), styles.title]}>{title}</Text>
          {children}
          <View style={pageStyles.actions}>
            <Button label={confirmLabel} tone={confirmTone} busy={busy} announceLabel onPress={onConfirm} />
            <Button ref={cancelButton} label={cancelLabel} tone="quiet" disabled={busy} onPress={onCancel} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

// The reference backdrop is a tinted ink with a blur. The app keeps #24's plain translucent scrim,
// which the palette test pins, so the screen behind stays visible on every platform.
const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: scrim, padding: spacing[6] },
  dialog: {
    ...elevation.dialog,
    backgroundColor: palette.white,
    padding: layout.dialog.padding,
    maxWidth: layout.dialog.maxWidth,
    width: '100%',
    gap: spacing[4],
    borderRadius: radii.card,
  },
  title: { color: palette.ink },
});
