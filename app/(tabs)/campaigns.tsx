import { PressableScale } from '@/components/motion';
import { StatusBadge } from '@/components/StatusBadge';
import { EmptyState } from '@/components/EmptyState';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TextInput, View, Modal } from 'react-native';
import { showToast } from '@/components/Toast';

import { type CampaignStatus } from '@/constants/mockData';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { useCampaigns } from '@/lib/campaigns';
import { useRole } from '@/lib/useRole';
import { ScreenTitle } from '@/components/ScreenTitle';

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
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [budgetFilter, setBudgetFilter] = useState('');
  const [tierFilter, setTierFilter] = useState('');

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
      <ScreenTitle hidden>Campaigns</ScreenTitle>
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
            <Ionicons name="briefcase-outline" size={16} color={palette.textDim} />
            <Text style={s.mineText}>Your work</Text>
            <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
          </PressableScale>
          <PressableScale style={s.mineRow} onPress={() => router.push('/my-applications')}>
            <Ionicons name="paper-plane-outline" size={16} color={palette.textDim} />
            <Text style={s.mineText}>Your applications and invitations</Text>
            <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
          </PressableScale>
        </>
      )}

      {/* The wallet already marks its seed balance when the API did not
          answer. This tab renders the seed campaign list off the same flag and
          said nothing, so an offline creator was reading four campaigns that
          do not exist as though they were live listings. */}
      {source !== 'server' && source !== 'loading' && (
        <View style={s.offlineRow}>
          <View style={s.demoTag}>
            <Text style={s.demoTagText}>{source === 'expired' ? 'SIGNED OUT' : 'DEMO'}</Text>
          </View>
          <Text style={s.offlineText}>
            {source === 'expired'
              ? 'Your session ended — sign in again to see real campaigns.'
              : "Couldn't reach the server — these are sample campaigns."}
          </Text>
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
            onPress={() => setShowFilterModal(true)}>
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

              {/* How full the roster is — sat above as an unlabelled bar with a
                  bare "0%" beside it, which reads as how far along the work is.
                  It is not: `progress` is acceptedCount/slots, so a COMPLETED
                  campaign with no accepted creators recorded showed "Done" and
                  "0%" on the same card. The footer underneath already said
                  "0/20 creators" — the same fact, correctly named — so the bar
                  moves next to it and the percentage goes.

                  The fill was `item.accent`, picked by the row's index in the
                  list: `ACCENTS[i % ACCENTS.length]`. A campaign changed colour
                  when the list was filtered, which is a colour that cannot be
                  encoding anything. */}
              <View style={s.cardFooter}>
                <View style={s.creatorsWrap}>
                  <Ionicons name="people-outline" size={14} color={palette.textFaint} />
                  <Text style={s.creatorsText}>{item.creators} creators</Text>
                </View>
                <View style={s.progressTrack}>
                  <View style={[s.progressFill, { width: `${Math.round(item.progress * 100)}%` }]} />
                </View>
                <Ionicons name="chevron-forward" size={16} color={palette.textDim} />
              </View>
            </PressableScale>
          );
        }}
      />

      {/* Advanced Filter Modal */}
      <Modal visible={showFilterModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Advanced Filters</Text>
              <PressableScale onPress={() => setShowFilterModal(false)} accessibilityLabel="Close">
                <Ionicons name="close" size={24} color={palette.text} />
              </PressableScale>
            </View>

            <View style={{ gap: spacing.lg, marginBottom: spacing.xl }}>
              <View>
                <Text style={s.filterSectionTitle}>Budget Range</Text>
                <View style={s.filterRow}>
                  {['Under $1k', '$1k - $5k', '$5k+'].map(f => (
                    <PressableScale key={f} onPress={() => setBudgetFilter(budgetFilter === f ? '' : f)} style={[s.filterChip, budgetFilter === f && s.filterChipActive]}>
                      <Text style={[s.filterChipText, budgetFilter === f && s.filterChipTextActive]}>{f}</Text>
                    </PressableScale>
                  ))}
                </View>
              </View>

              <View>
                <Text style={s.filterSectionTitle}>Creator Tier</Text>
                <View style={s.filterRow}>
                  {['Nano', 'Micro', 'Macro', 'Mega'].map(f => (
                    <PressableScale key={f} onPress={() => setTierFilter(tierFilter === f ? '' : f)} style={[s.filterChip, tierFilter === f && s.filterChipActive]}>
                      <Text style={[s.filterChipText, tierFilter === f && s.filterChipTextActive]}>{f}</Text>
                    </PressableScale>
                  ))}
                </View>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <PressableScale 
                style={[s.applyBtn, { flex: 1, backgroundColor: alpha(palette.textDim, 0.1) }]} 
                onPress={() => { setBudgetFilter(''); setTierFilter(''); }}>
                <Text style={[s.applyBtnText, { color: palette.textDim }]}>Reset</Text>
              </PressableScale>
              <PressableScale 
                style={[s.applyBtn, { flex: 2 }]} 
                onPress={() => {
                  setShowFilterModal(false);
                  showToast('success', 'Filters Applied', 'Campaigns list updated.');
                }}>
                <Text style={s.applyBtnText}>Apply Filters</Text>
              </PressableScale>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  mineRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginTop: spacing.md, padding: 14, borderRadius: radius.md,
    /* Was an orange wash. These two are shortcuts to other screens, and the
       screen's actual action is the orange "Find Campaigns" button below them —
       which they were competing with, along with the orange filter icon and the
       orange active chip. Five orange things above the first card. */
    backgroundColor: palette.fill,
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

  /* A fixed width rather than `flex: 1`. Stretched across the row, an empty
     track at 0/20 was a full-width hairline sitting just under the card's
     divider — two parallel rules, and the meter read as a second border rather
     than as a quantity. Short and right-aligned, it reads as a gauge even when
     it is empty. */
  progressTrack: {
    width: 72, height: 4, borderRadius: 2, marginLeft: 'auto', marginRight: spacing.sm,
    backgroundColor: palette.border, overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 2, backgroundColor: palette.brand },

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
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: palette.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.xl },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.xl },
  modalTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  filterSectionTitle: { fontSize: 14, fontWeight: '600', color: palette.textDim, marginBottom: spacing.sm },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filterChip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.1), borderColor: palette.primary },
  filterChipText: { color: palette.text, fontSize: 13, fontWeight: '500' },
  filterChipTextActive: { color: palette.primary, fontWeight: '600' },
  applyBtn: { padding: spacing.md, borderRadius: radius.md, alignItems: 'center', backgroundColor: palette.primary },
  applyBtnText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
});
