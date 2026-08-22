import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { initials } from '@/constants/mockData';
import { alpha, gradients, palette } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { useNotifications } from '@/lib/notifications';
import { useRole } from '@/lib/useRole';
import { useServerData } from '@/lib/useServerData';
import { api } from '@/lib/api';
import { fromMinor, moneyShort } from '@/lib/money';
import { SkeletonCard } from '@/components/Skeleton';
import { GlassCard } from '@/components/GlassCard';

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

  // Zero is the honest starting point for an account with no history — better
  // than showing someone else's numbers until the request lands.
  const { data: balance } = useServerData(
    () => api.getBalance() as Promise<{ available: number; escrow: number; totalEarned: number }>,
    { available: 0, escrow: 0, totalEarned: 0 }
  );
  const available = fromMinor(Number(balance?.available ?? 0));
  const inEscrow = fromMinor(Number(balance?.escrow ?? 0));
  const totalEarned = fromMinor(Number(balance?.totalEarned ?? 0));

  const { data: campaignPage } = useServerData(
    () => api.getCampaigns() as Promise<{ campaigns: any[]; total?: number }>,
    { campaigns: [], total: 0 }
  );
  const campaignCount = campaignPage?.total ?? campaignPage?.campaigns?.length ?? 0;

  const metrics: Metric[] = [
    { label: 'Earnings', value: moneyShort(totalEarned), change: `${moneyShort(available)} available`, icon: 'wallet', color: palette.mint },
    { label: 'Campaigns', value: String(campaignCount), change: `${moneyShort(inEscrow)} in escrow`, icon: 'rocket', color: palette.primary },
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
      sub: `${moneyShort(Math.abs(fromMinor(minor)))} ${incoming ? 'credited' : 'sent'}`,
      accent: incoming ? palette.mint : palette.primary,
      time: relativeTime(t.createdAt),
    };
  });

  // ── Staggered Entrance Animations ──
  const headerOpacity = useRef(new Animated.Value(0)).current;
  const headerY = useRef(new Animated.Value(-20)).current;
  const heroScale = useRef(new Animated.Value(0.92)).current;
  const heroOpacity = useRef(new Animated.Value(0)).current;
  const quickOpacity = useRef(new Animated.Value(0)).current;
  const metricsOpacity = useRef(new Animated.Value(0)).current;
  const metricsY = useRef(new Animated.Value(30)).current;
  const activityOpacity = useRef(new Animated.Value(0)).current;
  const activityY = useRef(new Animated.Value(30)).current;

  useEffect(() => {
    Animated.stagger(100, [
      // Header slides down
      Animated.parallel([
        Animated.spring(headerY, { toValue: 0, tension: 60, friction: 10, useNativeDriver: true }),
        Animated.timing(headerOpacity, { toValue: 1, duration: 350, useNativeDriver: true }),
      ]),
      // Hero card scales in
      Animated.parallel([
        Animated.spring(heroScale, { toValue: 1, tension: 50, friction: 10, useNativeDriver: true }),
        Animated.timing(heroOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]),
      // Quick actions fade
      Animated.timing(quickOpacity, { toValue: 1, duration: 250, useNativeDriver: true }),
      // Metrics slide up
      Animated.parallel([
        Animated.spring(metricsY, { toValue: 0, tension: 50, friction: 10, useNativeDriver: true }),
        Animated.timing(metricsOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]),
      // Activity slides up
      Animated.parallel([
        Animated.spring(activityY, { toValue: 0, tension: 50, friction: 10, useNativeDriver: true }),
        Animated.timing(activityOpacity, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]),
    ]).start();
  }, []);

  const quickActions = [
    {
      // Brands create campaigns; creators look for them. Same slot, different
      // job — the server 403s the other way round.
      icon: (canRunCampaigns ? 'add-circle' : 'briefcase') as keyof typeof Ionicons.glyphMap,
      label: canRunCampaigns ? 'Campaign' : 'Find Work',
      color: palette.primary,
      onPress: () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        router.push(canRunCampaigns ? '/campaign-new' : '/campaign-marketplace');
      },
    },
    { icon: 'search' as const, label: 'Discover', color: palette.mint, onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/discover'); } },
    {
      // Was "AI Match", which opened Discover with a client-side engagement
      // sort switched on. No model was involved. The server has a real
      // OpenAI-backed matcher; it needs a campaign brief to match against,
      // which is work this does not have yet.
      icon: 'trending-up' as const,
      label: 'Top engagement',
      color: palette.amber,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push({ pathname: '/discover', params: { ai: '1' } }); },
    },
    {
      icon: 'bar-chart' as const,
      label: 'Analytics',
      color: palette.pink,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/analytics'); },
    },
    {
      icon: 'stats-chart' as const,
      label: 'Creator Perf',
      color: palette.cyan,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/creator-performance'); },
    },
    {
      icon: 'people' as const,
      label: 'CRM',
      color: palette.cyan,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/crm'); },
    },
    {
      icon: 'document-text' as const,
      label: 'Contracts',
      color: palette.indigo,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/contracts'); },
    },
    {
      icon: 'receipt' as const,
      label: 'Invoices',
      color: palette.blue,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/invoices'); },
    },
    {
      icon: 'settings' as const,
      label: 'Settings',
      color: palette.textDim,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/settings'); },
    },
    {
      icon: 'sparkles' as const,
      label: 'AI Assistant',
      color: palette.mint,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/ai-assistant'); },
    },
    {
      icon: 'calendar' as const,
      label: 'Calendar',
      color: palette.danger,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/calendar'); },
    },
    {
      icon: 'newspaper' as const,
      label: 'Media Kit',
      color: palette.pink,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/media-kit'); },
    },
    {
      icon: 'stats-chart' as const,
      label: 'Reports',
      color: palette.blue,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/reports'); },
    },
    {
      icon: 'gift' as const,
      label: 'Rewards',
      color: palette.amber,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/referral'); },
    },
    {
      icon: 'folder' as const,
      label: 'Documents',
      color: palette.indigo,
      onPress: () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/documents'); },
    },
  ];

  return (
    <View style={s.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
        {/* ═══ HEADER ═══ */}
        <Animated.View style={[s.header, { paddingTop: insets.top + 14, opacity: headerOpacity, transform: [{ translateY: headerY }] }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.greeting}>{greeting}</Text>
            <Text style={s.name} numberOfLines={1}>
              {name} ✨
            </Text>
          </View>
          <View style={s.headerRight}>
            {/* Search */}
            <TouchableOpacity
              style={s.bellBtn}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push('/search'); }}
              activeOpacity={0.7}>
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
              <LinearGradient colors={gradients.sunset} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatarGrad}>
                <Text style={s.avatarText}>{initials(name)}</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </Animated.View>

        {/* ═══ BALANCE HERO CARD ═══ */}
        <Animated.View style={[s.heroWrap, { opacity: heroOpacity, transform: [{ scale: heroScale }] }]}>
          <TouchableOpacity activeOpacity={0.85} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); router.navigate('/(tabs)/wallet'); }}>
            <GlassCard style={s.heroCard}>
              <View style={s.heroGlow} />
              <View style={s.heroGlow2} />
              {/* These three figures were the string literals ₹1.25L, ₹45.8K
                  and ₹28K. The first screen after sign-in showed the same
                  earnings to every account, including a brand-new one. */}
              <View style={s.heroTopRow}>
                <Text style={s.heroLabel}>Total Earnings</Text>
              </View>
              <Text style={s.heroValue}>{moneyShort(totalEarned)}</Text>
              <View style={s.heroBottomRow}>
                <View style={s.heroStat}>
                  <View style={[s.heroDot, { backgroundColor: palette.mint }]} />
                  <Text style={s.heroStatText}>{moneyShort(available)} available</Text>
                </View>
                <View style={s.heroStat}>
                  <View style={[s.heroDot, { backgroundColor: palette.amber }]} />
                  <Text style={s.heroStatText}>{moneyShort(inEscrow)} in escrow</Text>
                </View>
              </View>
            </GlassCard>
          </TouchableOpacity>
        </Animated.View>

        {/* ═══ QUICK ACTIONS ═══ */}
        {/* 14 actions in a fixed row squeezed every tile to ~20px and the
            labels overlapped into gibberish. It scrolls now, with each tile
            wide enough to read. */}
        <Animated.View style={{ opacity: quickOpacity }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.quickRow}>
          {quickActions.map((a) => (
            <TouchableOpacity key={a.label} style={s.quickBtn} activeOpacity={0.7} onPress={a.onPress}>
              <View style={[s.quickIcon, { backgroundColor: alpha(a.color, 0.1) }]}>
                <Ionicons name={a.icon} size={22} color={a.color} />
              </View>
              <Text style={s.quickLabel}>{a.label}</Text>
            </TouchableOpacity>
            ))}
          </ScrollView>
        </Animated.View>

        {/* ═══ METRICS GRID ═══ */}
        <Animated.View style={[s.section, { opacity: metricsOpacity, transform: [{ translateY: metricsY }] }]}>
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
                  <Text style={s.metricLabel}>{m.label}</Text>
                  <Text style={[s.metricChange, { color: m.color }]}>{m.change}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </Animated.View>

        {/* ═══ RECENT ACTIVITY ═══ */}
        <Animated.View style={[s.section, { opacity: activityOpacity, transform: [{ translateY: activityY }] }]}>
          <View style={s.sectionHeader}>
            <Text style={[s.sectionTitle, { marginBottom: 0 }]}>Activity</Text>
            <TouchableOpacity onPress={() => router.push('/notifications')}>
              <Text style={s.seeAll}>View all</Text>
            </TouchableOpacity>
          </View>
          <View style={s.activityCard}>
            {activity.length === 0 && (
              <Text style={s.actEmpty}>Nothing has happened on this account yet.</Text>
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
        </Animated.View>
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
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  greeting: { color: palette.textFaint, fontSize: 14, fontWeight: '500' },
  name: { color: palette.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginTop: 2 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bellBtn: { position: 'relative', padding: 4 },
  bellBadge: {
    position: 'absolute', top: 0, right: 0,
    minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: palette.danger, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 4, borderWidth: 2, borderColor: palette.bg,
  },
  bellBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  avatarBtn: {},
  avatarGrad: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 16, fontWeight: '700' },

  heroWrap: { paddingHorizontal: 20, marginBottom: 24 },
  heroCard: { borderRadius: 24, padding: 24, overflow: 'hidden', borderWidth: 1, borderColor: alpha(palette.primary, 0.12) },
  heroGlow: {
    position: 'absolute', top: -40, right: -40,
    width: 160, height: 160, borderRadius: 80,
    backgroundColor: alpha(palette.primary, 0.08),
  },
  heroGlow2: {
    position: 'absolute', bottom: -30, left: -30,
    width: 120, height: 120, borderRadius: 60,
    backgroundColor: alpha(palette.mint, 0.05),
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: palette.textFaint, fontSize: 13, fontWeight: '600' },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: alpha(palette.mint, 0.1), borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  heroBadgeText: { color: palette.mint, fontSize: 11, fontWeight: '700' },
  heroValue: { color: palette.text, fontSize: 42, fontWeight: '800', letterSpacing: -1.5, marginTop: 8, marginBottom: 16 },
  heroBottomRow: { flexDirection: 'row', gap: 20 },
  heroStat: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroDot: { width: 6, height: 6, borderRadius: 3 },
  heroStatText: { color: palette.textFaint, fontSize: 12, fontWeight: '500' },

  quickRow: { flexDirection: 'row', paddingHorizontal: 20, paddingBottom: 28, gap: 14 },
  quickBtn: { width: 64, alignItems: 'center', gap: 8 },
  quickIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  quickLabel: { color: palette.textDim, fontSize: 11, fontWeight: '600', textAlign: 'center' },

  section: { paddingHorizontal: 20, marginBottom: 24 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sectionTitle: { color: palette.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.3, marginBottom: 14 },
  seeAll: { color: palette.primary, fontSize: 13, fontWeight: '600' },

  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricCard: {
    width: CARD_W, backgroundColor: palette.surface,
    borderRadius: 20, padding: 16,
    borderWidth: 1, borderColor: palette.border,
  },
  metricIconWrap: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  metricValue: { color: palette.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  metricBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  metricLabel: { color: palette.textFaint, fontSize: 12, fontWeight: '500' },
  metricChange: { fontSize: 11, fontWeight: '700' },

  activityCard: {
    backgroundColor: palette.surface, borderRadius: 20, overflow: 'hidden',
    borderWidth: 1, borderColor: palette.border,
  },
  actEmpty: { padding: 16, fontSize: 13, color: palette.textDim },
  actItem: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16,
    gap: 12, borderBottomWidth: 1, borderBottomColor: palette.borderSoft,
  },
  actIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  actText: { color: palette.text, fontSize: 14, fontWeight: '600' },
  actSub: { color: palette.textFaint, fontSize: 12, marginTop: 2 },
  actTime: { color: palette.textGhost, fontSize: 11, fontWeight: '600' },
});
