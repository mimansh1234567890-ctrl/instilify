import React, { useState } from 'react';
import { Alert, Share, View, Text, ScrollView, StyleSheet, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Toggle } from '@/components/Toggle';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api, type PrivacySettings } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { useAuth } from '@/lib/auth';
import { showToast } from '@/components/Toast';
import { StepUpPrompt } from '@/components/StepUpPrompt';
import { messageFor, withStepUp, type StepUpInput } from '@/lib/stepUp';

type PrivacyAction = 'EXPORT_DATA' | 'DELETE_ACCOUNT';

const PROMPT_COPY: Record<
  PrivacyAction,
  { title: string; description: string; confirmLabel: string }
> = {
  EXPORT_DATA: {
    title: 'Download your data?',
    description:
      'This gathers everything held about you into one file. Because that is all of it at once, please confirm it is you.',
    confirmLabel: 'Prepare my data',
  },
  DELETE_ACCOUNT: {
    title: 'Delete your account?',
    description:
      'This cannot be undone. Your profile and history are erased; records of completed payments are kept so the other party’s books stay intact.',
    confirmLabel: 'Delete my account',
  },
};

export default function PrivacySettingsScreen() {
  const router = useRouter();
  const { signOut } = useAuth();
  const [prompt, setPrompt] = useState<PrivacyAction | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);

  // Decides which factor the prompt asks for. A failure here leaves it false,
  // which asks for a password — the server still enforces the real requirement,
  // so a wrong guess is a worse prompt rather than a weaker check.
  React.useEffect(() => {
    api
      .twoFactorStatus()
      .then((status) => setTwoFactorEnabled(Boolean(status?.enabled)))
      .catch(() => setTwoFactorEnabled(false));
  }, []);

  const busy: 'export' | 'delete' | null = promptBusy
    ? prompt === 'EXPORT_DATA'
      ? 'export'
      : 'delete'
    : null;

  /**
   * Both of these are step-up proofed.
   *
   * They are the two rights this screen exists to offer, and also the two
   * requests worth the most to someone holding a stolen token: one hands over
   * every piece of personal data at once, the other cannot be undone.
   */
  const runPrompted = async (input: StepUpInput) => {
    if (!prompt || promptBusy) return;
    setPromptBusy(true);
    setPromptError(null);
    try {
      if (prompt === 'EXPORT_DATA') {
        const data = await withStepUp(prompt, input, (token) => api.exportAccount(token));
        setPrompt(null);
        // Sharing rather than writing to disk: the export contains everything
        // held about the person, and the share sheet lets them choose where it
        // goes instead of this deciding for them.
        await Share.share({
          title: 'Your Instilify data',
          message: JSON.stringify(data, null, 2).slice(0, 100_000),
        });
      } else {
        await withStepUp(prompt, input, (token) => api.deleteAccount(token));
        setPrompt(null);
        showToast('success', 'Account deleted');
        await signOut();
        router.replace('/login');
      }
    } catch (err) {
      // The server refuses deletion while an escrow still holds money. That is
      // the useful answer, so it is shown rather than a generic failure.
      setPromptError(messageFor(err));
    } finally {
      setPromptBusy(false);
    }
  };

  const exportData = () => setPrompt('EXPORT_DATA');

  const confirmDelete = async () => {
    // Establishes intent only; the prompt that follows establishes that it is
    // really them. Through `confirm` because Alert.alert does nothing on web,
    // which left the only working deletion path unreachable there.
    if (await confirm({
      title: 'Delete your account?',
      message: 'This removes your profile, campaigns and history. It cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    })) {
      setPrompt('DELETE_ACCOUNT');
    }
  };
  
  /**
   * These were six switches in component state that nothing ever saved.
   *
   * A creator could turn off "show earnings", watch it move, and still have the
   * figure on their profile — and it reset on the next launch. That is worse
   * than an absent feature, because they believe they are private and act on
   * it. Now each one is stored and enforced server-side, and the two that could
   * not be enforced are gone rather than displayed.
   */
  const [settings, setSettings] = useState<PrivacySettings | null>(null);
  const [settingsFailed, setSettingsFailed] = useState(false);
  const [saving, setSaving] = useState<keyof PrivacySettings | null>(null);

  const loadSettings = React.useCallback(async () => {
    setSettingsFailed(false);
    try {
      setSettings(await api.getPrivacy());
    } catch {
      setSettingsFailed(true);
    }
  }, []);

  React.useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  /**
   * Moves the switch optimistically, then puts it back if the save fails.
   *
   * The alternative — waiting for the round trip — makes a privacy toggle feel
   * broken on a slow connection. What must never happen is the switch staying
   * moved when the server did not agree, so the catch restores the old value
   * and says so.
   */
  const toggle = async (key: keyof PrivacySettings) => {
    if (!settings || saving) return;
    const next = !settings[key];
    setSettings({ ...settings, [key]: next });
    setSaving(key);
    try {
      setSettings(await api.updatePrivacy({ [key]: next }));
    } catch {
      setSettings({ ...settings, [key]: !next });
      showToast('error', 'Could not save that', 'Your setting has not been changed.');
    } finally {
      setSaving(null);
    }
  };

  const SettingRow = ({ title, desc, value, onToggle, busy }: { title: string, desc: string, value: boolean, onToggle: () => void, busy?: boolean }) => (
    <View style={s.settingRow}>
      <View style={{ flex: 1, paddingRight: spacing.lg }}>
        <Text style={s.settingTitle}>{title}</Text>
        <Text style={s.settingDesc}>{desc}</Text>
      </View>
      <Toggle value={value} onValueChange={onToggle} disabled={busy} label={title} />
    </View>
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Privacy" />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        
        {settingsFailed ? (
          <View style={s.sectionGroup}>
            <Text style={s.settingDesc}>
              Could not load your privacy settings, so they are not shown rather than guessed.
              Nothing has changed.
            </Text>
            <PressableScale onPress={loadSettings}>
              <Text style={[s.settingTitle, { color: palette.primary, marginTop: spacing.sm }]}>
                Try again
              </Text>
            </PressableScale>
          </View>
        ) : null}

        {settings ? (
          <>
            <Text style={s.sectionTitle}>Profile Visibility</Text>
            <View style={s.sectionGroup}>
              <SettingRow
                title="Appear in Creator Search"
                desc="Let brands find you in the Creator Marketplace. Turning this off removes you from search; anyone you are already working with is unaffected."
                value={settings.discoverable}
                busy={saving === 'discoverable'}
                onToggle={() => toggle('discoverable')}
              />
              <SettingRow
                title="Show Audience Size"
                desc="Display your follower count and engagement rate on your public profile."
                value={settings.showAudienceSize}
                busy={saving === 'showAudienceSize'}
                onToggle={() => toggle('showAudienceSize')}
              />
              <SettingRow
                title="Show Your Rate"
                desc="Display your advertised rate per post on your public profile."
                value={settings.showRates}
                busy={saving === 'showRates'}
                onToggle={() => toggle('showRates')}
              />
            </View>

            <Text style={s.sectionTitle}>Communications</Text>
            <View style={s.sectionGroup}>
              <SettingRow
                title="Allow Direct Messages"
                desc="Let brands message you without an existing deal. Turning this off does not close conversations you are already in."
                value={settings.allowDirectMessages}
                busy={saving === 'allowDirectMessages'}
                onToggle={() => toggle('allowDirectMessages')}
              />

              {/* The per-person version of the toggle above, and the only way
                  back from a block — without a list it is a setting somebody
                  applies in a bad moment and then cannot find again. */}
              <PressableScale
                onPress={() => router.push('/blocked-accounts')}
                style={s.linkRow}
                accessibilityRole="button"
                accessibilityLabel="Blocked accounts"
              >
                <View style={{ flex: 1 }}>
                  <Text style={s.linkTitle}>Blocked accounts</Text>
                  <Text style={s.linkDesc}>
                    People you have stopped messages with, and how to undo it.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={palette.textDim} />
              </PressableScale>
            </View>
          </>
        ) : null}

        <PressableScale onPress={exportData} disabled={busy !== null} style={s.dangerBtn}>
          <Text style={s.dangerText}>{busy === 'export' ? 'Preparing…' : 'Request Data Archive'}</Text>
        </PressableScale>

        <PressableScale
          onPress={confirmDelete}
          disabled={busy !== null}
          style={[s.dangerBtn, { marginTop: spacing.md, borderWidth: 0, backgroundColor: alpha(palette.danger, 0.1) }]}>
          <Text style={[s.dangerText, { color: palette.danger }]}>
            {busy === 'delete' ? 'Deleting…' : 'Delete Account'}
          </Text>
        </PressableScale>

        <Text style={s.dangerNote}>
          Deleting is permanent. If money is still held in escrow for you, the server will refuse
          until it is settled — leaving with an unreleased payment would strand it.
        </Text>

      </ScrollView>

      {prompt ? (
        <StepUpPrompt
          visible
          action={prompt}
          twoFactorEnabled={twoFactorEnabled}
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
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.sm },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 56,
    paddingVertical: spacing.sm,
  },
  linkTitle: { color: palette.text, fontSize: 15, fontWeight: '600' },
  linkDesc: { color: palette.textDim, fontSize: 13, lineHeight: 18, marginTop: 2 },
  sectionGroup: { backgroundColor: palette.surfaceRaised, borderTopWidth: 1, borderBottomWidth: 1, borderColor: palette.border },
  settingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, borderBottomWidth: 1, borderBottomColor: palette.border },
  settingTitle: { fontSize: 16, fontWeight: '600', color: palette.text, marginBottom: spacing.xs },
  settingDesc: { fontSize: 12, color: palette.textDim, lineHeight: 18 },
  dangerBtn: { marginHorizontal: spacing.lg, marginTop: spacing.xl, paddingVertical: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, alignItems: 'center' },
  dangerNote: {
    color: palette.textGhost, fontSize: 12, lineHeight: 18,
    marginTop: spacing.md, paddingHorizontal: spacing.xs,
  },
  dangerText: { fontSize: 14, fontWeight: '700', color: palette.text },
});
