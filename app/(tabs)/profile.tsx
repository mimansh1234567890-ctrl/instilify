import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Appear, PressableScale } from '@/components/motion';
import { Toggle } from '@/components/Toggle';
import { initials } from '@/constants/mockData';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { DEFAULT_BIO, useAuth } from '@/lib/auth';
import { confirm } from '@/lib/confirm';
import { useNotifications } from '@/lib/notifications';
import { showToast } from '@/components/Toast';
import { isBiometricAvailable, isBiometricEnabled, setBiometricEnabled, getBiometricType } from '@/lib/biometric';
import { api, type Reputation } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { ScreenTitle } from '@/components/ScreenTitle';

export default function ProfileScreen() {
  const router = useRouter();
  const { user, signOut } = useAuth();

  /*
   * The menu was flat, so a brand was offered a media kit, a creator score and
   * an earnings record — three things that only exist for a creator and answer
   * with nothing for anyone else. Gated here rather than inside each screen:
   * an entry that cannot do anything for the reader should not be in the list.
   */
  const isCreator = user?.role === 'CREATOR';

  const compact = (n: number) =>
    n >= 10_000_000 ? `${(n / 10_000_000).toFixed(1).replace(/\.0$/, '')}Cr`
    : n >= 100_000 ? `${(n / 100_000).toFixed(1).replace(/\.0$/, '')}L`
    : n >= 1_000 ? `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`
    : String(n);

  const cp = user?.creatorProfile;

  /**
   * The score from the service that computes it, not the column that caches it.
   *
   * This read `cp.trustScore`, and reputation.service.ts is explicit that the
   * profile columns "are a cache of this calculation and never the source of
   * it". Measured against the demo creator: the endpoint returns 27 — one
   * funded deal, none completed — and the profile column still held 50, its
   * schema default, because nothing had called `refresh()` for that account.
   * The screen was overstating by 23 points on the number a brand uses to
   * decide whether to hire someone.
   *
   * The same service refuses to score an unproven creator at all: "an unproven
   * creator is unrated, not average ... trustScore defaults to 50, which is a
   * claim about someone who has never worked". Reading the column made that
   * claim anyway, on every brand-new account. `rated: false` says so instead.
   */
  const { data: reputation } = useServerData(
    () => api.myReputation() as Promise<Reputation>,
    null as Reputation | null,
  );

  /* Whether this creator has ever given their audience figures at all. */
  const stated = cp?.followersUpdatedAt != null;

  const stats = cp
    ? [
        /* One colour across the three, and the numbers carry the weight. Trust
           was mint, which in this app reads as "good". Reach was orange and
           engagement was red, and a red heart above "0.0%" reads as a warning
           about a creator who simply has not connected an account yet. */
        {
          value:
            reputation == null ? '—'
            : reputation.rated && reputation.score != null ? String(Math.round(reputation.score))
            : 'Unrated',
          /* A word, not a number, so it is not set in the 22px figure face the
             other two use — at that size "Unrated" is wider than the tile. */
          word: !(reputation?.rated && reputation.score != null),
          label: 'Trust',
          icon: 'shield-checkmark' as const,
        },
        /*
         * A dash until the creator has given a figure, the same way Trust reads
         * "Unrated" until there is something to rate.
         *
         * These were rendered as `?? 0`, so an account that had never stated
         * anything showed "0 REACH" and "0.0% ENGAGEMENT" in the same figure
         * face as a real number — a measurement of nothing rather than the
         * absence of one. `followersUpdatedAt` is null until the edit form is
         * saved, which is the only signal here that separates "said zero" from
         * "never said". Both figures come from that one form, so one gate
         * covers them.
         */
        {
          value: stated ? compact(cp.followers ?? 0) : '—',
          word: !stated,
          label: 'Reach',
          icon: 'eye' as const,
        },
        /* "ENGAGE" was not a word for the thing being measured. */
        {
          value: stated ? `${(cp.engagement ?? 0).toFixed(1)}%` : '—',
          word: !stated,
          label: 'Engagement',
          icon: 'heart' as const,
        },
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
      badge: unreadCount,
      onPress: () => router.push('/notifications'),
    },
    {
      icon: 'shield-checkmark-outline' as const,
      label: 'Privacy & Security',
      onPress: () => router.push('/security-settings'),
    },
    {
      icon: 'card-outline' as const,
      label: 'Payment Methods',
      onPress: () => router.push('/payment-methods'),
    },
    {
      icon: 'link-outline' as const,
      label: 'Connected Accounts',
      onPress: () => router.push('/connect-socials'),
    },
    /*
     * Two screens that were built, made honest, and had no way in.
     *
     * The rate card reads four prices that have been on CreatorProfile since
     * the beginning; achievements reads the score that refuses to invent
     * itself. Both are registered routes with nothing anywhere linking to
     * them, so the only way to open either was to type the URL. Same class of
     * gap as the earnings proof above, which this menu already records.
     */
    ...(isCreator
      ? [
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
          onPress: () => router.push('/proof'),
        },
        {
          // Built from settled deals, not follower count — so it is worth showing
          // a creator exactly what moves it.
          icon: 'trending-up-outline' as const,
          label: 'Creator Score',
          onPress: () => router.push('/creator-score'),
        },
        {
          icon: 'newspaper-outline' as const,
          label: 'Media Kit',
          onPress: () => router.push('/media-kit'),
        },
        {
          icon: 'pricetags-outline' as const,
          label: 'Rate Card',
          onPress: () => router.push('/rate-card'),
        },
        {
          icon: 'trophy-outline' as const,
          label: 'Achievements',
          onPress: () => router.push('/achievements'),
        },
        ]
      : []),
    /*
     * Not gated: a brand is reviewed too, and `getReviewsForUser` answers for
     * either side. The screen was built and nothing linked to it, which became
     * a real gap the moment a review started sending a notification — being
     * told you were rated, with nowhere to go and read it.
     */
    {
      icon: 'star-outline' as const,
      label: 'Reviews',
      onPress: () => router.push('/reviews'),
    },
    {
      icon: 'wallet-outline' as const,
      label: 'Financial Centre',
      onPress: () => router.push('/financial-centre'),
    },
    {
      icon: 'bookmark-outline' as const,
      label: 'Saved Creators',
      onPress: () => router.push('/saved-creators'),
    },
    {
      icon: 'folder-outline' as const,
      label: 'Documents & Tax',
      onPress: () => router.push('/documents'),
    },
    {
      icon: 'calendar-outline' as const,
      label: 'Calendar',
      onPress: () => router.push('/calendar'),
    },
    {
      icon: 'stats-chart-outline' as const,
      label: 'Reports',
      onPress: () => router.push('/reports'),
    },
    {
      icon: 'gift-outline' as const,
      label: 'Rewards & Referrals',
      onPress: () => router.push('/referral'),
    },
    {
      icon: 'settings-outline' as const,
      label: 'Settings',
      onPress: () => router.push('/settings'),
    },
    {
      icon: 'help-circle-outline' as const,
      label: 'Help & Support',
      onPress: () => router.push('/support'),
    },
    {
      icon: 'document-text-outline' as const,
      label: 'Terms & Policies',
      onPress: () => sheet('Terms & Policies', 'Our terms of service and privacy policy will be published before public launch.', 'document-text', palette.textFaint),
    },
  ];

  return (
    <ScrollView style={s.container} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 50 }}>
      <ScreenTitle hidden>Profile</ScreenTitle>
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
                <Ionicons name={stat.icon} size={16} color={palette.textDim} style={{ marginBottom: 6 }} />
                <Text style={[s.statValue, 'word' in stat && stat.word && s.statValueWord]}>
                  {stat.value}
                </Text>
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
            {/* One treatment for the whole list. Sixteen rows carried sixteen
                accents — mint, cyan, pink, indigo, amber, blue, two greys and
                a red on "Payment Methods", which in every other part of this
                app means something has gone wrong. A settings list is
                navigation: nothing in it is more urgent than the rest, and
                colouring it like a legend implies a meaning that is not there.
                The one thing that does carry a signal, the unread badge, keeps
                its orange. */}
            <View style={s.menuIcon}>
              <Ionicons name={item.icon} size={20} color={palette.textDim} />
            </View>
            <Text style={s.menuLabel}>{item.label}</Text>
            {!!item.badge && item.badge > 0 && (
              <View style={s.menuBadge}>
                <Text style={s.menuBadgeText}>{item.badge}</Text>
              </View>
            )}
            <Ionicons name="chevron-forward" size={16} color={palette.textDim} />
          </PressableScale>
        ))}

        {/* Instilify is dark-only by design, so the old "Dark Mode" switch had
            nothing to toggle. This one controls a setting that exists. */}
        <View style={[s.menuItem, { borderBottomWidth: 0 }]}>
          <View style={[s.menuIcon, { backgroundColor: alpha(palette.textFaint, 0.09) }]}>
            <Ionicons name="contrast-outline" size={20} color={palette.textFaint} />
          </View>
          <Text style={s.menuLabel}>Reduce motion</Text>
          <Toggle
            label="Reduce motion"
            value={reducedMotion}
            onValueChange={(v) => { setReducedMotion(v); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
          />
        </View>

        {/* Biometric Toggle */}
        {!!biometricType && (
          <View style={[s.menuItem, { borderBottomWidth: 0 }]}>
            {/* Mint means money you can spend in this app; a fingerprint is
                not that. The rest of this list went neutral earlier. */}
            <View style={s.menuIcon}>
              <Ionicons name={biometricType === 'face' ? 'scan-outline' : 'finger-print-outline'} size={20} color={palette.textDim} />
            </View>
            <Text style={s.menuLabel}>{biometricType === 'face' ? 'Face ID' : 'Touch ID'}</Text>
            <Toggle
              label={biometricType === 'face' ? 'Face ID' : 'Touch ID'}
              value={biometricOn}
              onValueChange={async (v) => {
                await setBiometricEnabled(v);
                setBiometricOn(v);
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                showToast(v ? 'success' : 'info', v ? `${biometricType === 'face' ? 'Face ID' : 'Touch ID'} enabled` : 'Biometric disabled');
              }}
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
  statValueWord: { fontSize: 14, fontWeight: '700', color: palette.textDim, letterSpacing: 0 },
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
  menuIcon: {
    width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    marginRight: 14,
    // The tint came from each row's own accent; one neutral fill now.
    backgroundColor: palette.fill,
  },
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
  version: { textAlign: 'center', color: palette.textDim, fontSize: 12, marginTop: spacing.xxl, fontWeight: '500' },
});
