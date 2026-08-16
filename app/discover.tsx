import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Dimensions, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showToast } from '@/components/Toast';

import { creatorCategories, initials, type Creator } from '@/constants/mockData';
import { api } from '@/lib/api';
import { toMinor } from '@/lib/money';
import { alpha, gradients, palette } from '@/constants/theme';
import { money, fromMinor } from '../lib/money';

const { width } = Dimensions.get('window');
const CARD_W = (width - 52) / 2;

/** "4.8%" -> 4.8, for the AI-match sort. */
function engagementValue(c: Creator): number {
  return parseFloat(c.engagement) || 0;
}

type ServerCreator = {
  userId: string;
  user?: { id: string; name: string; handle?: string | null; verified?: boolean } | null;
  niche?: string | null;
  category?: string | null;
  totalFollowers?: number | null;
  avgEngagement?: number | null;
  ratePerPost?: number | null;
};

const GRADIENTS: Creator['colors'][] = [
  ['#7c5cfc', '#a78bfa'], ['#30e8bd', '#22d3ee'], ['#f0a8d0', '#fca5a5'],
  ['#ffb347', '#fcd34d'], ['#7c5cfc', '#f0a8d0'], ['#3b82f6', '#818cf8'],
];

/** 2400000 -> "2.4M", 890000 -> "890K" */
function compact(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1_000) return Math.round(n / 1_000) + 'K';
  return String(n);
}

function creatorFromServer(c: ServerCreator, i: number): Creator {
  return {
    id: c.user?.id ?? c.userId,
    name: c.user?.name ?? 'Creator',
    handle: c.user?.handle ? `@${c.user.handle}` : '@creator',
    followers: compact(c.totalFollowers ?? 0),
    engagement: `${(c.avgEngagement ?? 0).toFixed(1)}%`,
    // Server stores rate in cents.
    rate: money(fromMinor(c.ratePerPost ?? 0)),
    niche: c.niche ?? 'General',
    category: c.category ?? 'All',
    colors: GRADIENTS[i % GRADIENTS.length],
    verified: !!c.user?.verified,
  };
}

export default function DiscoverScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ ai?: string }>();

  const [query, setQuery] = useState('');
  const [activeCat, setActiveCat] = useState<string>('All');
  /**
   * A sort, called a sort.
   *
   * This was "AI Smart Match": a sparkles button that set a flag, and the flag
   * client-sorted the twenty rows already on screen by engagement. No model was
   * involved and no request was made — `POST /discover/ai-match` exists, is
   * OpenAI-backed with its own engagement fallback, and had zero callers.
   *
   * Wiring it properly needs a campaign brief to match *against*, which is the
   * campaign-brief work this does not have yet. Until then the control says
   * what it does. Calling a sort "AI" is the same class of thing as a fabricated
   * payout history: it is a claim the product cannot support.
   */
  const [byEngagement, setByEngagement] = useState(params.ai === '1');
  const [refreshing, setRefreshing] = useState(false);
  /**
   * Real creators only.
   *
   * This started from six seeded ones, so an empty result and a working search
   * looked identical: a brand who searched something we had nobody for saw a
   * confident list of invented people. Starting empty means the list is either
   * real or plainly nothing.
   */
  const [creators, setCreators] = useState<Creator[]>([]);
  const [source, setSource] = useState<'loading' | 'server' | 'offline'>('loading');
  const [maxRate, setMaxRate] = useState('');

  /**
   * Every filter goes to the server.
   *
   * The category chip and the budget used to be applied to whatever page had
   * already been downloaded, so "fashion under ₹15,000" meant "the ones on
   * this page that happen to match" — which looks like a filter and behaves
   * like a coincidence.
   */
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const rupees = Number(maxRate.replace(/[^0-9.]/g, ''));
        const res = (await api.searchCreators({
          q: query.trim() || undefined,
          niche: activeCat === 'All' ? undefined : activeCat,
          maxRate: rupees > 0 ? toMinor(rupees) : undefined,
        })) as { creators?: ServerCreator[] };
        if (cancelled) return;
        setCreators((res?.creators ?? []).map(creatorFromServer));
        setSource('server');
      } catch {
        if (!cancelled) setSource('offline');
      }
    }, 300); // debounce — one request per pause, not per keystroke
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, activeCat, maxRate]);

  const onRefresh = async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // Simulate refresh
    await new Promise(r => setTimeout(r, 1200));
    setRefreshing(false);
    showToast('success', 'Feed refreshed', `${results.length} creators found`);
  };

  /**
   * The server has already filtered; this only orders.
   *
   * Re-filtering here would silently narrow the result again and hide
   * creators the server correctly returned.
   */
  const results = useMemo(
    () => (byEngagement ? [...creators].sort((a, b) => engagementValue(b) - engagementValue(a)) : creators),
    [creators, byEngagement],
  );

  /**
   * The profile, not a summary of it.
   *
   * This opened `/modal` with three lines of text and a close button — a
   * dead end. `creator-detail` is the screen with the verified record, the
   * saved-creator toggle and **Send Proposal**, and the only route to it was
   * from an application row on a campaign the creator had already applied to.
   * So the entire brand-initiated flow was unreachable from the one screen
   * built for finding creators: a brand could discover someone and had no way
   * to say anything to them.
   */
  const openCreator = (c: Creator) => {
    router.push({ pathname: '/creator-detail', params: { id: c.id, name: c.name } });
  };

  return (
    <View style={s.container}>
      {/* Header */}
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={s.backBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Discover Creators</Text>
        <TouchableOpacity
          style={[s.aiBtn, byEngagement && { backgroundColor: alpha(palette.amber, 0.22) }]}
          accessibilityRole="switch"
          accessibilityLabel="Sort by engagement"
          accessibilityState={{ checked: byEngagement }}
          onPress={() => setByEngagement((v) => !v)}>
          <Ionicons name="trending-up" size={18} color={palette.amber} />
        </TouchableOpacity>
      </View>

      {/* Search */}
      <View style={s.searchBar}>
        <Ionicons name="search" size={18} color={palette.textGhost} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search creators, niches, platforms..."
          placeholderTextColor={palette.textGhost}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={s.searchInput}
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={palette.textGhost} />
          </TouchableOpacity>
        )}
      </View>

      {/* Budget, which is the filter a brand actually thinks in. Sent to the
          server like the rest, so it narrows the whole set rather than the
          page already downloaded. */}
      <View style={s.budgetRow}>
        <Text style={s.budgetLabel}>Max rate</Text>
        <View style={s.budgetInputWrap}>
          <Text style={s.budgetCurrency}>₹</Text>
          <TextInput
            value={maxRate}
            onChangeText={setMaxRate}
            placeholder="any"
            placeholderTextColor={palette.textGhost}
            keyboardType="number-pad"
            style={s.budgetInput}
            accessibilityLabel="Maximum rate per post in rupees"
          />
        </View>
        {maxRate.length > 0 && (
          <TouchableOpacity onPress={() => setMaxRate('')} hitSlop={8} accessibilityLabel="Clear budget">
            <Ionicons name="close-circle" size={18} color={palette.textDim} />
          </TouchableOpacity>
        )}
      </View>

      {/* Categories */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.catRow}>
          {creatorCategories.map((c) => (
            <TouchableOpacity key={c} onPress={() => setActiveCat(c)} style={[s.catChip, activeCat === c && s.catChipActive]}>
              <Text style={[s.catText, activeCat === c && s.catTextActive]}>{c}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Sort banner. Was "AI Smart Match" — see the note on `byEngagement`. */}
      <TouchableOpacity style={s.aiBanner} activeOpacity={0.8} onPress={() => setByEngagement((v) => !v)}>
        <LinearGradient
          colors={gradients.card}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[s.aiBannerInner, byEngagement && { borderColor: alpha(palette.amber, 0.35) }]}>
          <View style={s.aiBannerIcon}>
            <Ionicons name="trending-up" size={20} color={palette.amber} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.aiBannerTitle}>Sort by engagement</Text>
            <Text style={s.aiBannerSub}>
              {byEngagement
                ? 'On — highest engagement rate first'
                : 'Order these results by engagement rate'}
            </Text>
          </View>
          <Ionicons
            name={byEngagement ? 'checkmark-circle' : 'chevron-forward'}
            size={18}
            color={byEngagement ? palette.amber : palette.textGhost}
          />
        </LinearGradient>
      </TouchableOpacity>

      {/* Creator Grid */}
      <FlatList
        data={results}
        numColumns={2}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 30, gap: 10, flexGrow: 1 }}
        columnWrapperStyle={{ gap: 10 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={s.empty}>
            <Ionicons name="search-outline" size={40} color={palette.textDisabled} />
            <Text style={s.emptyTitle}>No creators found</Text>
            <Text style={s.emptySub}>Try a different search or clear the category filter.</Text>
            <TouchableOpacity
              style={s.emptyBtn}
              onPress={() => {
                setQuery('');
                setActiveCat('All');
              }}>
              <Text style={s.emptyBtnText}>Reset filters</Text>
            </TouchableOpacity>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity style={s.creatorCard} activeOpacity={0.7} onPress={() => openCreator(item)}>
            {/* Avatar — badge is anchored to this wrapper rather than to a
                hand-computed offset from the card edge. */}
            <View style={s.avatarWrap}>
              <LinearGradient colors={item.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.creatorAvatar}>
                <Text style={s.creatorInit}>{initials(item.name)}</Text>
              </LinearGradient>
              {item.verified && (
                <View style={s.verifiedBadge}>
                  <Ionicons name="checkmark-circle" size={16} color={palette.mint} />
                </View>
              )}
            </View>

            <Text style={s.creatorName} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={s.creatorHandle} numberOfLines={1}>
              {item.handle}
            </Text>

            <View style={s.creatorStats}>
              <View style={s.creatorStat}>
                <Text style={s.statVal}>{item.followers}</Text>
                <Text style={s.statLbl}>Followers</Text>
              </View>
              <View style={[s.creatorStat, { borderLeftWidth: 1, borderLeftColor: palette.border }]}>
                <Text style={[s.statVal, { color: palette.mint }]}>{item.engagement}</Text>
                <Text style={s.statLbl}>Engage</Text>
              </View>
            </View>

            <View style={s.nicheBadge}>
              <Text style={s.nicheText}>{item.niche}</Text>
            </View>
            <Text style={s.rate}>From {item.rate}</Text>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  backBtn: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  aiBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: alpha(palette.amber, 0.1),
    alignItems: 'center',
    justifyContent: 'center',
  },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    gap: 10,
    backgroundColor: palette.surface,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: palette.border,
  },
  searchInput: { flex: 1, color: palette.text, fontSize: 14 },

  budgetRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 16, marginTop: 10,
  },
  budgetLabel: { color: palette.textDim, fontSize: 13, fontWeight: '600' },
  budgetInputWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    paddingHorizontal: 12, borderRadius: 10, backgroundColor: palette.surface,
  },
  budgetCurrency: { color: palette.textDim, fontSize: 15 },
  budgetInput: { color: palette.text, fontSize: 15, paddingVertical: 8, minWidth: 70 },
  catRow: { paddingHorizontal: 20, paddingVertical: 14, gap: 8 },
  catChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12, backgroundColor: palette.surface },
  catChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderWidth: 1, borderColor: alpha(palette.primary, 0.25) },
  catText: { color: palette.textFaint, fontSize: 13, fontWeight: '600' },
  catTextActive: { color: palette.primarySoft },

  aiBanner: { marginHorizontal: 20, marginBottom: 16 },
  aiBannerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: alpha(palette.amber, 0.12),
  },
  aiBannerIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: alpha(palette.amber, 0.1),
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiBannerTitle: { color: palette.text, fontSize: 14, fontWeight: '700' },
  aiBannerSub: { color: palette.textFaint, fontSize: 12, marginTop: 2 },

  creatorCard: {
    width: CARD_W,
    backgroundColor: palette.surface,
    borderRadius: 22,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: palette.border,
  },
  avatarWrap: { position: 'relative', marginBottom: 10 },
  creatorAvatar: { width: 56, height: 56, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  creatorInit: { color: '#fff', fontSize: 18, fontWeight: '700' },
  verifiedBadge: {
    position: 'absolute',
    bottom: -2,
    right: -4,
    backgroundColor: palette.surface,
    borderRadius: 9,
  },
  creatorName: { color: palette.text, fontSize: 14, fontWeight: '700', marginBottom: 2 },
  creatorHandle: { color: palette.textGhost, fontSize: 11, fontWeight: '500' },

  creatorStats: { flexDirection: 'row', marginTop: 12, width: '100%' },
  creatorStat: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  statVal: { color: palette.text, fontSize: 14, fontWeight: '800' },
  statLbl: { color: palette.textGhost, fontSize: 9, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 2 },

  nicheBadge: {
    backgroundColor: alpha(palette.primary, 0.1),
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 10,
  },
  nicheText: { color: palette.primarySoft, fontSize: 11, fontWeight: '600' },
  rate: { color: palette.textFaint, fontSize: 12, fontWeight: '600', marginTop: 8 },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30, gap: 6 },
  emptyTitle: { color: palette.textMuted, fontSize: 15, fontWeight: '700', marginTop: 8 },
  emptySub: { color: palette.textGhost, fontSize: 13, textAlign: 'center' },
  emptyBtn: {
    marginTop: 14,
    backgroundColor: alpha(palette.primary, 0.12),
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  emptyBtnText: { color: palette.primarySoft, fontSize: 13, fontWeight: '700' },
});
