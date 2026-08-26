import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Appear, PressableScale } from '@/components/motion';
import { initials } from '@/constants/mockData';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { DEFAULT_BIO, useAuth } from '@/lib/auth';
import { confirm } from '@/lib/confirm';
import { useNotifications } from '@/lib/notifications';
import { showToast } from '@/components/Toast';
import { isBiometricAvailable, isBiometricEnabled, setBiometricEnabled, getBiometricType } from '@/lib/biometric';

export default function ProfileScreen() {
  const router = useRouter();
  const { user, signOut } = useAuth();

  const compact = (n: number) =>
    n >= 10_000_000 ? `${(n / 10_000_000).toFixed(1).replace(/\.0$/, '')}Cr`
    : n >= 100_000 ? `${(n / 100_000).toFixed(1).replace(/\.0$/, '')}L`
    : n >= 1_000 ? `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`
    : String(n);

  const cp = user?.creatorProfile;
  const stats = cp
    ? [
        { value: String(Math.round(cp.trustScore)), label: 'Trust', icon: 'shield-checkmark' as const, color: palette.mint },
        { value: compact(cp.followers ?? 0), label: 'Reach', icon: 'eye' as const, color: palette.brand },
        { value: `${(cp.engagement ?? 0).toFixed(1)}%`, label: 'Engage', icon: 'heart' as const, color: palette.brandStrong },
      ]
    : null;
  const { unreadCount } = useNotifications();
  const [reducedMotion, setReducedMotion] = useState(false);
  const [biometricOn, setBiometricOn] = useState(false);
  const [biometricType, setBiometricTypeState] = useState<'face' | 'fingerprint' | null>(null);

  // Animation
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(30)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, tension: 50, friction: 10, useNativeDriver: true }),
    ]).start();

    // Check biometric state. Three awaits before the first setState, so
    // leaving the screen mid-check would set state on an unmounted component.
    let cancelled = false;
    (async () => {
      const available = await isBiometricAvailable();
      if (cancelled) return;
      if (available) {
        const type = await getBiometricType();
        if (cancelled) return;
        setBiometricTypeState(type);
        const enabled = await isBiometricEnabled();
        if (cancelled) return;
        setBiometricOn(enabled);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const name = user?.name ?? 'Instilify user';
  const handle = user?.handle ?? '@you';
  const bio = user?.bio?.trim() || DEFAULT_BIO;

  const sheet = (title: string, message: string, icon: string, accent: string) =>
    router.push({ pathname: '/modal', params: { title, message, icon, accent } });

  const confirmSignOut = async () => {
    const doSignOut = async () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await signOut();
      showToast('info', 'Signed out', 'See you next time.');
      router.replace('/login');
    };

    /*
     * This screen already knew Alert.alert has no web implementation, and
     * worked around it by signing out immediately — so a web user was logged
     * out with no confirmation at all. `confirm` asks on both platforms
     * instead, and the other ten sites in the app had no workaround: on web
     * they opened nothing and did nothing.
     */
    if (await confirm({
      title: 'Log out',
      message: `Sign out of ${handle}?`,
      confirmLabel: 'Log out',
      destructive: true,
    })) {
      await doSignOut();
    }
  };

  const menu = [
    {
      icon: 'notifications-outline' as const,
      label: 'Notifications',
      accent: palette.brand,
      badge: unreadCount,
      onPress: () => router.push('/notifications'),
    },
    {
      icon: 'shield-checkmark-outline' as const,
      label: 'Privacy & Security',
      accent: palette.primaryLight,
      onPress: () => router.push('/security-settings'),
    },
    {
      icon: 'card-outline' as const,
      label: 'Payment Methods',
      accent: palette.brandStrong,
      onPress: () => router.push('/payment-methods'),
    },
    {
      icon: 'link-outline' as const,
      label: 'Connected Accounts',
      accent: palette.brand,
      onPress: () => router.push('/connect-socials'),
    },
    {
      /**
       * The record, above the score, because it is the thing a creator can
       * actually hand to someone else.
       *
       * The server has been able to issue signed, publicly verifiable earnings
       * proofs — and render them at `/proof/:id` without a login — for some
       * time, and nothing in the app linked to any of it. A creator could not
       * see, issue or share the one document this platform can produce that
       * nobody else can.
       */
      icon: 'shield-checkmark-outline' as const,
      label: 'Your Record',
      accent: palette.primaryLight,
      onPress: () => router.push('/proof'),
    },
    {
      // Built from settled deals, not follower count — so it is worth showing
      // a creator exactly what moves it.
      icon: 'trending-up-outline' as const,
      label: 'Creator Score',
      accent: palette.mint,
      onPress: () => router.push('/creator-score'),
    },
    {
      icon: 'wallet-outline' as const,
      label: 'Financial Centre',
      accent: palette.cyan,
      onPress: () => router.push('/financial-centre'),
    },
    {
      icon: 'bookmark-outline' as const,
      label: 'Saved Creators',
      accent: palette.pink,
      onPress: () => router.push('/saved-creators'),
    },
    {
      icon: 'newspaper-outline' as const,
      label: 'Media Kit',
      accent: palette.indigo,
      onPress: () => router.push('/media-kit'),
    },
    {
      icon: 'folder-outline' as const,
      label: 'Documents & Tax',
      accent: palette.amber,
      onPress: () => router.push('/documents'),
    },
    {
      icon: 'calendar-outline' as const,
      label: 'Calendar',
      accent: palette.danger,
      onPress: () => router.push('/calendar'),
    },
    {
      icon: 'stats-chart-outline' as const,
      label: 'Reports',
      accent: palette.blue,
      onPress: () => router.push('/reports'),
    },
    {
      icon: 'gift-outline' as const,
      label: 'Rewards & Referrals',
      accent: palette.mint,
      onPress: () => router.push('/referral'),
    },
    {
      icon: 'settings-outline' as const,
      label: 'Settings',
      accent: palette.textDim,
      onPress: () => router.push('/settings'),
    },
    {
      icon: 'help-circle-outline' as const,
      label: 'Help & Support',
      accent: palette.primaryLight,
      onPress: () => router.push('/support'),
    },
    {
      icon: 'document-text-outline' as const,
      label: 'Terms & Policies',
      accent: palette.textFaint,
      onPress: () => sheet('Terms & Policies', 'Our terms of service and privacy policy will be published before public launch.', 'document-text', palette.textFaint),
    },
  ];

  return (
    <ScrollView style={s.container} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 50 }}>
      {/* Profile Header */}
      <Appear index={0} style={s.header}>
        <View style={s.avatarOuter}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatarGrad}>
            <View style={s.avatarInner}>
              <Text style={s.avatarText}>{initials(name)}</Text>
            </View>
          </LinearGradient>
        </View>
        <Text style={s.name}>{name}</Text>
        <Text style={s.handle}>{handle}</Text>
        <Text style={s.bio}>{bio}</Text>

        {/**
          * The three numbers on a creator's own profile were literals: Trust
          * 92, Reach 2.1M, Engage 4.8%. Every account saw the same ones, on
          * the most personal screen in the app, and the platform has never
          * seen a single follower of anyone's — reach and engagement come
          * from connected social accounts, which is a separate flow.
          *
          * Trust is real and comes with the profile. The other two show what
          * has actually been measured, which for an account with nothing
          * connected is zero, and zero is the answer.
          */}
        {!!stats && (
          <View style={s.statsRow}>
            {stats.map((stat) => (
              <View key={stat.label} style={s.statCard}>
                <Ionicons name={stat.icon} size={16} color={stat.color} style={{ marginBottom: 6 }} />
                <Text style={s.statValue}>{stat.value}</Text>
                <Text style={s.statLabel}>{stat.label}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Edit Profile Button */}
        <PressableScale
          style={{ width: '100%', marginTop: spacing.xl }}
          onPress={() => router.push('/edit-profile')}>
          <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.editBtn}>
            <Ionicons name="create-outline" size={18} color={palette.onPrimary} />
            <Text style={s.editText}>Edit Profile</Text>
          </LinearGradient>
        </PressableScale>
      </Appear>

      {/* Settings Menu */}
      <View style={s.menuCard}>
        {menu.map((item) => (
          <PressableScale key={item.label} style={s.menuItem} onPress={item.onPress}>
            <View style={[s.menuIcon, { backgroundColor: alpha(item.accent, 0.09) }]}>
              <Ionicons name={item.icon} size={20} color={item.accent} />
            </View>
            <Text style={s.menuLabel}>{item.label}</Text>
            {!!item.badge && item.badge > 0 && (
              <View style={s.menuBadge}>
                <Text style={s.menuBadgeText}>{item.badge}</Text>
              </View>
            )}
            <Ionicons name="chevron-forward" size={16} color={palette.textDisabled} />
          </PressableScale>
        ))}

        {/* Instilify is dark-only by design, so the old "Dark Mode" switch had
            nothing to toggle. This one controls a setting that exists. */}
        <View style={[s.menuItem, { borderBottomWidth: 0 }]}>
          <View style={[s.menuIcon, { backgroundColor: alpha(palette.textFaint, 0.09) }]}>
            <Ionicons name="contrast-outline" size={20} color={palette.textFaint} />
          </View>
          <Text style={s.menuLabel}>Reduce motion</Text>
          <Switch
            value={reducedMotion}
            onValueChange={(v) => { setReducedMotion(v); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
            trackColor={{ false: palette.surfaceHigh, true: alpha(palette.primary, 0.6) }}
            thumbColor={reducedMotion ? palette.primary : '#f4f4f5'}
            ios_backgroundColor={palette.surfaceHigh}
          />
        </View>

        {/* Biometric Toggle */}
        {!!biometricType && (
          <View style={[s.menuItem, { borderBottomWidth: 0 }]}>
            <View style={[s.menuIcon, { backgroundColor: alpha(palette.mint, 0.09) }]}>
              <Ionicons name={biometricType === 'face' ? 'scan-outline' : 'finger-print-outline'} size={20} color={palette.mint} />
            </View>
            <Text style={s.menuLabel}>{biometricType === 'face' ? 'Face ID' : 'Touch ID'}</Text>
            <Switch
              value={biometricOn}
              onValueChange={async (v) => {
                await setBiometricEnabled(v);
                setBiometricOn(v);
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                showToast(v ? 'success' : 'info', v ? `${biometricType === 'face' ? 'Face ID' : 'Touch ID'} enabled` : 'Biometric disabled');
              }}
              trackColor={{ false: palette.surfaceHigh, true: alpha(palette.mint, 0.6) }}
              thumbColor={biometricOn ? palette.mint : '#f4f4f5'}
              ios_backgroundColor={palette.surfaceHigh}
            />
          </View>
        )}
      </View>

      {/* Logout */}
      <PressableScale style={s.logoutBtn} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); confirmSignOut(); }}>
        <Ionicons name="log-out-outline" size={20} color={palette.danger} />
        <Text style={s.logoutText}>Log Out</Text>
      </PressableScale>

      <Text style={s.version}>Instilify v1.2.0 · Made in India</Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  header: { alignItems: 'center', paddingTop: spacing.xl, paddingHorizontal: 30, paddingBottom: 10 },
  avatarOuter: { marginBottom: spacing.lg },
  avatarGrad: { width: 92, height: 92, borderRadius: 30, padding: 3 },
  avatarInner: { flex: 1, borderRadius: 27, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: palette.text, fontSize: 30, fontWeight: '800' },
  name: { color: palette.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.5, textAlign: 'center' },
  handle: { color: palette.primary, fontSize: 14, fontWeight: '600', marginTop: 2 },
  bio: { color: palette.textFaint, fontSize: 13, marginTop: spacing.sm, textAlign: 'center', lineHeight: 20 },

  statsRow: { flexDirection: 'row', marginTop: spacing.xl, gap: 10, width: '100%' },
  statCard: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: palette.surface,
    borderRadius: 18,
    paddingVertical: spacing.lg,
    borderWidth: 1,
    borderColor: palette.border,
  },
  statValue: { color: palette.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  statLabel: { color: palette.textFaint, fontSize: 10, fontWeight: '700', marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.8 },

  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    paddingVertical: 14,
  },
  editText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },

  menuCard: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.xxl,
    backgroundColor: palette.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.border,
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: palette.borderSoft,
  },
  menuIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  menuLabel: { color: palette.textMuted, fontSize: 15, fontWeight: '500', flex: 1 },
  menuBadge: {
    backgroundColor: palette.primary,
    borderRadius: radius.sm,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    marginRight: 10,
  },
  menuBadgeText: { color: palette.onPrimary, fontSize: 10, fontWeight: '800' },

  logoutBtn: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: alpha(palette.danger, 0.08),
    borderWidth: 1,
    borderColor: alpha(palette.danger, 0.12),
    borderRadius: 18,
    paddingVertical: spacing.lg,
  },
  logoutText: { color: palette.danger, fontSize: 15, fontWeight: '600' },
  version: { textAlign: 'center', color: palette.textDisabled, fontSize: 12, marginTop: spacing.xxl, fontWeight: '500' },
});
