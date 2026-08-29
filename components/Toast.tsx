import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import {
  Animated,
  Dimensions,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { alpha, palette, radius, spacing } from '@/constants/theme';

type ToastType = 'success' | 'error' | 'info' | 'warning';

type Toast = {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
};

const ICONS: Record<ToastType, keyof typeof Ionicons.glyphMap> = {
  success: 'checkmark-circle',
  error: 'alert-circle',
  info: 'information-circle',
  warning: 'warning',
};

/**
 * The semantic colours, from the palette rather than written out again.
 *
 * Three of these were the palette's own values copied as hex. The fourth was
 * not: error was #ff4757 while `palette.danger` is #ff6b6b, so a failed action
 * announced itself in one red and the button that caused it was drawn in
 * another. Two reds for one meaning is the kind of thing nobody notices
 * individually and everybody feels.
 */
const COLORS: Record<ToastType, string> = {
  success: palette.mint,
  error: palette.danger,
  info: palette.primary,
  warning: palette.amber,
};

let globalShowToast: ((toast: Omit<Toast, 'id'>) => void) | null = null;

/** Call from anywhere — no context needed. */
export function showToast(type: ToastType, title: string, message?: string, duration = 3500) {
  globalShowToast?.({ type, title, message, duration });
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  const translateY = useRef(new Animated.Value(-100)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.9)).current;

  useEffect(() => {
    // Slide in
    Animated.parallel([
      Animated.spring(translateY, { toValue: 0, tension: 80, friction: 12, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 250, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, tension: 120, friction: 10, useNativeDriver: true }),
    ]).start();

    // Auto dismiss
    const timer = setTimeout(() => dismiss(), toast.duration || 3500);
    return () => clearTimeout(timer);
  }, []);

  const dismiss = () => {
    Animated.parallel([
      Animated.timing(translateY, { toValue: -100, duration: 200, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => onDismiss(toast.id));
  };

  const color = COLORS[toast.type];

  return (
    /*
     * Every toast in this product was silent to a screen reader.
     *
     * Measured across sixteen screens: zero live regions. So "Could not open
     * escrow — add a phone number before funding", "Marked done", "Referral
     * code not applied" — the entire feedback channel — appeared, waited three
     * and a half seconds and vanished, announcing nothing. Someone who could
     * not see the screen pressed a button and was told nothing had happened,
     * because as far as their software was concerned nothing had.
     *
     * `accessibilityLiveRegion` is the React Native prop and react-native-web
     * does not emit anything for it, the same gap that swallowed
     * `accessibilityState`. So the web attributes are set directly: `status`
     * for the ordinary case, `alert` with an assertive region for errors,
     * which is the one kind a person needs interrupting for.
     */
    <Animated.View
      style={[s.toast, { transform: [{ translateY }, { scale }], opacity }]}
      accessibilityLiveRegion={toast.type === 'error' ? 'assertive' : 'polite'}
      {...(Platform.OS === 'web'
        ? {
            role: toast.type === 'error' ? 'alert' : 'status',
            'aria-live': toast.type === 'error' ? 'assertive' : 'polite',
          }
        : null)}>
      <View style={[s.toastAccent, { backgroundColor: color }]} />
      <View style={[s.toastIcon, { backgroundColor: alpha(color, 0.12) }]}>
        <Ionicons name={ICONS[toast.type]} size={20} color={color} />
      </View>
      <View style={s.toastContent}>
        <Text style={s.toastTitle}>{toast.title}</Text>
        {!!toast.message && <Text style={s.toastMsg}>{toast.message}</Text>}
      </View>
      <TouchableOpacity onPress={dismiss} style={s.toastClose}>
        <Ionicons name="close" size={16} color={palette.textGhost} />
      </TouchableOpacity>
    </Animated.View>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const insets = useSafeAreaInsets();

  const show = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    setToasts(prev => [{ ...toast, id }, ...prev].slice(0, 3)); // max 3 toasts
  }, []);

  useEffect(() => {
    globalShowToast = show;
    return () => { globalShowToast = null; };
  }, [show]);

  const dismiss = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  return (
    <>
      {children}
      {/*
        * The live region lives on the container, which is always mounted.
        *
        * A polite region that appears at the same moment as its own text is
        * unreliable — several screen readers only announce changes to a region
        * they were already watching. Errors carry their own `alert` role on
        * the item, which is its own assertive region and does not need this.
        */}
      <View
        style={[s.container, { top: insets.top + 8 }]}
        pointerEvents="box-none"
        accessibilityLiveRegion="polite"
        {...(Platform.OS === 'web' ? { role: 'status', 'aria-live': 'polite' } : null)}>
        {toasts.map(t => (
          <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 9999,
    gap: spacing.sm,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    paddingLeft: 0,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: palette.border,
    // Shadow
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
  },
  toastAccent: {
    width: 4,
    borderRadius: 2,
    alignSelf: 'stretch',
    marginRight: spacing.md,
    marginLeft: 2,
  },
  toastIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  toastContent: { flex: 1 },
  toastTitle: { color: palette.text, fontSize: 14, fontWeight: '700' },
  toastMsg: { color: palette.textFaint, fontSize: 12, marginTop: 2, lineHeight: 16 },
  toastClose: { padding: spacing.sm },
});
