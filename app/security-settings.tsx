import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { Toggle } from '@/components/Toggle';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api, type StepUpAction, type TwoFactorStatus } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { StepUpPrompt } from '@/components/StepUpPrompt';
import { messageFor, withStepUp, type StepUpInput } from '@/lib/stepUp';
import { useAuth } from '@/lib/auth';
import { getBiometricType, isBiometricAvailable, setBiometricEnabled, isBiometricEnabled } from '@/lib/biometric';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * What each prompt says, keyed by the action it is proving.
 *
 * A map rather than nested ternaries: a third action turned the conditional
 * into something where the wrong branch would show reassuring copy above an
 * irreversible one.
 */
type SecurityAction = 'DISABLE_TWO_FACTOR' | 'REGENERATE_RECOVERY_CODES' | 'DELETE_ACCOUNT';

const PROMPT_COPY: Record<
  SecurityAction,
  { title: string; description: string; confirmLabel: string }
> = {
  DISABLE_TWO_FACTOR: {
    title: 'Turn off two-factor?',
    description:
      'This removes an extra layer of protection. Anyone with your password will be able to sign in.',
    confirmLabel: 'Turn off two-factor',
  },
  REGENERATE_RECOVERY_CODES: {
    title: 'Replace your recovery codes?',
    description:
      'Your previous recovery codes will stop working immediately, and the new ones are shown only once.',
    confirmLabel: 'Replace codes',
  },
  DELETE_ACCOUNT: {
    title: 'Delete your account?',
    description:
      'This cannot be undone. Your profile and history are erased; records of completed payments are kept so the other party’s books stay intact.',
    confirmLabel: 'Delete my account',
  },
};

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
 * telling the biggest lie. Nothing here is a literal any more: the two-factor
 * state is read from the server, the devices are a link to the screen that
 * lists them, biometric unlock is read from the device, and deleting the
 * account is something the server genuinely performs. `Passkey` remains a model
 * with no code behind it, which is why this screen does not mention passkeys.
 */
export default function SecuritySettingsScreen() {
  const router = useRouter();
  const { signOut } = useAuth();

  // `null` means "not answered yet", which is different from "off" and has to
  // stay different: showing "off" while the request is in flight tells someone
  // their account is unprotected when it may not be.
  const [twoFactor, setTwoFactor] = useState<TwoFactorStatus | null>(null);
  const [twoFactorError, setTwoFactorError] = useState(false);

  /** Which sensitive action is awaiting confirmation, if any. */
  // Narrowed to what this screen raises, so the copy map cannot be missing an entry.
  const [prompt, setPrompt] = useState<SecurityAction | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  /** Held only until the user says they have written them down. */
  const [freshCodes, setFreshCodes] = useState<string[] | null>(null);

  const [biometric, setBiometric] = useState(false);
  const [biometricLabel, setBiometricLabel] = useState<string | null>(null);
  // Derived, not tracked: the delete button is busy exactly while the prompt
  // it opens is working. A separate flag could disagree with reality.
  const deleting = promptBusy && prompt === 'DELETE_ACCOUNT';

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

  /**
   * Runs the confirmed action, and only then changes what the screen claims.
   *
   * Nothing is applied optimistically: disabling two-factor optimistically
   * would tell someone their account is unprotected before the server agreed,
   * and if the call then failed they would be looking at a lie in the direction
   * that matters most.
   */
  const runPrompted = useCallback(
    async (input: StepUpInput) => {
      if (!prompt || promptBusy) return;
      setPromptBusy(true);
      setPromptError(null);
      try {
        if (prompt === 'DISABLE_TWO_FACTOR') {
          await withStepUp(prompt, input, (token) => api.disableTwoFactor(token));
          setPrompt(null);
          // Refetched, never assumed.
          await loadTwoFactor();
          showToast('success', 'Two-factor is off', 'Signing in now needs only your password.');
        } else if (prompt === 'REGENERATE_RECOVERY_CODES') {
          const result = await withStepUp(prompt, input, (token) =>
            api.regenerateRecoveryCodes(token),
          );
          setPrompt(null);
          setFreshCodes(result.recoveryCodes);
          await loadTwoFactor();
        } else if (prompt === 'DELETE_ACCOUNT') {
          await withStepUp(prompt, input, (token) => api.deleteAccount(token));
          setPrompt(null);
          showToast('success', 'Account deleted');
          await signOut();
          router.replace('/login');
        }
      } catch (err) {
        setPromptError(messageFor(err));
      } finally {
        setPromptBusy(false);
      }
    },
    [loadTwoFactor, prompt, promptBusy, router, signOut],
  );

  const toggleBiometric = async (next: boolean) => {
    setBiometric(next);
    try {
      await setBiometricEnabled(next);
    } catch {
      setBiometric(!next);
      showToast('error', 'Could not change that');
    }
  };

  /**
   * Deleting an account, which could not be started on web at all.
   *
   * This was `Alert.alert`, and React Native Web has no implementation of it —
   * no dialog, no handler, no error. `lib/confirm.ts` exists because twenty-one
   * call sites were found dead the same way; this one was missed, and it is the
   * most consequential of them.
   *
   * Still does not delete. The confirmation establishes intent and the step-up
   * that follows establishes that it is really them, which is the part a stolen
   * access token cannot supply.
   */
  const confirmDelete = async () => {
    if (
      await confirm({
        title: 'Delete your account?',
        message: 'This removes your profile, campaigns and history. It cannot be undone.',
        confirmLabel: 'Delete',
        destructive: true,
      })
    ) {
      setPrompt('DELETE_ACCOUNT');
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Security</ScreenTitle>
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
              <Toggle value={biometric} onValueChange={toggleBiometric} label="Unlock with biometrics" />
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
              <Loading size="small" color={palette.textMuted} />
            </View>
          ) : twoFactorError ? (
            <View>
              <Text style={s.empty}>
                Could not load your two-factor status. This does not change your account.
              </Text>
              <PressableScale onPress={loadTwoFactor} accessibilityRole="button">
                <Text style={s.link}>Try again</Text>
              </PressableScale>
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
                <PressableScale
                  style={s.action}
                  onPress={() => router.push('/two-factor-setup')}
                  accessibilityRole="button"
                  accessibilityLabel="Turn on two-factor authentication"
                >
                  <Text style={s.actionText}>Turn on two-factor</Text>
                </PressableScale>
              ) : (
                <>
                  <PressableScale
                    style={s.actionQuiet}
                    onPress={() => setPrompt('REGENERATE_RECOVERY_CODES')}
                    accessibilityRole="button"
                    accessibilityLabel="Replace your recovery codes"
                  >
                    <Text style={s.actionQuietText}>Replace recovery codes</Text>
                  </PressableScale>
                  <PressableScale
                    style={s.actionQuiet}
                    onPress={() => setPrompt('DISABLE_TWO_FACTOR')}
                    accessibilityRole="button"
                    accessibilityLabel="Turn off two-factor authentication"
                  >
                    <Text style={s.actionDanger}>Turn off two-factor</Text>
                  </PressableScale>
                </>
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
          <PressableScale
            style={s.action}
            onPress={() => router.push('/sessions')}
            accessibilityRole="button"
            accessibilityLabel="Manage signed-in devices"
          >
            <Text style={s.actionText}>Manage devices</Text>
          </PressableScale>
        </View>

        <Text style={s.sectionTitle}>Danger zone</Text>
        <PressableScale
          onPress={confirmDelete}
          disabled={deleting}
          style={s.dangerCard}
          accessibilityRole="button" accessibilityLabel="Delete this account">
          <Ionicons name="trash-outline" size={18} color={palette.danger} />
          <Text style={s.dangerText}>{deleting ? 'Deleting…' : 'Delete account'}</Text>
        </PressableScale>
        <Text style={s.dangerNote}>
          Permanent. If money is still held in escrow for you, the server will refuse until it is
          settled — leaving with an unreleased payment would strand it.
        </Text>
      </ScrollView>

      {prompt ? (
        <StepUpPrompt
          visible
          action={prompt}
          twoFactorEnabled={Boolean(twoFactor?.enabled)}
          submitting={promptBusy}
          error={promptError}
          title={PROMPT_COPY[prompt].title}
          description={PROMPT_COPY[prompt].description}
          confirmLabel={PROMPT_COPY[prompt].confirmLabel}
          onSubmit={runPrompted}
          onCancel={() => {
            setPrompt(null);
            setPromptError(null);
          }}
        />
      ) : null}

      {/* Held in memory only, and gone the moment the person says they are
          saved. Nothing writes them anywhere, so reopening cannot show them. */}
      {freshCodes ? (
        <Modal visible transparent animationType="fade">
          <View style={s.codesBackdrop}>
            <View style={s.codesSheet}>
              <Text style={s.codesTitle} accessibilityRole="header">
                Your new recovery codes
              </Text>
              <Text style={s.codesCopy}>
                Save these now. We keep only a hash, so they cannot be shown again. Your previous
                codes no longer work.
              </Text>

              <View style={s.codesBox}>
                {freshCodes.map((c) => (
                  <Text key={c} selectable style={s.code}>
                    {c}
                  </Text>
                ))}
              </View>
              {/* Length of what the server returned, never a stored count. */}
              <Text style={s.codesNote}>{freshCodes.length} codes. Each works once.</Text>

              <PressableScale
                style={s.action}
                onPress={async () => {
                  await Clipboard.setStringAsync(freshCodes.join('\n'));
                  showToast('success', 'Copied', 'Store them somewhere only you can reach.');
                }}
                accessibilityRole="button"
                accessibilityLabel="Copy all recovery codes"
              >
                <Text style={s.actionText}>Copy all codes</Text>
              </PressableScale>

              <PressableScale
                style={s.actionQuiet}
                onPress={() => setFreshCodes(null)}
                accessibilityRole="button"
                accessibilityLabel="I have saved my recovery codes"
              >
                <Text style={s.actionQuietText}>I’ve saved them</Text>
              </PressableScale>
            </View>
          </View>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  flexOne: { flex: 1 },
  /* The accent, not a hue of its own. These two were the only blue on the
     screen — no icon, no tint, nothing else agreeing with them — while the
     same link on login is `palette.primary`. The two-factor screens keep
     their blue, where it is a shield, a tint and a link that belong
     together. */
  link: { color: palette.primary, fontSize: 14, fontWeight: '500', marginTop: spacing.sm },
  action: {
    marginTop: spacing.md,
    backgroundColor: palette.brand,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  actionText: { color: palette.onPrimary, fontSize: 14, fontWeight: '600' },
  actionQuiet: { paddingVertical: spacing.md, marginTop: spacing.xs },
  actionQuietText: { color: palette.primary, fontSize: 14, fontWeight: '600' },
  actionDanger: { color: palette.danger, fontSize: 14, fontWeight: '600' },
  codesBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  codesSheet: { width: '100%', maxWidth: 360, backgroundColor: palette.surfaceHigh, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, padding: spacing.lg },
  codesTitle: { fontSize: 17, fontWeight: '700', color: palette.text, textAlign: 'center' },
  codesCopy: { fontSize: 13, lineHeight: 19, color: palette.textMuted, textAlign: 'center', marginTop: spacing.sm, marginBottom: spacing.md },
  codesBox: { backgroundColor: palette.surfaceRaised, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border, padding: spacing.md, gap: 5 },
  code: { fontSize: 15, letterSpacing: 1, color: palette.text, textAlign: 'center', fontWeight: '500' },
  codesNote: { fontSize: 12, color: palette.textMuted, textAlign: 'center', marginTop: spacing.sm },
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
