import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Share } from 'react-native';

import { showToast } from '@/components/Toast';

/**
 * Shared side-effect actions — copy, share, and the "not built yet" fallback.
 *
 * These exist so every screen gives the same feedback for the same gesture.
 * Before this, share and copy buttons were rendered but had no handler at all,
 * so tapping them did nothing and said nothing.
 */

/** Copies text and confirms it, because a silent copy feels broken. */
export async function copyText(value: string, label = 'Copied'): Promise<void> {
  try {
    await Clipboard.setStringAsync(value);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    showToast('success', label, value.length > 60 ? value.slice(0, 57) + '…' : value);
  } catch {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    showToast('error', "Couldn't copy", 'Your device blocked clipboard access.');
  }
}

/**
 * Opens the OS share sheet. Uses React Native's built-in Share, so there is no
 * extra dependency and the sheet is the real system one on both platforms.
 */
export async function shareText(message: string, title?: string): Promise<void> {
  try {
    const result = await Share.share({ message, title });
    // `dismissedAction` means the user closed the sheet — not an error, and not
    // something to congratulate them for either.
    if (result.action === Share.sharedAction) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  } catch {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    showToast('error', "Couldn't share", 'Try again in a moment.');
  }
}

/**
 * Honest placeholder for controls whose feature does not exist yet.
 *
 * A button that does nothing reads as a bug; a button that explains itself
 * reads as a roadmap. Use this rather than leaving `onPress` off.
 */
export function notReady(feature: string, detail?: string): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  showToast('info', feature, detail ?? 'This is on the way — not wired up yet.');
}
