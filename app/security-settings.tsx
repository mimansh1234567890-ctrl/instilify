import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api, type TwoFactorStatus } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { getBiometricType, isBiometricAvailable, setBiometricEnabled, isBiometricEnabled } from '@/lib/biometric';

/**
 * Security, with nothing on it invented.
 *
 * This screen previously showed a security score of 95, three signed-in
 * devices, four login attempts including a failed one from Hyderabad, and a
 * two-factor toggle that defaulted to on. None of it existed. Every value was
 * a literal in this file.
 *
 * That is worse than an unfinished screen. A person reads "2FA enabled" and
 * three known devices and concludes their account is protected — so the one
 * page whose entire job is telling the truth about account safety was the page
 * telling the biggest lie. `Session`, `TwoFactor` and `Passkey` are all models
 * with no code behind them; until something writes to them there is nothing
 * here to show.
 *
 * What remains is what is real: biometric unlock, which genuinely works, and
 * account deletion, which the server genuinely performs.
 */
export default function SecuritySettingsScreen() {
  const router = useRouter();
  const { signOut } = useAuth();

  // `null` means "not answered yet", which is different from "off" and has to
  // stay different: showing "off" while the request is in flight tells someone
  // their account is unprotected when it may not be.
  const [twoFactor, setTwoFactor] = useState<TwoFactorStatus | null>(null);
  const [twoFactorError, setTwoFactorError] = useState(false);

  const [biometric, setBiometric] = useState(false);
  const [biometricLabel, setBiometricLabel] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadTwoFactor = useCallback(async () => {
    setTwoFactorError(false);
    try {
      setTwoFactor(await api.twoFactorStatus());
    } catch {
      // Left as an error rather than defaulting to a value: a wrong answer
      // here is worse than no answer.
      setTwoFactorError(true);
    }
  }, []);

  const load = useCallback(async () => {
    if (!(await isBiometricAvailable())) return;
    const type = await getBiometricType();
    setBiometricLabel(type === 'face' ? 'Face ID' : 'Touch ID');
    // Reflect the real stored setting rather than defaulting the switch on.
    setBiometric(await isBiometricEnabled());
  }, []);

  useEffect(() => {
    load();
    loadTwoFactor();
  }, [load, loadTwoFactor]);

  const toggleBiometric = async (next: boolean) => {
    setBiometric(next);
    try {
      await setBiometricEnabled(next);
    } catch {
      setBiometric(!next);
      showToast('error', 'Could not change that');
    }
  };

  const confirmDelete = () => {
    Alert.alert(
      'Delete your account?',
      'This removes your profile, campaigns and history. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await api.deleteAccount();
              showToast('success', 'Account deleted');
              await signOut();
              router.replace('/login');
            } catch (err) {
              // The server refuses while an escrow still holds money, which is
              // the useful answer rather than a generic failure.
              showToast('error', 'Could not delete', err instanceof Error ? err.message : undefined);
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Security</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 40 }}>
        <Text style={s.sectionTitle}>Sign-in</Text>
        <View style={s.group}>
          {biometricLabel ? (
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{biometricLabel}</Text>
                <Text style={s.rowDesc}>Unlock the app without typing your password.</Text>
              </View>
              <Switch
                value={biometric}
                onValueChange={toggleBiometric}
                trackColor={{ false: palette.fill, true: alpha(palette.primary, 0.5) }}
                thumbColor={biometric ? palette.primary : palette.textGhost}
              />
            </View>
          ) : (
            <Text style={s.empty}>This device does not support biometric unlock.</Text>
          )}
        </View>

        <Text style={s.sectionTitle}>Password</Text>
        <View style={s.group}>
          <Text style={s.empty}>
            You can reset your password from the sign-in screen. Changing it while signed in is not
            built yet.
          </Text>
        </View>

        {/* Read from GET /auth/2fa. Until that call returns, this says it is
            still loading rather than guessing at "off" — a security page that
            briefly claims the account is unprotected is its own kind of lie. */}
        <Text style={s.sectionTitle}>Two-factor authentication</Text>
        <View style={s.group}>
          {twoFactor === null ? (
            <View style={s.rowBetween}>
              <Text style={s.empty}>Checking…</Text>
              <ActivityIndicator size="small" color={palette.textMuted} />
            </View>
          ) : twoFactorError ? (
            <View>
              <Text style={s.empty}>
                Could not load your two-factor status. This does not change your account.
              </Text>
              <TouchableOpacity onPress={loadTwoFactor} accessibilityRole="button">
                <Text style={s.link}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={s.rowBetween}>
                <View style={s.flexOne}>
                  <Text style={s.rowTitle}>
                    {twoFactor.enabled ? 'On' : 'Off'}
                  </Text>
                  <Text style={s.rowDesc}>
                    {twoFactor.enabled
                      ? 'Signing in asks for a code from your authenticator app.'
                      : 'Add a code from your phone on top of your password.'}
                  </Text>
                </View>
                <Ionicons
                  name={twoFactor.enabled ? 'shield-checkmark' : 'shield-outline'}
                  size={22}
                  color={twoFactor.enabled ? palette.mint : palette.textMuted}
                />
              </View>

              {!twoFactor.enabled ? (
                <TouchableOpacity
                  style={s.action}
                  onPress={() => router.push('/two-factor-setup')}
                  accessibilityRole="button"
                  accessibilityLabel="Turn on two-factor authentication"
                >
                  <Text style={s.actionText}>Turn on two-factor</Text>
                </TouchableOpacity>
              ) : (
                <Text style={s.empty}>
                  Turning it off and replacing your recovery codes are not built into this screen
                  yet. Both work through the API and land here next.
                </Text>
              )}
            </>
          )}
        </View>

        {/* Counted from the list the server returns, never remembered. */}
        <Text style={s.sectionTitle}>Signed-in devices</Text>
        <View style={s.group}>
          <Text style={s.empty}>
            See everything currently signed in to your account, and sign out anything you do not
            recognise.
          </Text>
          <TouchableOpacity
            style={s.action}
            onPress={() => router.push('/sessions')}
            accessibilityRole="button"
            accessibilityLabel="Manage signed-in devices"
          >
            <Text style={s.actionText}>Manage devices</Text>
          </TouchableOpacity>
        </View>

        <Text style={s.sectionTitle}>Danger zone</Text>
        <TouchableOpacity
          onPress={confirmDelete}
          disabled={deleting}
          style={s.dangerCard}
          accessibilityRole="button">
          <Ionicons name="trash-outline" size={18} color={palette.danger} />
          <Text style={s.dangerText}>{deleting ? 'Deleting…' : 'Delete account'}</Text>
        </TouchableOpacity>
        <Text style={s.dangerNote}>
          Permanent. If money is still held in escrow for you, the server will refuse until it is
          settled — leaving with an unreleased payment would strand it.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  flexOne: { flex: 1 },
  link: { color: palette.blue, fontSize: 14, fontWeight: '500', marginTop: spacing.sm },
  action: {
    marginTop: spacing.md,
    backgroundColor: palette.blue,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  actionText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: palette.text, fontSize: 17, fontWeight: '700' },
  sectionTitle: {
    color: palette.textDim,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  group: {
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowTitle: { color: palette.text, fontSize: 15, fontWeight: '600' },
  rowDesc: { color: palette.textDim, fontSize: 12, lineHeight: 18, marginTop: 2 },
  empty: { color: palette.textDim, fontSize: 13, lineHeight: 20 },
  dangerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: alpha(palette.danger, 0.1),
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  dangerText: { color: palette.danger, fontSize: 15, fontWeight: '700' },
  dangerNote: { color: palette.textGhost, fontSize: 12, lineHeight: 18, marginTop: spacing.sm },
});
