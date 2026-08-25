import { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { alpha, gradients, palette, radius, spacing } from '@/constants/theme';
import { authenticateWithBiometric, isBiometricAvailable, isBiometricEnabled } from '@/lib/biometric';

/**
 * The lock the settings toggle has always promised.
 *
 * "Biometric Lock — Face ID / Touch ID" was a switch wired to `useState`: it
 * forgot itself on reload and gated nothing. The login screen had a biometric
 * button too, which could not work by construction — the session is restored
 * before that screen is ever reachable, so a scan there had nothing to unlock
 * and simply showed "Welcome back!" over an unchanged screen.
 *
 * A lock belongs where there *is* something to protect: after the session has
 * been restored, before the app is shown. It re-arms when the app is
 * backgrounded, which is the case the feature is actually for — someone else
 * picking up an unlocked phone.
 */
export function BiometricGate({ children }: { children: React.ReactNode }) {
  const [armed, setArmed] = useState<boolean | null>(null);
  const [locked, setLocked] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const on = (await isBiometricEnabled()) && (await isBiometricAvailable());
      if (cancelled) return;
      setArmed(on);
      setLocked(on);
    })();
    return () => { cancelled = true; };
  }, []);

  // Re-lock on the way out, not on the way back: deciding at foreground time
  // races the scan prompt and can flash the app's contents first.
  useEffect(() => {
    if (!armed) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') setLocked(true);
    });
    return () => sub.remove();
  }, [armed]);

  const unlock = useCallback(async () => {
    setFailed(false);
    const ok = await authenticateWithBiometric();
    if (ok) setLocked(false);
    else setFailed(true);
  }, []);

  useEffect(() => {
    if (locked) unlock();
  }, [locked, unlock]);

  if (armed === null || !locked) return <>{children}</>;

  return (
    <View style={s.wrap}>
      <LinearGradient colors={gradients.brand} style={s.icon}>
        <Ionicons name="lock-closed" size={30} color={palette.onPrimary} />
      </LinearGradient>
      <Text style={s.title}>Instilify is locked</Text>
      <Text style={s.sub}>
        {failed
          ? 'That did not match. Try again to unlock.'
          : 'Unlock with Face ID or your fingerprint.'}
      </Text>
      <TouchableOpacity onPress={unlock} activeOpacity={0.85} style={s.btn}>
        <Text style={s.btnText}>Unlock</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  icon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg },
  title: { fontSize: 20, fontWeight: '700', color: palette.text },
  sub: { fontSize: 14, color: palette.textDim, marginTop: 6, textAlign: 'center' },
  btn: {
    marginTop: spacing.xl, paddingHorizontal: 28, paddingVertical: spacing.md,
    borderRadius: radius.md, backgroundColor: alpha(palette.primary, 0.14),
  },
  btnText: { fontSize: 15, fontWeight: '700', color: palette.primary },
});
