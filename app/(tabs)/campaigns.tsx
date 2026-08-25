import { PressableScale } from '@/components/motion';
import { StatusBadge } from '@/components/StatusBadge';
import { EmptyState } from '@/components/EmptyState';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { showToast } from '@/components/Toast';

import { type CampaignStatus } from '@/constants/mockData';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { useCampaigns } from '@/lib/campaigns';
import { useRole } from '@/lib/useRole';

const FILTERS = ['All', 'Active', 'Open', 'Draft', 'Done'] as const;

const statusStyle: Record<CampaignStatus, { bg: string; text: string }> = {
  Active: { bg: alpha(palette.mint, 0.1), text: palette.mint },
  Open: { bg: alpha(palette.primary, 0.1), text: palette.primary },
  Draft: { bg: alpha(palette.textFaint, 0.1), text: palette.textFaint },
  Done: { bg: alpha(palette.amber, 0.1), text: palette.amber },
};

export default function CampaignsScreen() {
  const router = useRouter();
  const { campaigns, source } = useCampaigns();
  const { canRunCampaigns } = useRole();
  const [active, setActive] = useState<string>('All');
  const [query, setQuery] = useState('');

  // Both the chips and the search box were previously decorative — the list
  // always rendered the full array regardless of what was selected or typed.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return campaigns.filter((c) => {
      const matchesStatus = active === 'All' || c.status === active;
      const matchesQuery = !q || c.title.toLowerCase().includes(q) || c.brand.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [campaigns, active, query]);

  return (
    <View style={s.container}>
      {/* A creator's "campaigns" are the ones they applied to or were invited
          to, which lived nowhere until now. Brands see this tab as the
          campaigns they run, so the entry is role-scoped rather than a second
          tab nobody would find. */}
      {!canRunCampaigns && (
        <>
          {/* The job, not the negotiation. A creator's work lived on one
              campaign screen at a time and only if they found the campaign, so
              "what is due next" had no answer anywhere. */}
          <PressableScale style={s.mineRow} onPress={() => router.push('/work')}>
            <Ionicons name="briefcase-outline" size={16} color={palette.primary} />
            <Text style={s.mineText}>Your work</Text>
            <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
          </PressableScale>
          <PressableScale style={s.mineRow} onPress={() => router.push('/my-applications')}>
            <Ionicons name="paper-plane-outline" size={16} color={palette.primary} />
            <Text style={s.mineText}>Your applications and invitations</Text>
            <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
          </PressableScale>
        </>
      )}

      {/* The wallet already marks its seed balance when the API did not
          answer. This tab renders the seed campaign list off the same flag and
          said nothing, so an offline creator was reading four campaigns that
          do not exist as though they were live listings. */}
      {source === 'offline' && (
        <View style={s.offlineRow}>
          <View style={s.demoTag}><Text style={s.demoTagText}>DEMO</Text></View>
          <Text style={s.offlineText}>Couldn't reach the server — these are sample campaigns.</Text>
        </View>
      )}

      {/* Search */}
      <View style={s.searchBar}>
        <Ionicons name="search" size={18} color={palette.textGhost} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search campaigns..."
          placeholderTextColor={palette.textGhost}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={s.searchInput}
        />
        {query.length > 0 ? (
          <PressableScale onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={palette.textGhost} />
          </PressableScale>
        ) : (
          <PressableScale hitSlop={4}
            style={s.filterBtn}
            accessibilityRole="button"
            accessibilityLabel="Advanced filters"
            onPress={() =>
              router.push({
                pathname: '/modal',
                params: {
                  title: 'Advanced filters',
                  message: 'Filtering by budget range, deadline and creator tier is coming next. Status chips and search work today.',
                  icon: 'options',
                  accent: palette.primary,
                },
              })
            }>
            <Ionicons name="options" size={18} color={palette.primary} />
          </PressableScale>
        )}
      </View>

      {/* Filter Chips — horizontally scrollable so they never clip on
          narrow screens the way the fixed row did. */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
          {FILTERS.map((f) => (
            <PressableScale key={f} onPress={() => setActive(f)} style={[s.chip, active === f && s.chipActive]}>
              <Text style={[s.chipText, active === f && s.chipTextActive]}>{f}</Text>
            </PressableScale>
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(i) => i.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: 30, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          // Brands run campaigns; creators browse and apply. The server
          // returns 403 for the other case, so the button is not offered.
          <PressableScale
            onPress={() => router.push(canRunCampaigns ? '/campaign-new' : '/campaign-marketplace')}>
            <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.createBtn}>
              <Ionicons name={canRunCampaigns ? 'add' : 'search'} size={22} color={palette.onPrimary} />
              <Text style={s.createText}>{canRunCampaigns ? 'New Campaign' : 'Find Campaigns'}</Text>
            </LinearGradient>
          </PressableScale>
        }
        ListEmptyComponent={
          <EmptyState
            icon="rocket-outline"
            title="No Campaigns Here"
            subtitle={query.trim() ? `Nothing matches “${query.trim()}”.` : `You have no ${active.toLowerCase()} campaigns yet.`}
          />
        }
        renderItem={({ item }) => {
          const st = statusStyle[item.status] ?? statusStyle.Draft;
          return (
            <PressableScale
              style={s.card}
              onPress={() =>
                router.push({
                  pathname: '/campaign-detail',
                  params: { id: item.id },
                })
              }>
              {/* Top row */}
              <View style={s.cardTop}>
                <StatusBadge 
                  label={item.status} 
                  variant={item.status === 'Active' ? 'success' : item.status === 'Open' ? 'info' : item.status === 'Done' ? 'warning' : 'neutral'}
                  showDot={item.status === 'Active'}
                />
                <Text style={s.budget}>{item.budget}</Text>
              </View>

              <Text style={s.cardTitle}>{item.title}</Text>
              <Text style={s.cardBrand}>{item.brand}</Text>

              {/* Progress bar */}
              <View style={s.progressWrap}>
                <View style={s.progressTrack}>
                  <View style={[s.progressFill, { width: `${Math.round(item.progress * 100)}%`, backgroundColor: item.accent }]} />
                </View>
                <Text style={[s.progressPct, { color: item.accent }]}>{Math.round(item.progress * 100)}%</Text>
              </View>

              {/* Footer */}
              <View style={s.cardFooter}>
                <View style={s.creatorsWrap}>
                  <Ionicons name="people-outline" size={14} color={palette.textFaint} />
                  <Text style={s.creatorsText}>{item.creators} creators</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={palette.textDisabled} />
              </View>
            </PressableScale>
          );
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  mineRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginTop: spacing.md, padding: 14, borderRadius: radius.md,
    backgroundColor: alpha(palette.primary, 0.08),
  },
  mineText: { flex: 1, color: palette.text, fontSize: 14, fontWeight: '600' },
  offlineRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginBottom: spacing.sm,
  },
  demoTag: { backgroundColor: alpha(palette.amber, 0.14), borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  demoTagText: { color: palette.amber, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  offlineText: { flex: 1, color: palette.textDim, fontSize: 11 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.xl,
    marginTop: spacing.sm,
    gap: 10,
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: palette.border,
  },
  searchInput: { flex: 1, color: palette.text, fontSize: 15 },
  filterBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: alpha(palette.primary, 0.1),
    alignItems: 'center',
    justifyContent: 'center',
  },

  chips: { paddingHorizontal: spacing.xl, paddingVertical: 14, gap: spacing.sm },
  chip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: palette.surface },
  chipActive: { backgroundColor: alpha(palette.primary, 0.15), borderWidth: 1, borderColor: alpha(palette.primary, 0.3) },
  chipText: { color: palette.textFaint, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: palette.primarySoft },

  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: 18,
    padding: spacing.lg,
    marginBottom: 14,
  },
  createText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },

  card: {
    backgroundColor: palette.surface,
    borderRadius: 22,
    padding: spacing.xl,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: palette.border,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  statusBadge: { borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: spacing.xs },
  statusText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  budget: { color: palette.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  cardTitle: { color: palette.text, fontSize: 16, fontWeight: '700', letterSpacing: -0.2, marginBottom: 3 },
  cardBrand: { color: palette.textFaint, fontSize: 13, fontWeight: '500' },

  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: spacing.lg },
  progressTrack: { flex: 1, height: 5, borderRadius: 3, backgroundColor: palette.border, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3 },
  progressPct: { fontSize: 12, fontWeight: '700', width: 35, textAlign: 'right' },

  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: palette.borderSoft,
  },
  creatorsWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  creatorsText: { color: palette.textFaint, fontSize: 13, fontWeight: '500' },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, paddingBottom: 60, gap: 6 },
  emptyTitle: { color: palette.textMuted, fontSize: 15, fontWeight: '700', marginTop: spacing.sm },
  emptySub: { color: palette.textGhost, fontSize: 13, textAlign: 'center' },
});
