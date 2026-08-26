import { Alert, Platform } from 'react-native';

/**
 * Asks the user to confirm, on every platform this ships to.
 *
 * `Alert.alert` is a no-op in React Native Web. Not a fallback, not a console
 * warning — nothing happens at all. Tapping "Submit for Review" on the web
 * build opened no dialog, ran no handler and gave no feedback; measured
 * through CDP, zero JavaScript dialogs were raised and the screen did not
 * change. Twenty-one call sites across twelve screens were dead the same way,
 * including revoking a session, turning off two-factor, deleting an account's
 * data, removing a team member and signing out.
 *
 * That is worse than an unconfirmed action: the action is simply unreachable,
 * and the user is left pressing a button that does nothing.
 *
 * Native keeps the platform dialog, which is what people expect there. Web
 * uses `window.confirm`, which is plain but real — a styled in-app modal would
 * be nicer and is a bigger change than making the buttons work.
 */
export async function confirm({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
}: {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}): Promise<boolean> {
  if (Platform.OS === 'web') {
    // `window.confirm` takes one string, so the title has to carry the message.
    const text = message ? `${title}\n\n${message}` : title;
    return typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? window.confirm(text)
      : // Server-rendered, or a browser with dialogs disabled. Refusing is the
        // safe answer: nothing destructive happens without a real yes.
        false;
  }

  return new Promise<boolean>((resolve) => {
    Alert.alert(title, message, [
      { text: cancelLabel, style: 'cancel', onPress: () => resolve(false) },
      {
        text: confirmLabel,
        style: destructive ? 'destructive' : 'default',
        onPress: () => resolve(true),
      },
    ]);
  });
}
