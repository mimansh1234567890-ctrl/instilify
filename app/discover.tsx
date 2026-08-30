import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Dimensions, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Appear, PressableScale, SkeletonCard } from '@/components/motion';
import { showToast } from '@/components/Toast';

import { creatorCategories, initials, type Creator } from '@/constants/mockData';
import { api } from '@/lib/api';
import { toMinor } from '@/lib/money';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { money, fromMinor } from '../lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

/** `ContentPlatform`, labelled the way a person says it. */
const DISCOVER_PLATFORMS = [
  { value: 'INSTAGRAM', label: 'Instagram' },
  { value: 'YOUTUBE', label: 'YouTube' },
  { value: 'TIKTOK', label: 'TikTok' },
  { value: 'TWITTER', label: 'X' },
  { value: 'LINKEDIN', label: 'LinkedIn' },
];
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
  audience?: { verifiedFollowers: number | null; selfReportedFollowers: number; basis: 'platform' | 'self-reported' | 'none' } | null;
  avgEngagement?: number | null;
  ratePerPost?: number | null;
};

/* Four of these were `gradients` copied out by hand and two led with the
   previous brand's purple, so a repaint reached every avatar in the app except
   the ones on this screen. */
const GRADIENTS: Creator['colors'][] = [
  gradients.brand, gradients.mint, gradients.blush,
  gradients.gold, gradients.primary, gradients.ocean,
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
    /* Both figures come down separately now — `audience.verifiedFollowers` is
       summed from provider snapshots on connected accounts, `selfReported` is
       what the creator typed. There is no fallback that borrows one for the
       other, so the label below can say which this is. */
    followers: compact(c.audience?.verifiedFollowers ?? c.audience?.selfReportedFollowers ?? c.totalFollowers ?? 0),
    followersBasis: (c.audience?.basis ?? 'self-reported') as 'platform' | 'self-reported' | 'none',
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
  /* `expired` is separate from `offline` for the same reason it is in
     useServerData: a rejected session and an unreachable server produce the
     same empty list, and only one of them is fixed by trying again. */
  const [source, setSource] = useState<'loading' | 'server' | 'offline' | 'expired'>('loading');
  const [maxRate, setMaxRate] = useState('');
  /**
   * The filters the server has always had.
   *
   * `searchCreators` supports platform, minimum followers and verified-only —
   * the UI sent three of seven, so a brand staffing a campaign could ask for
   * "fashion under ₹15,000" and nothing else. Sourcing ten people out of a
   * large pool is the first thing a brand does and the thing that decides
   * whether they post a second campaign.
   */
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [minFollowers, setMinFollowers] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const activeFilters =
    platforms.length + (minFollowers ? 1 : 0) + (verifiedOnly ? 1 : 0) + (maxRate ? 1 : 0);

  /**
   * Every filter goes to the server.
   *
   * The category chip and the budget used to be applied to whatever page had
   * already been downloaded, so "fashion under ₹15,000" meant "the ones on
   * this page that happen to match" — which looks like a filter and behaves
   * like a coincidence.
   */
  /* Lifted out of the effect so pull-to-refresh can call the same thing.
     It used to `await new Promise(r => setTimeout(r, 1200))` under a comment
     reading "Simulate refresh", then report "Feed refreshed — N creators
     found" using the count it already had. Nothing was fetched. A gesture
     whose entire job is to go and check reported success without checking. */
  const runSearch = useCallback(async (signal?: { cancelled: boolean }) => {
    try {
      const rupees = Number(maxRate.replace(/[^0-9.]/g, ''));
      const followers = Number(minFollowers.replace(/[^0-9]/g, ''));
      const res = (await api.searchCreators({
        q: query.trim() || undefined,
        niche: activeCat === 'All' ? undefined : activeCat,
        maxRate: rupees > 0 ? toMinor(rupees) : undefined,
        minFollowers: followers > 0 ? followers : undefined,
        platforms: platforms.length ? platforms : undefined,
        verified: verifiedOnly || undefined,
      })) as { creators?: ServerCreator[] };
      if (signal?.cancelled) return null;
      const rows = (res?.creators ?? []).map(creatorFromServer);
      setCreators(rows);
      setSource('server');
      return rows.length;
    } catch (err) {
      const rejected =
        typeof err === 'object' && err !== null && 'isAuthFailure' in err
          ? Boolean((err as { isAuthFailure?: boolean }).isAuthFailure)
          : false;
      if (!signal?.cancelled) setSource(rejected ? 'expired' : 'offline');
      return null;
    }
  }, [query, activeCat, maxRate, minFollowers, platforms, verifiedOnly]);

  useEffect(() => {
    const signal = { cancelled: false };
    const timer = setTimeout(() => { void runSearch(signal); }, 300); // debounce — one request per pause, not per keystroke
    return () => {
      signal.cancelled = true;
      clearTimeout(timer);
    };
  }, [runSearch]);

  const onRefresh = async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const found = await runSearch();
    setRefreshing(false);
    // Reports what came back, and says so when nothing did.
    if (found == null) showToast('error', "Couldn't refresh", 'The server did not answer.');
    else showToast('success', 'Feed refreshed', `${found} creators found`);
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
        <PressableScale
          onPress={() => router.back()}
          style={s.backBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Discover Creators</ScreenTitle>
        <PressableScale hitSlop={2}
          style={[s.aiBtn, byEngagement && { backgroundColor: alpha(palette.amber, 0.22) }]}
          accessibilityRole="switch"
          accessibilityLabel="Sort by engagement"
          accessibilityState={{ checked: byEngagement }}
          onPress={() => setByEngagement((v) => !v)}>
          <Ionicons name="trending-up" size={18} color={palette.amber} />
        </PressableScale>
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
          <PressableScale onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={palette.textGhost} />
          </PressableScale>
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
          <PressableScale onPress={() => setMaxRate('')} hitSlop={8} accessibilityLabel="Clear budget">
            <Ionicons name="close-circle" size={18} color={palette.textDim} />
          </PressableScale>
        )}
      </View>

      {/* The rest of what the server can narrow on.
          Behind a toggle rather than always open: a brand who wants "fashion
          under ₹15,000" should not scroll past four controls to get there. */}
      <PressableScale style={s.moreFilters} onPress={() => setShowFilters((v) => !v)}>
        <Ionicons name="options-outline" size={16} color={palette.textDim} />
        <Text style={s.moreFiltersText}>
          {showFilters ? 'Fewer filters' : 'More filters'}
          {activeFilters > 0 ? ` · ${activeFilters}` : ''}
        </Text>
        <Ionicons name={showFilters ? 'chevron-up' : 'chevron-down'} size={16} color={palette.textDim} />
      </PressableScale>

      {showFilters && (
        <View style={s.filterPanel}>
          <Text style={s.filterLabel}>Posts on</Text>
          <View style={s.chipWrap}>
            {DISCOVER_PLATFORMS.map((p) => {
              const on = platforms.includes(p.value);
              return (
                <PressableScale
                  key={p.value}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setPlatforms((prev) => (on ? prev.filter((x) => x !== p.value) : [...prev, p.value]));
                  }}
                  style={[s.filterChip, on && s.filterChipOn]}>
                  <Text style={[s.filterChipText, on && s.filterChipTextOn]}>{p.label}</Text>
                </PressableScale>
              );
            })}
          </View>

          <Text style={s.filterLabel}>At least this many followers</Text>
          <TextInput
            value={minFollowers}
            onChangeText={setMinFollowers}
            placeholder="any"
            placeholderTextColor={palette.textGhost}
            keyboardType="number-pad"
            style={s.filterInput}
            accessibilityLabel="Minimum followers"
          />

          <PressableScale
            style={s.verifiedRow}
            onPress={() => {
              Haptics.selectionAsync();
              setVerifiedOnly((v) => !v);
            }}
            accessibilityRole="switch"
            accessibilityState={{ checked: verifiedOnly }}>
            <Ionicons
              name={verifiedOnly ? 'checkbox' : 'square-outline'}
              size={20}
              color={verifiedOnly ? palette.primary : palette.textDim}
            />
            <Text style={s.verifiedText}>Verified accounts only</Text>
          </PressableScale>

          {activeFilters > 0 && (
            <PressableScale
              onPress={() => {
                setPlatforms([]);
                setMinFollowers('');
                setVerifiedOnly(false);
                setMaxRate('');
              }}>
              <Text style={s.clearAll}>Clear all filters</Text>
            </PressableScale>
          )}
        </View>
      )}

      {/* Categories */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.catRow}>
          {creatorCategories.map((c) => (
            <PressableScale key={c} onPress={() => setActiveCat(c)} style={[s.catChip, activeCat === c && s.catChipActive]}>
              <Text style={[s.catText, activeCat === c && s.catTextActive]}>{c}</Text>
            </PressableScale>
          ))}
        </ScrollView>
      </View>

      {/* Sort banner. Was "AI Smart Match" — see the note on `byEngagement`. */}
      <PressableScale style={s.aiBanner} onPress={() => setByEngagement((v) => !v)}>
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
      </PressableScale>

      {/* Creator Grid */}
      {source === 'loading' ? (
        <ScrollView style={{ flex: 1, paddingHorizontal: spacing.xl }} contentContainerStyle={{ gap: 10, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SkeletonCard style={{ flex: 1, height: 220 }} />
            <SkeletonCard style={{ flex: 1, height: 220 }} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SkeletonCard style={{ flex: 1, height: 220 }} />
            <SkeletonCard style={{ flex: 1, height: 220 }} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <SkeletonCard style={{ flex: 1, height: 220 }} />
            <SkeletonCard style={{ flex: 1, height: 220 }} />
          </View>
        </ScrollView>
      ) : (
      <FlatList
        data={results}
        numColumns={2}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: insets.bottom + 30, gap: 10, flexGrow: 1 }}
        columnWrapperStyle={{ gap: 10 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          /* A request that failed is not a search with no matches.
             /discover/creators was answering 500 on this machine — a migration
             had not been applied — and the screen rendered "No creators found /
             Try a different search or clear the category filter", advising a
             brand to change filters that had nothing to do with it. */
          source !== 'server' ? (
            <View style={s.empty}>
              <Ionicons name="cloud-offline-outline" size={40} color={palette.textDim} />
              <Text style={s.emptyTitle}>Couldn't load creators</Text>
              <Text style={s.emptySub}>
                {source === 'expired'
                  ? 'Your session ended. Sign in again — your filters are fine.'
                  : "The server didn't answer. Your filters are fine — pull down to try again."}
              </Text>
            </View>
          ) : (
            <View style={s.empty}>
              <Ionicons name="search-outline" size={40} color={palette.textDim} />
              <Text style={s.emptyTitle}>No creators found</Text>
              <Text style={s.emptySub}>Try a different search or clear the category filter.</Text>
              <PressableScale
                style={s.emptyBtn}
                onPress={() => {
                  setQuery('');
                  setActiveCat('All');
                }}>
                <Text style={s.emptyBtnText}>Reset filters</Text>
              </PressableScale>
            </View>
          )
        }
        renderItem={({ item, index }) => (
          <Appear index={index}>
          <PressableScale style={s.creatorCard} onPress={() => openCreator(item)}>
            {/* Avatar — badge is anchored to this wrapper rather than to a
                hand-computed offset from the card edge. */}
            <View style={s.avatarWrap}>
              <LinearGradient colors={item.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.creatorAvatar}>
                <Text style={s.creatorInit}>{initials(item.name)}</Text>
              </LinearGradient>
              {/*
                * What this tick actually means, said out loud.
                *
                * `User.verified` is written in exactly one place in the whole
                * server: signing up with Google sets it. It records that Google
                * confirmed the email address — not identity, and emphatically
                * not the follower count and engagement rate printed directly
                * beneath it, both of which the creator types into a form.
                *
                * An unlabelled tick beside those numbers reads as an
                * endorsement of them. This at least gives assistive technology
                * the truth; whether a sign-up fact belongs on a marketplace
                * card at all is a product question, recorded rather than
                * decided here.
                */}
              {!!item.verified && (
                <View
                  style={s.verifiedBadge}
                  accessibilityRole="image"
                  accessibilityLabel="Email confirmed at sign-up">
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
                {/* A number the creator typed must not sit under the same word as one a
                    platform reported. Nothing is verified today — the database holds no
                    connected accounts and no snapshots — so every card says so. */}
                <Text style={s.statLbl}>
                  {item.followersBasis === 'platform' ? 'Followers' : 'Stated'}
                </Text>
              </View>
              <View style={[s.creatorStat, { borderLeftWidth: 1, borderLeftColor: palette.border }]}>
                <Text style={[s.statVal, { color: palette.mint }]}>{item.engagement}</Text>
                <Text style={s.statLbl}>Eng. rate</Text>
              </View>
            </View>

            <View style={s.nicheBadge}>
              <Text style={s.nicheText}>{item.niche}</Text>
            </View>
            <Text style={s.rate}>From {item.rate}</Text>
          </PressableScale>
          </Appear>
        )}
      />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingBottom: 14,
  },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  aiBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: alpha(palette.amber, 0.1),
    alignItems: 'center',
    justifyContent: 'center',
  },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.xl,
    gap: 10,
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: palette.border,
  },
  searchInput: { flex: 1, color: palette.text, fontSize: 14 },

  moreFilters: {
    minHeight: 44,
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: spacing.xl, paddingBottom: 10,
  },
  moreFiltersText: { flex: 1, color: palette.textDim, fontSize: 13, fontWeight: '600' },
  filterPanel: {
    marginHorizontal: spacing.xl, marginBottom: spacing.md, padding: 14,
    borderRadius: 14, backgroundColor: palette.surface, gap: 10,
  },
  filterLabel: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filterChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: spacing.sm, paddingHorizontal: 13, borderRadius: radius.pill,
    backgroundColor: alpha(palette.textDim, 0.12),
  },
  filterChipOn: { backgroundColor: alpha(palette.primary, 0.2) },
  filterChipText: { color: palette.textDim, fontSize: 13, fontWeight: '600' },
  filterChipTextOn: { color: palette.primary },
  filterInput: {
    paddingHorizontal: spacing.md, paddingVertical: 10, borderRadius: 10,
    backgroundColor: palette.bg, color: palette.text, fontSize: 14,
  },
  verifiedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  verifiedText: { color: palette.text, fontSize: 14 },
  clearAll: { color: palette.primary, fontSize: 13, fontWeight: '600', paddingTop: spacing.xs },
  budgetRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: spacing.lg, marginTop: 10,
  },
  budgetLabel: { color: palette.textDim, fontSize: 13, fontWeight: '600' },
  budgetInputWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    paddingHorizontal: spacing.md, borderRadius: 10, backgroundColor: palette.surface,
  },
  budgetCurrency: { color: palette.textDim, fontSize: 15 },
  budgetInput: { color: palette.text, fontSize: 15, paddingVertical: spacing.sm, minWidth: 70 },
  catRow: { paddingHorizontal: spacing.xl, paddingVertical: 14, gap: spacing.sm },
  catChip: { paddingHorizontal: spacing.lg, minHeight: 44, justifyContent: 'center', borderRadius: radius.md, backgroundColor: palette.surface },
  catChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderWidth: 1, borderColor: alpha(palette.primary, 0.25) },
  catText: { color: palette.textFaint, fontSize: 13, fontWeight: '600' },
  catTextActive: { color: palette.primarySoft },

  aiBanner: { marginHorizontal: spacing.xl, marginBottom: spacing.lg },
  aiBannerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: 18,
    padding: spacing.lg,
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
    padding: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: palette.border,
  },
  avatarWrap: { position: 'relative', marginBottom: 10 },
  creatorAvatar: { width: 56, height: 56, borderRadius: radius.xl, alignItems: 'center', justifyContent: 'center' },
  creatorInit: { color: '#fff', fontSize: 18, fontWeight: '700' },
  verifiedBadge: {
    position: 'absolute',
    bottom: -2,
    right: -4,
    backgroundColor: palette.surface,
    borderRadius: 9,
  },
  creatorName: { color: palette.text, fontSize: 14, fontWeight: '700', marginBottom: 2 },
  /*
   * These three carry content, not decoration, and `textGhost` puts them at
   * 2.43:1 on the card — measured in the browser, well under the 4.5:1 a person
   * needs to read body text. `textDim` is the next tier up in the same palette
   * and measures 5.63:1, so this is a legibility fix rather than a new colour.
   *
   * The token itself is left alone. Raising textGhost far enough to pass would
   * also lift it past textFaint and flatten a four-tier hierarchy used across
   * 91 files, which is a design decision and not one to take from a contrast
   * script. The remaining failures are recorded with their numbers instead.
   */
  creatorHandle: { color: palette.textDim, fontSize: 11, fontWeight: '500' },

  creatorStats: { flexDirection: 'row', marginTop: spacing.md, width: '100%' },
  creatorStat: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm },
  statVal: { color: palette.text, fontSize: 14, fontWeight: '800' },
  statLbl: { color: palette.textDim, fontSize: 9, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 2 },

  nicheBadge: {
    backgroundColor: alpha(palette.primary, 0.1),
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: spacing.xs,
    marginTop: 10,
  },
  nicheText: { color: palette.primarySoft, fontSize: 11, fontWeight: '600' },
  rate: { color: palette.textFaint, fontSize: 12, fontWeight: '600', marginTop: spacing.sm },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30, gap: 6 },
  emptyTitle: { color: palette.textMuted, fontSize: 15, fontWeight: '700', marginTop: spacing.sm },
  emptySub: { color: palette.textDim, fontSize: 13, textAlign: 'center' },
  emptyBtn: {
    marginTop: 14,
    backgroundColor: alpha(palette.primary, 0.12),
    borderRadius: radius.md,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  emptyBtnText: { color: palette.primarySoft, fontSize: 13, fontWeight: '700' },
});
