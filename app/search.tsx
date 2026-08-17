import React, { useState, useMemo, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput,
  Animated, Dimensions, FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type SearchResult = {
  id: string;
  type: 'creator' | 'campaign' | 'brand' | 'contract' | 'invoice' | 'message';
  title: string;
  subtitle: string;
  icon: string;
  color: string;
};

const RECENT = ['Fashion creators', 'Nike campaign', 'Invoice #2026', 'Analytics report'];

const TRENDING = [
  { label: 'Top fashion creators', icon: 'trending-up' },
  { label: 'Active campaigns', icon: 'rocket' },
  { label: 'Pending invoices', icon: 'receipt' },
  { label: 'New applications', icon: 'people' },
];

const ALL_ITEMS: SearchResult[] = [
  { id: '1', type: 'creator', title: 'Priya Sharma', subtitle: '@priya_creates · 1.2M followers', icon: 'person', color: palette.pink },
  { id: '2', type: 'creator', title: 'Rahul Tech', subtitle: '@tech_rahul · 890K followers', icon: 'person', color: palette.blue },
  { id: '3', type: 'creator', title: 'Aisha Beauty', subtitle: '@beauty_aisha · 650K followers', icon: 'person', color: palette.mint },
  { id: '4', type: 'campaign', title: 'Summer Fashion Campaign', subtitle: 'Nike India · Active · ₹15K', icon: 'rocket', color: palette.primary },
  { id: '5', type: 'campaign', title: 'Tech Review Series', subtitle: 'Samsung · Draft · ₹25K', icon: 'rocket', color: palette.amber },
  { id: '6', type: 'brand', title: 'Nike India', subtitle: 'Brand · 12 campaigns', icon: 'business', color: palette.mint },
  { id: '7', type: 'contract', title: 'INV-2026-001', subtitle: 'Nike India · ₹15K· Paid', icon: 'document-text', color: palette.indigo },
  { id: '8', type: 'message', title: 'Priya Sharma', subtitle: '"Sounds great! Let me check the brief..."', icon: 'chatbubble', color: palette.cyan },
  { id: '9', type: 'creator', title: 'Neha Foodie', subtitle: '@foodie_neha · 420K followers', icon: 'person', color: palette.amber },
  { id: '10', type: 'campaign', title: 'Gaming Launch', subtitle: 'Riot Games · Planning · ₹50K', icon: 'rocket', color: palette.danger },
];

const typeLabels: Record<string, string> = {
  creator: 'Creator', campaign: 'Campaign', brand: 'Brand',
  contract: 'Contract', invoice: 'Invoice', message: 'Message',
};

export default function SearchScreen() {
  /**
   * Gated, because every result below is invented.
   *
   * This shipped live with no network request behind it, listing campaigns and
   * companies that do not exist alongside rupee amounts that were never paid.
   * Real brand names attached to fabricated commercial activity is the most
   * damaging thing a trust platform can display, and it was doing it on a
   * screen any user could open.
   */
  return (
    <FeatureGate feature="globalSearch">
      <SearchScreenBody />
    </FeatureGate>
  );
}

function SearchScreenBody() {
  const router = useRouter();
  const inputRef = useRef<TextInput>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');

  const results = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return ALL_ITEMS.filter(item => {
      if (filter !== 'all' && item.type !== filter) return false;
      return item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q);
    });
  }, [query, filter]);

  const filters = ['all', 'creator', 'campaign', 'brand', 'contract', 'message'];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Search Bar */}
      <View style={s.searchHeader}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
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
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={palette.textDim} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Filters */}
      {query.trim().length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {filters.map(f => (
            <TouchableOpacity
              key={f}
              onPress={() => setFilter(f)}
              style={[s.filterChip, filter === f && s.filterChipActive]}
            >
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>
                {f === 'all' ? 'All' : typeLabels[f] || f}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Empty State: Recent + Trending */}
        {!query.trim() && (
          <>
            {/* AI Search */}
            <TouchableOpacity
              style={s.aiCard}
              activeOpacity={0.7}
              onPress={() => router.push('/ai-assistant')}
            >
              <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.aiCardGrad}>
                <View style={s.aiCardContent}>
                  <Ionicons name="sparkles" size={20} color="#fff" />
                  <View style={{ flex: 1 }}>
                    <Text style={s.aiCardTitle}>AI Search</Text>
                    <Text style={s.aiCardSub}>Ask anything in natural language</Text>
                  </View>
                  <Ionicons name="arrow-forward" size={18} color="rgba(255,255,255,0.6)" />
                </View>
              </LinearGradient>
            </TouchableOpacity>

            {/* Recent */}
            <View style={s.section}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionTitle}>Recent</Text>
                <TouchableOpacity onPress={() => notReady('Clear')}><Text style={s.clearText}>Clear</Text></TouchableOpacity>
              </View>
              {RECENT.map((item, i) => (
                <TouchableOpacity key={i} style={s.recentRow} onPress={() => setQuery(item)}>
                  <Ionicons name="time-outline" size={16} color={palette.textGhost} />
                  <Text style={s.recentText}>{item}</Text>
                  <Ionicons name="arrow-forward-outline" size={14} color={palette.textGhost} />
                </TouchableOpacity>
              ))}
            </View>

            {/* Trending */}
            <View style={s.section}>
              <Text style={s.sectionTitle}>Trending</Text>
              <View style={s.trendGrid}>
                {TRENDING.map((t, i) => (
                  <TouchableOpacity key={i} style={s.trendCard} onPress={() => setQuery(t.label)}>
                    <Ionicons name={t.icon as any} size={20} color={palette.primary} />
                    <Text style={s.trendLabel}>{t.label}</Text>
                  </TouchableOpacity>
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
              <TouchableOpacity onPress={() => notReady('Result')} key={item.id} style={s.resultCard} activeOpacity={0.7}>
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
              </TouchableOpacity>
            ))}
            {results.length === 0 && query.trim().length > 0 && (
              <View style={s.noResults}>
                <Ionicons name="search-outline" size={48} color={palette.textGhost} />
                <Text style={s.noResultsTitle}>No results found</Text>
                <Text style={s.noResultsSub}>Try a different search term or use AI Search</Text>
                <TouchableOpacity onPress={() => router.push('/ai-assistant')}>
                  <LinearGradient colors={gradients.brand} style={s.aiSearchBtn}>
                    <Ionicons name="sparkles" size={16} color="#fff" />
                    <Text style={s.aiSearchBtnText}>Try AI Search</Text>
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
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
  aiCardTitle: { fontSize: 16, fontWeight: '700', color: '#fff' },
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
  resultIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  resultTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  resultSub: { fontSize: 12, color: palette.textDim, marginTop: 2 },
  typeBadge: { backgroundColor: alpha(palette.primary, 0.1), paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  typeText: { fontSize: 10, fontWeight: '700', color: palette.primary },
  noResults: { alignItems: 'center', marginTop: 60 },
  noResultsTitle: { fontSize: 16, fontWeight: '700', color: palette.text, marginTop: spacing.lg },
  noResultsSub: { fontSize: 13, color: palette.textDim, marginTop: spacing.sm },
  aiSearchBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 20, paddingVertical: 12, borderRadius: radius.pill, marginTop: spacing.lg,
  },
  aiSearchBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});
