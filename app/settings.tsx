import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Switch, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { Toggle } from '@/components/Toggle';
import { useAuth } from '@/lib/auth';
import { useStaff } from '@/lib/useStaff';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { confirm } from '@/lib/confirm';
import { showToast } from '@/components/Toast';
import { registerForPush } from '@/lib/push';
import {
  authenticateWithBiometric,
  isBiometricAvailable,
  isBiometricEnabled,
  setBiometricEnabled,
} from '@/lib/biometric';
import { ScreenTitle } from '@/components/ScreenTitle';

type SettingItem = {
  icon: string;
  label: string;
  sublabel?: string;
  type: 'link' | 'toggle' | 'danger';
  value?: boolean;
  onPress?: () => void;
};

function SettingRow({ item, onToggle }: { item: SettingItem; onToggle?: (v: boolean) => void }) {
  return (
    <TouchableOpacity
      activeOpacity={item.type === 'toggle' ? 1 : 0.7}
      onPress={item.type !== 'toggle' ? item.onPress : undefined}
      style={s.settingRow}
    >
      {/* Neutral, like the profile menu.
          Every row here was orange — eight of them, so orange marked nothing.
          The two navigation lists in this app now match: a settings list is
          somewhere you go, not something being recommended, and the only rows
          that carry a colour are the ones that carry a warning. */}
      <View style={[s.settingIcon, item.type === 'danger' && { backgroundColor: alpha(palette.danger, 0.12) }]}>
        <Ionicons
          name={item.icon as any}
          size={18}
          color={item.type === 'danger' ? palette.danger : palette.textDim}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.settingLabel, item.type === 'danger' && { color: palette.danger }]}>
          {item.label}
        </Text>
        {item.sublabel ? <Text style={s.settingSub}>{item.sublabel}</Text> : null}
      </View>
      {item.type === 'toggle' ? (
        <Toggle value={!!item.value} onValueChange={onToggle} label={item.label} />
      ) : item.type === 'link' ? (
        <Ionicons name="chevron-forward" size={18} color={palette.textGhost} />
      ) : null}
    </TouchableOpacity>
  );
}

export default function SettingsScreen() {
  const { isStaff } = useStaff();
  const router = useRouter();
  const { signOut, pushState } = useAuth();

  /* Counted, not asserted. `loaded` is what stops a failed request reading as
     "nothing connected" — the same distinction the creator dashboard now makes
     about money. */
  const { data: socials, loaded: socialsLoaded } = useServerData(
    () => api.getSocialAccounts() as Promise<unknown[]>,
    [] as unknown[],
  );
  const connectedLabel = !socialsLoaded
    ? 'Instagram, YouTube, TikTok'
    : socials.length === 0
      ? 'None connected yet'
      : `${socials.length} connected`;

  /**
   * These were two `useState(true)` toggles that persisted nothing and
   * controlled nothing — the screen simply asserted both were on. Push is now
   * a real registration with a real outcome, and email is stated rather than
   * offered, because there is no server-side preference to switch yet.
   */
  const [retryingPush, setRetryingPush] = useState(false);

  const pushSublabel = retryingPush
    ? 'Checking…'
    : pushState == null
      ? 'Not checked yet on this device'
      : pushState.ok
        ? 'On — this device is registered'
        : pushState.reason;
  // Was `useState(false)` and nothing else: the switch forgot itself on
  // reload and gated nothing. It now persists, and turning it on asks for a
  // scan first so the lock cannot be armed by someone who cannot pass it.
  const [biometric, setBiometric] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  useEffect(() => {
    (async () => {
      setBiometricAvailable(await isBiometricAvailable());
      setBiometric(await isBiometricEnabled());
    })();
  }, []);

  const toggleBiometric = async (next: boolean) => {
    if (next) {
      if (!(await isBiometricAvailable())) {
        showToast('error', 'Not available', 'No Face ID or fingerprint is set up on this device.');
        return;
      }
      if (!(await authenticateWithBiometric())) {
        showToast('error', 'Not enabled', 'The scan did not match, so the lock was left off.');
        return;
      }
    }
    await setBiometricEnabled(next);
    setBiometric(next);
    showToast('success', next ? 'Biometric lock on' : 'Biometric lock off',
      next ? 'Instilify will ask for a scan when you open it.' : 'Instilify will open without a scan.');
  };
  const [darkMode, setDarkMode] = useState(true);

  const handleLogout = async () => {
    if (await confirm({
      title: 'Sign out',
      message: 'Are you sure you want to sign out?',
      confirmLabel: 'Sign out',
      destructive: true,
    })) {
      await signOut();
    }
  };

  /**
   * The real deletion lives on Privacy & Security.
   *
   * This one confirmed "This action is permanent and cannot be undone" and
   * then ran `onPress: () => {}` — nothing, on every platform. Somebody who
   * meant to close their account would have believed they had. The flow that
   * works asks for a step-up proof first and then calls
   * `api.deleteAccount(stepUpToken)`, because deleting an account is not
   * something a borrowed phone should be able to do.
   */
  const handleDeleteAccount = () => router.push('/privacy-settings');

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <ScreenTitle style={s.headerTitle}>Settings</ScreenTitle>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
        {/* The only way into the staff area.
            /ops has had thirteen endpoints behind a StaffGuard since it
            landed and the app could reach none of them, partly because there
            was nowhere to go. Shown only to accounts the guard would let
            through, so it is not an advertisement of the surface's existence
            to everyone else. */}
        {isStaff ? (
          <>
            <Text style={s.sectionTitle}>Operations</Text>
            <View style={s.section}>
              <SettingRow item={{
                icon: 'construct-outline',
                label: 'Operations',
                sublabel: 'Queues, ledger, disputes and switches',
                type: 'link',
                onPress: () => router.push('/admin'),
              }} />
            </View>
          </>
        ) : null}

        {/* Account */}
        <Text style={s.sectionTitle}>Account</Text>
        <View style={s.section}>
          <SettingRow item={{ icon: 'person-outline', label: 'Edit Profile', type: 'link', onPress: () => router.push('/edit-profile') }} />
          {/* This row had no onPress at all — a dead control on the screen
              where a dead control matters most. */}
          <SettingRow item={{ icon: 'key-outline', label: 'Change Password', type: 'link', onPress: () => router.push('/change-password') }} />
          {/* "Visa •••• 4242" was invented. There is no stored card: a brand
              pays through the provider's checkout each time, and a creator is
              paid to the beneficiary they registered. */}
          <SettingRow item={{ icon: 'card-outline', label: 'Payout account', sublabel: 'Where your earnings are sent', type: 'link', onPress: () => router.push('/payout-account') }} />
          {/* The history beside the account. This screen was built, had a
              hardcoded ₹25K taken out of it by somebody fixing figures, and
              was never reachable from anywhere — 234 lines nobody could open. */}
          <SettingRow item={{ icon: 'receipt-outline', label: 'Payouts', sublabel: 'What has been paid, and what is still processing', type: 'link', onPress: () => router.push('/payouts') }} />
          {/* Beside the payout account, because it is the same kind of thing:
              where something of yours is sent. */}
          <SettingRow item={{ icon: 'cube-outline', label: 'Delivery addresses', sublabel: 'Where brands send products', type: 'link', onPress: () => router.push('/shipping-addresses') }} />
          <SettingRow item={{ icon: 'business-outline', label: 'Organization', sublabel: 'Manage team & billing', type: 'link' }} />
        </View>

        {/* Notifications */}
        <Text style={s.sectionTitle}>Notifications</Text>
        <View style={s.section}>
          {/* The real state, and tappable to try again — a toggle here would
              be claiming a control the app does not have. */}
          <SettingRow
            item={{
              icon: pushState?.ok ? 'notifications-outline' : 'notifications-off-outline',
              label: 'Push notifications',
              sublabel: pushSublabel,
              type: 'link',
              onPress: async () => {
                setRetryingPush(true);
                try {
                  const result = await registerForPush();
                  showToast(
                    result.ok ? 'success' : 'info',
                    result.ok ? 'Notifications on' : 'Not registered',
                    result.ok ? 'This device will get deal updates.' : result.reason,
                  );
                } finally {
                  setRetryingPush(false);
                }
              },
            }}
          />
          <SettingRow
            item={{
              icon: 'megaphone-outline',
              label: 'Advertising permission',
              sublabel: 'Brands asking to run ads from your handle',
              type: 'link',
              onPress: () => router.push('/ad-permissions'),
            }}
          />
          <SettingRow
            item={{
              icon: 'options-outline',
              label: 'What we notify you about',
              sublabel: 'Choose which pushes reach your phone',
              type: 'link',
              onPress: () => router.push('/notification-settings'),
            }}
          />
          {/* Stated, not offered: deal emails do go out, and there is no
              preference to turn them off yet, so a switch would be a lie. */}
          <SettingRow
            item={{
              icon: 'mail-outline',
              label: 'Email notifications',
              sublabel: 'On — deal updates are emailed to you',
              type: 'link',
            }}
          />
        </View>

        {/* Security */}
        <Text style={s.sectionTitle}>Security</Text>
        <View style={s.section}>
          <SettingRow
            item={{ icon: 'finger-print', label: 'Biometric Lock', sublabel: biometricAvailable ? 'Face ID / Touch ID' : 'Not set up on this device', type: 'toggle', value: biometric }}
            onToggle={toggleBiometric}
          />
          <SettingRow item={{ icon: 'shield-checkmark-outline', label: 'Two-Factor Auth', sublabel: 'Not enabled', type: 'link' }} />
          <SettingRow item={{ icon: 'lock-closed-outline', label: 'Privacy', type: 'link' }} />
        </View>

        {/* Appearance */}
        <Text style={s.sectionTitle}>Appearance</Text>
        <View style={s.section}>
          <SettingRow
            item={{ icon: 'moon-outline', label: 'Dark Mode', type: 'toggle', value: darkMode }}
            onToggle={setDarkMode}
          />
          <SettingRow item={{ icon: 'language-outline', label: 'Language', sublabel: 'English', type: 'link' }} />
          <SettingRow item={{ icon: 'text-outline', label: 'Font Size', sublabel: 'Default', type: 'link' }} />
        </View>

        {/* Integrations.

            Four rows used to sit here with no onPress and a hardcoded status:
            "Instagram · Connected", "TikTok · Not connected". Both halves were
            wrong. They went nowhere, and the words were string literals — the
            screen told every account its Instagram was connected, including
            accounts that had never connected anything.

            /connect-socials is the screen that actually does this, reading
            GET /social-accounts. One row that goes there beats four that
            describe a state nobody checked. Google Analytics went with them:
            nothing in the codebase integrates it. */}
        <Text style={s.sectionTitle}>Integrations</Text>
        <View style={s.section}>
          <SettingRow item={{
            icon: 'link-outline',
            label: 'Connected accounts',
            sublabel: connectedLabel,
            type: 'link',
            onPress: () => router.push('/connect-socials'),
          }} />
        </View>

        {/* About */}
        <Text style={s.sectionTitle}>About</Text>
        <View style={s.section}>
          <SettingRow item={{ icon: 'document-text-outline', label: 'Terms of Service', type: 'link' }} />
          <SettingRow item={{ icon: 'shield-outline', label: 'Privacy Policy', type: 'link' }} />
          <SettingRow item={{ icon: 'help-circle-outline', label: 'Help & Support', type: 'link' }} />
          <SettingRow item={{ icon: 'information-circle-outline', label: 'App Version', sublabel: 'v1.0.0 (build 1)', type: 'link' }} />
        </View>

        {/* Danger Zone */}
        <Text style={s.sectionTitle}>Danger Zone</Text>
        <View style={s.section}>
          <SettingRow item={{ icon: 'log-out-outline', label: 'Sign Out', type: 'danger', onPress: handleLogout }} />
          <SettingRow item={{ icon: 'trash-outline', label: 'Delete Account', type: 'danger', onPress: handleDeleteAccount }} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.sm,
    textTransform: 'uppercase', letterSpacing: 0.8,
  },
  section: {
    marginHorizontal: spacing.lg,
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.lg, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: palette.border,
  },
  settingIcon: {
    width: 32, height: 32, borderRadius: radius.sm,
    backgroundColor: palette.fill,
    alignItems: 'center', justifyContent: 'center',
  },
  settingLabel: { fontSize: 14, fontWeight: '600', color: palette.text },
  settingSub: { fontSize: 11, color: palette.textDim, marginTop: 1 },
});
