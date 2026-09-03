import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { initials } from '@/constants/mockData';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { Appear, PressableScale, SkeletonCard } from '@/components/motion';
import { useNotifications } from '@/lib/notifications';
import { useRole } from '@/lib/useRole';
import { useServerData } from '@/lib/useServerData';
import { api } from '@/lib/api';
import { fromMinor, money, moneyShort } from '@/lib/money';

import { GlassCard } from '@/components/GlassCard';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');
const CARD_W = (width - 52) / 2;

/**
 * The home screen's figures come from the account, not from a constant.
 *
 * Revenue read ₹1.24Cr, campaigns 23, creators 1,284, ROI 340% — for every
 * account, including one created a minute ago. The activity feed below it
 * named Nike, Sarah Chen and Samsung the same way. On the first screen after
 * sign-in that is the most convincing thing in the app and none of it was
 * true.
 *
 * The two figures that are actually derivable today are earnings and campaign
 * count. Creator reach and ROI need analytics that do not exist yet, so they
 * are not shown rather than invented.
 */
type Metric = { label: string; value: string; change: string; icon: 'wallet' | 'rocket'; color: string };

function relativeTime(iso?: string): string {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

function greetingFor(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { canRunCampaigns } = useRole();
  const { unreadCount } = useNotifications();

  const name = user?.name ?? 'there';
  const greeting = greetingFor(new Date().getHours());

  /* Zero is the honest starting point for an account with no history, and it
     is a false statement about an account whose request failed.

     The fallback below is both, so it may only be shown as fact once the
     server has actually answered. A creator with a lapsed session was reading
     "₹0 held for you" off this screen while ₹1,425 sat funded in escrow for
     them — every request 401ing, nothing on screen saying so. `balanceLoaded`
     is what separates the two cases. */
  const { data: balance, source: balanceSource, loaded: balanceLoaded } = useServerData(
    () => api.getBalance() as Promise<{ available: number; escrow: number; heldForYou: number; totalEarned: number; totalFunded: number }>,
    { available: 0, escrow: 0, heldForYou: 0, totalEarned: 0, totalFunded: 0 }
  );
  const available = fromMinor(Number(balance?.available ?? 0));
  /* Escrow has two sides and the payload carries both: `escrow` is the gross a
     brand has committed, `heldForYou` is what is being held for a creator, net
     of the platform fee. This read `escrow` for everyone, and that aggregate
     filters on brandId — so every creator was shown a permanent ₹0 for the one
     number escrow exists to prove to them. */
  const inEscrow = fromMinor(Number((canRunCampaigns ? balance?.escrow : balance?.heldForYou) ?? 0));
  /* The hero's headline. `totalEarned` is only ever written to a creator's
     wallet, so labelling it "Total funded" for a brand produced a permanent ₹0
     sitting directly above "₹1.5K in escrow" — one card disagreeing with
     itself. A brand's equivalent is what it has paid into escrow. */
  const heroTotal = fromMinor(
    Number((canRunCampaigns ? balance?.totalFunded : balance?.totalEarned) ?? 0),
  );

  /* The campaigns tab already splits this by role — a brand's campaigns are
     theirs, a creator's are the marketplace. Counting the marketplace for a
     brand put every campaign on the platform under "Your campaigns".

     `status: 'ACTIVE'` because the tile says "Open campaigns" and an unfiltered
     /campaigns returns every status there is. Counted against the seeded
     database: 29 campaigns, of which 18 ACTIVE, 7 COMPLETED, 2 PAUSED, 1 DRAFT
     and 1 REVIEW. A creator cannot apply to eleven of the twenty-nine the
     screen was inviting them to. This is the same filter the marketplace this
     tile links to already uses, so the count and the list now agree. */
  const { data: campaignPage } = useServerData(
    () => (canRunCampaigns ? api.getMyCampaigns() : api.getCampaigns({ status: 'ACTIVE' })) as Promise<{ campaigns: any[]; total?: number }>,
    { campaigns: [], total: 0 },
    [canRunCampaigns],
  );
  const campaignCount = campaignPage?.total ?? campaignPage?.campaigns?.length ?? 0;

  const metrics: Metric[] = [
    /* A brand's wallet holds what it has put in, not what it has made. */
    /* Same rule as the hero: the tile shows a figure only once the server has
       answered, because "₹0 Earnings" reads as a fact about the account. */
    {
      label: canRunCampaigns ? 'Funded' : 'Earnings',
      value: balanceLoaded ? moneyShort(heroTotal) : '—',
      change: balanceLoaded ? `${moneyShort(available)} available` : 'Not loaded',
      icon: 'wallet',
      color: palette.mint,
    },
    { label: canRunCampaigns ? 'Your campaigns' : 'Open campaigns', value: String(campaignCount), change: '', icon: 'rocket', color: palette.primary },
  ];

  const { data: txPage } = useServerData(
    () => api.getTransactions() as Promise<{ transactions: any[] }>,
    { transactions: [] }
  );
  const activity = (txPage?.transactions ?? []).slice(0, 5).map((t: any) => {
    const minor = Number(t.netAmount ?? t.amount ?? 0);
    const incoming = minor >= 0;
    return {
      icon: (incoming ? 'checkmark-circle' : 'card') as 'checkmark-circle' | 'card',
      text: t.description || t.type || 'Transaction',
      sub: `${money(Math.abs(fromMinor(minor)))} ${incoming ? 'credited' : 'sent'}`,
      accent: incoming ? palette.mint : palette.primary,
      time: relativeTime(t.createdAt),
    };
  });

  /**
   * Entrances come from the motion layer now.
   *
   * This was nine Animated.Values driven by a hand-tuned stagger — durations of
   * 350, 300, 250, 300 and 300, springs at tension 60 and 50 — every number
   * chosen here and nowhere else, which is why this screen moved unlike the rest
   * of the app.
   *
   * None of it read the reduce-motion setting, so somebody who had asked their
   * phone to stop animating got all of it anyway.
   *
   * `Appear` takes an index and derives the delay, so the order below is the
   * order on screen and there is nothing left to tune.
   */

  const quickActions = [
    {
      // Brands create campaigns; creators look for them. Same slot, different
      // job — the server 403s the other way round.
      icon: (canRunCampaigns ? 'add-circle' : 'briefcase') as keyof typeof Ionicons.glyphMap,
      label: canRunCampaigns ? 'Campaign' : 'Find Work',
      onPress: () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        router.push(canRunCampaigns ? '/campaign-new' : '/campaign-marketplace');
      },
    },
    { icon: 'search' as const, label: 'Discover', onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/discover'); } },
    {
      // Was "AI Match", which opened Discover with a client-side engagement
      // sort switched on. No model was involved. The server has a real
      // OpenAI-backed matcher; it needs a campaign brief to match against,
      // which is work this does not have yet.
      icon: 'trending-up' as const,
      label: 'Engagement',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push({ pathname: '/discover', params: { ai: '1' } }); },
    },
    {
      icon: 'bar-chart' as const,
      label: 'Analytics',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/analytics'); },
    },
    {
      icon: 'stats-chart' as const,
      label: 'Performance',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/creator-performance'); },
    },
    {
      icon: 'people' as const,
      label: 'CRM',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/crm'); },
    },
    {
      icon: 'document-text' as const,
      label: 'Contracts',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/contracts'); },
    },
    {
      icon: 'receipt' as const,
      label: 'Invoices',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/invoices'); },
    },
    {
      icon: 'settings' as const,
      label: 'Settings',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/settings'); },
    },
    {
      icon: 'sparkles' as const,
      label: 'AI Assistant',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/ai-assistant'); },
    },
    {
      icon: 'calendar' as const,
      label: 'Calendar',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/calendar'); },
    },
    {
      icon: 'newspaper' as const,
      label: 'Media Kit',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/media-kit'); },
    },
    {
      icon: 'stats-chart' as const,
      label: 'Reports',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/reports'); },
    },
    {
      icon: 'gift' as const,
      label: 'Rewards',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/referral'); },
    },
    {
      icon: 'folder' as const,
      label: 'Documents',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/documents'); },
    },
    /* Both of these have a server behind them and nowhere to reach them
       from. `reachableCapabilities.test.ts` exists because that has happened
       before — a referral endpoint nobody could call, while the app told
       creators they would be credited. */
    {
      icon: 'pricetag' as const,
      label: canRunCampaigns ? 'Promo codes' : 'Affiliate',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/my-codes'); },
    },
    {
      icon: 'cube' as const,
      label: 'Parcels',
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/shipments'); },
    },
  ];

  return (
    <View style={s.container}>
      <ScreenTitle hidden>Home</ScreenTitle>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
        {/* ═══ HEADER ═══ */}
        <Appear index={0} from="above" style={{ ...s.header, paddingTop: insets.top + 14 }}>
          <View style={{ flex: 1 }}>
            <Text style={s.greeting}>{greeting}</Text>
            <Text style={s.name} numberOfLines={1}>
              {name}
            </Text>
          </View>
          <View style={s.headerRight}>
            {/* Search */}
            <TouchableOpacity
              style={s.bellBtn}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/search'); }}
              activeOpacity={0.7} accessibilityLabel="Search">
              <Ionicons name="search-outline" size={22} color={palette.text} />
            </TouchableOpacity>
            {/* Notification Bell */}
            <TouchableOpacity
              style={s.bellBtn}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/notifications'); }}
              activeOpacity={0.7}>
              <Ionicons name="notifications-outline" size={22} color={palette.text} />
              {unreadCount > 0 && (
                <View style={s.bellBadge}>
                  <Text style={s.bellBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={s.avatarBtn}
              onPress={() => router.navigate('/(tabs)/profile')}
              activeOpacity={0.8}>
              <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatarGrad}>
                <Text style={s.avatarText}>{initials(name)}</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </Appear>

        {/* ═══ BALANCE HERO CARD ═══ */}
        <Appear index={1} style={s.heroWrap}>
          <PressableScale haptic="medium" onPress={() => router.navigate('/(tabs)/wallet')}>
            <GlassCard style={s.heroCard}>
              <View style={s.heroGlow} />
              <View style={s.heroGlow2} />
              {/* These three figures were the string literals ₹1.25L, ₹45.8K
                  and ₹28K. The first screen after sign-in showed the same
                  earnings to every account, including a brand-new one. */}
              <View style={s.heroTopRow}>
                <Text style={s.heroLabel}>{canRunCampaigns ? 'Total funded' : 'Total Earnings'}</Text>
              </View>
              {/* Short, deliberately, and the two stats under it exact.
                    The hero said "₹1.43K held for you" while the wallet one tap
                    away said "₹1,425" — two answers to one question, on screens
                    a creator moves between. Those two figures appear in both
                    places, so they now match. This headline appears only here,
                    contradicts nothing, and stays abbreviated because a lakh
                    written in full does not fit the type size. */}
              {/* An em dash rather than ₹0 whenever the figure did not come
                  from the server. Zero is a claim about someone's money and
                  this card is the place they check it. */}
              <Text style={s.heroValue}>{balanceLoaded ? moneyShort(heroTotal) : '—'}</Text>
              {balanceLoaded ? (
                <View style={s.heroBottomRow}>
                  <View style={s.heroStat}>
                    <View style={[s.heroDot, { backgroundColor: palette.mint }]} />
                    <Text style={s.heroStatText}>{money(available)} available</Text>
                  </View>
                  <View style={s.heroStat}>
                    <View style={[s.heroDot, { backgroundColor: palette.amber }]} />
                    {/* A brand's money is "in escrow" — out of their hands. A
                        creator's is "held for you" — on its way to them. Same
                        account, opposite meanings. */}
                    <Text style={s.heroStatText}>
                      {money(inEscrow)} {canRunCampaigns ? 'in escrow' : 'held for you'}
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={s.heroBottomRow}>
                  <Text style={s.heroStatText}>
                    {balanceSource === 'loading'
                      ? 'Loading your balance…'
                      : balanceSource === 'expired'
                        ? 'Sign in again to see your balance'
                        : 'Could not reach the server'}
                  </Text>
                </View>
              )}
            </GlassCard>
          </PressableScale>
        </Appear>

        {/* ═══ QUICK ACTIONS ═══ */}
        {/* 14 actions in a fixed row squeezed every tile to ~20px and the
            labels overlapped into gibberish. It scrolls now, with each tile
            wide enough to read. */}
        <Appear index={2}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.quickRow}>
          {/* One treatment for thirteen of them, orange for the first.
              These carried a colour each: amber, red, pink, blue, mint,
              two greys and four oranges, for fourteen shortcuts. None of it
              encoded anything — Calendar was `danger` red, which everywhere
              else in this app means something has gone wrong. So the row read
              as decoration, and the one shortcut that matters on this screen,
              the role's actual job, had no more weight than Rewards.

              Orange marks the primary action, everything else sits quiet, and
              red goes back to meaning red. */}
          {quickActions.map((a, i) => {
            const primary = i === 0;
            return (
              <PressableScale key={a.label} style={s.quickBtn} onPress={a.onPress}>
                <ScreenTitle hidden>Home</ScreenTitle>
                <View
                  style={[
                    s.quickIcon,
                    primary && { backgroundColor: alpha(palette.brand, 0.14) },
                  ]}>
                  <Ionicons
                    name={a.icon}
                    size={22}
                    color={primary ? palette.brand : palette.textDim}
                  />
                </View>
                <Text
                  style={[s.quickLabel, primary && s.quickLabelPrimary]}
                  numberOfLines={2}>
                  {a.label}
                </Text>
              </PressableScale>
            );
          })}
          </ScrollView>
        </Appear>

        {/* ═══ METRICS GRID ═══ */}
        <Appear index={3} style={s.section}>
          <Text style={s.sectionTitle}>Overview</Text>
          <View style={s.metricsGrid}>
            {metrics.map((m) => (
              <TouchableOpacity key={m.label} style={s.metricCard} activeOpacity={0.7}
                onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/analytics'); }}>
                <View style={[s.metricIconWrap, { backgroundColor: alpha(m.color, 0.09) }]}>
                  <Ionicons name={m.icon} size={18} color={m.color} />
                </View>
                <Text style={s.metricValue}>{m.value}</Text>
                <View style={s.metricBottom}>
                  <Text style={s.metricLabel} numberOfLines={1}>{m.label}</Text>
                  {!!m.change && (
                    <Text style={[s.metricChange, { color: m.color }]} numberOfLines={1}>{m.change}</Text>
                  )}
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </Appear>

        {/* ═══ RECENT ACTIVITY ═══ */}
        <Appear index={4} style={s.section}>
          <View style={s.sectionHeader}>
            <Text style={[s.sectionTitle, { marginBottom: 0 }]}>Activity</Text>
            {/* Was 49x16 — a link small enough to miss between two rows. */}
            <TouchableOpacity
              onPress={() => router.push('/notifications')}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs }}>
              <Text style={s.seeAll}>View all</Text>
            </TouchableOpacity>
          </View>
          <View style={s.activityCard}>
            {activity.length === 0 && (
              /* This said "Nothing has happened on this account yet", and this
                 list is built from /wallet/transactions alone. The demo creator
                 has an accepted offer, a funded escrow and a submitted
                 milestone, and was still told nothing had happened — plenty
                 had, none of it money leaving or arriving. Say what the list
                 actually covers. */
              <Text style={s.actEmpty}>No money has moved in or out yet.</Text>
            )}
            {activity.map((item, i) => (
              <TouchableOpacity
                key={`${item.text}-${i}`}
                style={[s.actItem, i === activity.length - 1 && { borderBottomWidth: 0 }]}
                activeOpacity={0.6}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  router.push({
                    pathname: '/modal',
                    params: { title: item.text, message: item.sub, icon: item.icon, accent: item.accent },
                  });
                }}>
                <View style={[s.actIcon, { backgroundColor: alpha(item.accent, 0.07) }]}>
                  <Ionicons name={item.icon} size={18} color={item.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.actText}>{item.text}</Text>
                  <Text style={s.actSub}>{item.sub}</Text>
                </View>
                <Text style={s.actTime}>{item.time}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </Appear>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  greeting: { color: palette.textFaint, fontSize: 14, fontWeight: '500' },
  name: { color: palette.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginTop: 2 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  /*
   * 44pt, measured rather than assumed.
   *
   * `padding: spacing.xs` around a 22px icon rendered these at 30x33 — the
   * search and the notification bell, both in the header of the first screen
   * anyone sees. `hitSlop` does not rescue them: react-native-web implements it
   * only on the legacy `Touchable`, not on `Pressable`, so on web the tap area
   * is exactly what is drawn.
   */
  bellBtn: {
    position: 'relative',
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadge: {
    position: 'absolute', top: 0, right: 0,
    minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: palette.danger, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.xs, borderWidth: 2, borderColor: palette.bg,
  },
  bellBadgeText: { color: palette.brandInk, fontSize: 9, fontWeight: '800' },
  avatarBtn: {},
  avatarGrad: { width: 46, height: 46, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },

  heroWrap: { paddingHorizontal: spacing.xl, marginBottom: spacing.xxl },
  heroCard: { borderRadius: radius.xxl, padding: spacing.xxl, overflow: 'hidden', borderWidth: 1, borderColor: alpha(palette.primary, 0.12) },
  heroGlow: {
    position: 'absolute', top: -40, right: -40,
    width: 160, height: 160, borderRadius: 80,
    backgroundColor: alpha(palette.primary, 0.08),
  },
  heroGlow2: {
    position: 'absolute', bottom: -30, left: -30,
    width: 120, height: 120, borderRadius: 60,
    /* Was mint at 0.05 — a cold teal wash in the corner of a warm card, which
       read as a rendering artefact rather than depth. Mint is not decoration
       anywhere else in this app: it means money you can spend, and it is doing
       that job two lines above in "available". A second warm tone keeps the
       depth and leaves mint meaning one thing. */
    backgroundColor: alpha(palette.brandStrong, 0.06),
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: palette.textFaint, fontSize: 13, fontWeight: '600' },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: alpha(palette.mint, 0.1), borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: spacing.xs },
  heroBadgeText: { color: palette.mint, fontSize: 11, fontWeight: '700' },
  heroValue: { color: palette.text, fontSize: 42, fontWeight: '800', letterSpacing: -1.5, marginTop: spacing.sm, marginBottom: spacing.lg },
  heroBottomRow: { flexDirection: 'row', gap: spacing.xl },
  heroStat: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroDot: { width: 6, height: 6, borderRadius: 3 },
  heroStatText: { color: palette.textFaint, fontSize: 12, fontWeight: '500' },

  quickRow: { flexDirection: 'row', paddingHorizontal: spacing.xl, paddingBottom: 14, gap: 14 },
  quickBtn: { width: 74, alignItems: 'center', gap: spacing.sm },
  quickIcon: {
    width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: palette.fill,
  },
  /* A fixed width, because the labels set it before and they are not all the
     same length: "Top engagement" wrapped to two lines and "Creator Perf" was
     clipped by the screen edge mid-word, so the row sat at three different
     heights and looked broken rather than scrollable. */
  /* Two lines' worth of height whether the label needs one or two, so the row
     sits level. One line and `numberOfLines={1}` truncated "Performance" to
     "Performa…" — a clipped word reads as a bug, where a wrapped one does not. */
  quickLabel: {
    color: palette.textDim, fontSize: 11, fontWeight: '600', textAlign: 'center',
    width: 74, lineHeight: 14, height: 28,
  },
  quickLabelPrimary: { color: palette.text },

  section: { paddingHorizontal: spacing.xl, marginBottom: spacing.xxl },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sectionTitle: { color: palette.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.3, marginBottom: 14 },
  seeAll: { color: palette.primary, fontSize: 13, fontWeight: '600' },

  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricCard: {
    width: CARD_W, backgroundColor: palette.surface,
    borderRadius: radius.xl, padding: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  metricIconWrap: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  metricValue: { color: palette.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  metricBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  metricLabel: { color: palette.textFaint, fontSize: 12, fontWeight: '500', flexShrink: 1, marginRight: 6 },
  metricChange: { fontSize: 11, fontWeight: '700', flexShrink: 0 },

  activityCard: {
    backgroundColor: palette.surface, borderRadius: radius.xl, overflow: 'hidden',
    borderWidth: 1, borderColor: palette.border,
  },
  actEmpty: { padding: spacing.lg, fontSize: 13, color: palette.textDim },
  actItem: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: spacing.lg,
    gap: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.borderSoft,
  },
  actIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  actText: { color: palette.text, fontSize: 14, fontWeight: '600' },
  actSub: { color: palette.textFaint, fontSize: 12, marginTop: 2 },
  actTime: { color: palette.textGhost, fontSize: 11, fontWeight: '600' },
});
