import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput,
  Animated, Dimensions, FlatList, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { showToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

type SearchResult = {
  id: string;
  type: 'creator' | 'campaign' | 'brand' | 'contract' | 'invoice' | 'message';
  title: string;
  subtitle: string;
  icon: string;
  color: string;
};

// Fake data removed — search now calls GET /search
const RECENT = ['Fashion creators', 'Active campaigns', 'Pending invoices'];

const TRENDING = [
  { label: 'Top fashion creators', icon: 'trending-up' },
  { label: 'Active campaigns', icon: 'rocket' },
  { label: 'Pending invoices', icon: 'receipt' },
  { label: 'New applications', icon: 'people' },
];

const typeLabels: Record<string, string> = {
  creator: 'Creator', campaign: 'Campaign', brand: 'Brand',
  contract: 'Contract', invoice: 'Invoice', message: 'Message',
};

export default function SearchScreen() {
  /**
   * Searches through `/search`, and returns an empty list for an empty result.
   *
   * This once shipped with no network request behind it, listing campaigns and
   * companies that do not exist alongside rupee amounts that were never paid.
   * Real brand names attached to fabricated commercial activity is the most
   * damaging thing a trust platform can display, and it was doing it on a
   * screen any user could open.
   *
   * The note left in its place said the screen was gated. Nothing gated it —
   * the export returned the body either way — and the search was live by then.
   */
  return <SearchScreenBody />;
}

function SearchScreenBody() {
  const router = useRouter();
  const inputRef = useRef<TextInput>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [recentSearches, setRecentSearches] = useState(RECENT);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        setSearching(true);
        const res = await api.searchGlobal(query, filter === 'all' ? undefined : filter);
        const items = (Array.isArray(res) ? res : res?.results ?? []).map((r: any, i: number) => ({
          id: r.id ?? String(i),
          type: r.type ?? 'creator',
          title: r.title ?? r.name ?? 'Unknown',
          subtitle: r.subtitle ?? r.description ?? '',
          icon: r.type === 'campaign' ? 'rocket' : r.type === 'brand' ? 'business' : 'person',
          color: r.type === 'campaign' ? palette.primary : r.type === 'brand' ? palette.mint : palette.pink,
        }));
        setResults(items);
      } catch (e: any) {
        showToast('error', 'Search failed', e.message);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [query, filter]);

  const filters = ['all', 'creator', 'campaign', 'brand', 'contract', 'message'];

  const handleResultPress = (item: SearchResult) => {
    switch (item.type) {
      case 'campaign':
        router.push('/campaign-detail');
        break;
      case 'contract':
        router.push('/contract-detail');
        break;
      case 'invoice':
        router.push('/invoice-detail');
        break;
      case 'creator':
      case 'brand':
        router.push('/profile');
        break;
      case 'message':
        router.push('/chat');
        break;
      default:
        break;
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenTitle hidden>Search</ScreenTitle>
      {/* Search Bar */}
      <View style={s.searchHeader}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <View style={s.searchWrap}>
          <Ionicons name="search" size={18} color={palette.textGhost} />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={setQuery}
            placeholder="Search everything..."
            placeholderTextColor={palette.textGhost}
            style={s.searchInput}
            autoFocus
            autoCapitalize="none"
            returnKeyType="search"
          />
          {query.length > 0 && (
            <PressableScale onPress={() => setQuery('')} accessibilityLabel="Clear the search">
              <Ionicons name="close-circle" size={18} color={palette.textDim} />
            </PressableScale>
          )}
        </View>
      </View>

      {/* Filters */}
      {query.trim().length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {filters.map(f => (
            <PressableScale
              key={f}
              onPress={() => setFilter(f)}
              style={[s.filterChip, filter === f && s.filterChipActive]}
            >
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>
                {f === 'all' ? 'All' : typeLabels[f] || f}
              </Text>
            </PressableScale>
          ))}
        </ScrollView>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Empty State: Recent + Trending */}
        {!query.trim() && (
          <>
            {/* AI Search */}
            <PressableScale
              style={s.aiCard}
              onPress={() => router.push('/ai-assistant')}
            >
              <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.aiCardGrad}>
                <View style={s.aiCardContent}>
                  <Ionicons name="sparkles" size={20} color={palette.onPrimary} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.aiCardTitle}>AI Search</Text>
                    <Text style={s.aiCardSub}>Ask anything in natural language</Text>
                  </View>
                  <Ionicons name="arrow-forward" size={18} color="rgba(255,255,255,0.6)" />
                </View>
              </LinearGradient>
            </PressableScale>

            {/* Recent */}
            {recentSearches.length > 0 && (
              <View style={s.section}>
                <View style={s.sectionHeader}>
                  <Text style={s.sectionTitle}>Recent</Text>
                  <PressableScale onPress={() => setRecentSearches([])} style={s.clearTarget}><Text style={s.clearText}>Clear</Text></PressableScale>
                </View>
                {recentSearches.map((item, i) => (
                  <PressableScale key={i} style={s.recentRow} onPress={() => setQuery(item)} accessibilityLabel="Search for this again">
                    <Ionicons name="time-outline" size={16} color={palette.textGhost} />
                    <Text style={s.recentText}>{item}</Text>
                    <Ionicons name="arrow-forward-outline" size={14} color={palette.textGhost} />
                  </PressableScale>
                ))}
              </View>
            )}

            {/* Trending */}
            <View style={s.section}>
              <Text style={s.sectionTitle}>Trending</Text>
              <View style={s.trendGrid}>
                {TRENDING.map((t, i) => (
                  <PressableScale key={i} style={s.trendCard} onPress={() => setQuery(t.label)}>
                    <Ionicons name={t.icon as any} size={20} color={palette.primary} />
                    <Text style={s.trendLabel}>{t.label}</Text>
                  </PressableScale>
                ))}
              </View>
            </View>
          </>
        )}

        {/* Results */}
        {query.trim().length > 0 && (
          <View style={s.resultsSection}>
            <Text style={s.resultsCount}>{results.length} result{results.length !== 1 ? 's' : ''}</Text>
            {results.map(item => (
              <PressableScale onPress={() => handleResultPress(item)} key={item.id} style={s.resultCard}>
                <View style={[s.resultIcon, { backgroundColor: alpha(item.color, 0.12) }]}>
                  <Ionicons name={item.icon as any} size={18} color={item.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.resultTitle}>{item.title}</Text>
                  <Text style={s.resultSub}>{item.subtitle}</Text>
                </View>
                <View style={s.typeBadge}>
                  <Text style={s.typeText}>{typeLabels[item.type]}</Text>
                </View>
              </PressableScale>
            ))}
            {results.length === 0 && query.trim().length > 0 && (
              <View style={s.noResults}>
                <Ionicons name="search-outline" size={48} color={palette.textGhost} />
                <Text style={s.noResultsTitle}>No results found</Text>
                <Text style={s.noResultsSub}>Try a different search term or use AI Search</Text>
                <PressableScale onPress={() => router.push('/ai-assistant')}>
                  <LinearGradient colors={gradients.brand} style={s.aiSearchBtn}>
                    <Ionicons name="sparkles" size={16} color={palette.onPrimary} />
                    <Text style={s.aiSearchBtnText}>Try AI Search</Text>
                  </LinearGradient>
                </PressableScale>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({

  clearTarget: { minWidth: 44, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  container: { flex: 1, backgroundColor: palette.bg },
  searchHeader: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  searchWrap: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.xl,
    paddingHorizontal: spacing.md, paddingVertical: 10,
    borderWidth: 1, borderColor: palette.border,
  },
  searchInput: { flex: 1, fontSize: 15, color: palette.text },
  filterScroll: { marginBottom: spacing.md },
  filterChip: {
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderRadius: radius.pill, marginRight: spacing.sm,
    backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border,
  },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  aiCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.xl },
  aiCardGrad: { padding: spacing.lg },
  aiCardContent: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  aiCardTitle: { fontSize: 16, fontWeight: '700', color: palette.onPrimary },
  aiCardSub: { fontSize: 12, color: 'rgba(255,255,255,0.7)' },
  section: { paddingHorizontal: spacing.lg, marginBottom: spacing.xl },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: spacing.md,
  },
  clearText: { fontSize: 12, color: palette.primary, fontWeight: '600' },
  recentRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: palette.border,
  },
  recentText: { flex: 1, fontSize: 14, color: palette.textMuted },
  trendGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  trendCard: {
    width: (width - spacing.lg * 2 - spacing.sm) / 2 - 1,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, alignItems: 'center', gap: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  trendLabel: { fontSize: 12, fontWeight: '600', color: palette.textMuted, textAlign: 'center' },
  resultsSection: { paddingHorizontal: spacing.lg },
  resultsCount: { fontSize: 12, color: palette.textDim, fontWeight: '600', marginBottom: spacing.md },
  resultCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  resultIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  resultTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  resultSub: { fontSize: 12, color: palette.textDim, marginTop: 2 },
  typeBadge: { backgroundColor: alpha(palette.primary, 0.1), paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  typeText: { fontSize: 10, fontWeight: '700', color: palette.primary },
  noResults: { alignItems: 'center', marginTop: 60 },
  noResultsTitle: { fontSize: 16, fontWeight: '700', color: palette.text, marginTop: spacing.lg },
  noResultsSub: { fontSize: 13, color: palette.textDim, marginTop: spacing.sm },
  aiSearchBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: radius.pill, marginTop: spacing.lg,
  },
  aiSearchBtnText: { fontSize: 14, fontWeight: '700', color: palette.onPrimary },
});
