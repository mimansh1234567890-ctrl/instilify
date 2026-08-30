import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, TextInput, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { fromMinor, moneyShort, toMinor } from '@/lib/money';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

type Brief = {
  id: string; brand: string; brandAvatar: string; title: string; platform: string;
  budget: string; niche: string; deadline: string; applicants: number;
  requirements: string[]; status: 'open' | 'closing_soon';
};

/**
 * Real open campaigns.
 *
 * These were six hardcoded briefs with ids '1'…'6'. Tapping one opened a
 * campaign detail for an id no campaign has, and applying posted those ids to
 * an endpoint that expects a UUID, so every application from this screen
 * failed.
 */
function toBrief(c: any): Brief {
  const budget = fromMinor(Number(c.budgetTotal ?? 0));
  const slots = c.maxCreators || 1;
  const brand = c.brand?.name ?? 'Brand';
  return {
    id: c.id,
    brand,
    brandAvatar: brand[0]?.toUpperCase() ?? '?',
    title: c.title,
    platform: (c.platforms ?? []).join(' + ') || 'Any platform',
    budget: moneyShort(budget),
    niche: c.niche ?? 'General',
    deadline: deadlineFor(c.endDate),
    applicants: c.acceptedCount ?? 0,
    requirements: [`${slots} slot${slots === 1 ? '' : 's'}`],
    status: 'open',
  };
}

function deadlineFor(endDate?: string): string {
  if (!endDate) return 'No deadline';
  const days = Math.ceil((new Date(endDate).getTime() - Date.now()) / 86_400_000);
  if (!Number.isFinite(days)) return 'No deadline';
  if (days < 0) return 'Closed';
  if (days === 0) return 'Last day';
  return `${days} day${days === 1 ? '' : 's'} left`;
}


export default function CampaignMarketplace() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [showFilters, setShowFilters] = useState(false);
  const [savedBriefs, setSavedBriefs] = useState<Set<string>>(new Set());
  
  /* Which briefs this person already kept, so the icons are right on arrival. */
  useEffect(() => {
    let cancelled = false;
    api.request('/saved')
      .then((res: any) => {
        if (cancelled) return;
        setSavedBriefs(new Set((res?.saved ?? []).map((x: any) => x.campaign?.id).filter(Boolean)));
      })
      .catch(() => { /* The icons simply start empty; nothing is claimed either way. */ });
    return () => { cancelled = true; };
  }, []);

  /*
   * Bookmarks persist now.
   *
   * There was a SavedCampaign-shaped hole here: a bookmark control, a Saved
   * screen and a `GET /saved` endpoint that returned a hardcoded empty
   * array, with nowhere to put a row. The control kept a Set in React state
   * and said "Campaign saved for later", which was a shelf with no floor.
   *
   * The set is still kept locally so the icon flips immediately, and it is
   * rolled back if the server refuses — an optimistic tick that lies is the
   * thing this whole screen was guilty of.
   */
  const toggleSave = async (id: string) => {
    const wasSaved = savedBriefs.has(id);
    setSavedBriefs((prev) => {
      const next = new Set(prev);
      wasSaved ? next.delete(id) : next.add(id);
      return next;
    });
    try {
      await api.request(`/saved/campaigns/${id}`, { method: wasSaved ? 'DELETE' : 'POST' });
      showToast('info', wasSaved ? 'Bookmark removed' : 'Bookmarked',
        wasSaved ? 'It is back in the full list.' : 'You will find it under Saved.');
    } catch (err) {
      setSavedBriefs((prev) => {
        const next = new Set(prev);
        wasSaved ? next.add(id) : next.delete(id);
        return next;
      });
      showToast('error', wasSaved ? 'Could not remove it' : 'Could not bookmark it',
        err instanceof Error ? err.message : 'Nothing was changed. Try again.');
    }
  };

  const [minBudget, setMinBudget] = useState('');

  /**
   * Niche and budget are applied by the server.
   *
   * Both used to narrow a page of twenty campaigns that had already been
   * downloaded, so "tech campaigns over ₹20,000" meant "the ones on this page"
   * — a filter that behaves like a coincidence, and worst exactly when there
   * are enough campaigns for it to matter.
   *
   * Title search stays local: it is a cheap narrowing of what is on screen and
   * the server has no text search over campaigns.
   */
  const rupees = Number(minBudget.replace(/[^0-9.]/g, ''));
  const { data: page } = useServerData(
    () =>
      api.getCampaigns({
        status: 'ACTIVE',
        ...(filter !== 'all' && { niche: filter }),
        ...(rupees > 0 && { minBudget: toMinor(rupees) }),
      }) as Promise<{ campaigns: any[] }>,
    { campaigns: [] },
    [filter, minBudget],
  );
  const briefs: Brief[] = (page?.campaigns ?? []).map(toBrief);
  const totalBudget = (page?.campaigns ?? []).reduce(
    (sum: number, c: any) => sum + fromMinor(Number(c.budgetTotal ?? 0)),
    0,
  );

  const filtered = briefs.filter(
    (b) =>
      b.title.toLowerCase().includes(search.toLowerCase()) ||
      b.brand.toLowerCase().includes(search.toLowerCase()),
  );

  const niches = ['all', 'fitness', 'beauty', 'food', 'tech', 'fashion', 'music'];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Campaign Marketplace</ScreenTitle>
        <PressableScale onPress={() => setShowFilters(true)} style={s.backBtn} accessibilityLabel="Filter campaigns">
          <Ionicons name="options-outline" size={18} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Stats */}
        <View style={s.statsRow}>
          <View style={s.statCard}>
            <Text style={[s.statValue, { color: palette.primary }]}>{briefs.length}</Text>
            <Text style={s.statLabel}>Open Briefs</Text>
          </View>
          {/*
            Budget is summed from the briefs actually on screen. The third card
            used to read "193 Applications" — a number with no source at all,
            sitting between two real ones. There is no endpoint that reports
            applications across a marketplace, so the card is gone rather than
            guessed.
          */}
          <View style={s.statCard}>
            <Text style={[s.statValue, { color: palette.mint }]}>{moneyShort(totalBudget)}</Text>
            <Text style={s.statLabel}>Total Budget</Text>
          </View>
        </View>

        {/* Search */}
        <View style={s.searchRow}>
          <View style={s.searchBox}>
            <Ionicons name="search" size={16} color={palette.textGhost} />
            <TextInput style={s.searchInput} placeholder="Search campaigns..." placeholderTextColor={palette.textGhost} value={search} onChangeText={setSearch} />
          </View>
        </View>

        {/* The filter a creator actually thinks in: is this worth my time.
            Sent to the server, so it narrows every open campaign rather than
            the twenty already downloaded. */}
        <View style={s.minRow}>
          <Text style={s.minLabel}>Budget at least</Text>
          <View style={s.minInputWrap}>
            <Text style={s.minCurrency}>₹</Text>
            <TextInput
              value={minBudget}
              onChangeText={setMinBudget}
              placeholder="any"
              placeholderTextColor={palette.textGhost}
              keyboardType="number-pad"
              style={s.minInput}
              accessibilityLabel="Minimum campaign budget in rupees"
            />
          </View>
        </View>

        {/* Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          {niches.map(n => (
            <PressableScale key={n} onPress={() => setFilter(n)} style={[s.filterChip, filter === n && s.filterChipActive]}>
              <Text style={[s.filterText, filter === n && s.filterTextActive]}>{n === 'all' ? 'All' : n.charAt(0).toUpperCase() + n.slice(1)}</Text>
            </PressableScale>
          ))}
        </ScrollView>

        {/* Briefs */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
          {filtered.map(brief => (
            <PressableScale scale={false}
              key={brief.id}
              style={[s.briefCard, brief.status === 'closing_soon' && s.briefCardClosing]}
              onPress={() => router.push({ pathname: '/campaign-detail', params: { id: brief.id } })}>
              {brief.status === 'closing_soon' && (
                <View style={s.closingBadge}><Text style={s.closingText}>⏰ Closing Soon</Text></View>
              )}
              <View style={s.briefTop}>
                <View style={[s.brandAvatar, { backgroundColor: alpha(palette.primary, 0.12) }]}>
                  <Text style={s.brandAvatarText}>{brief.brandAvatar}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.briefTitle}>{brief.title}</Text>
                  <Text style={s.briefBrand}>{brief.brand} · {brief.platform}</Text>
                </View>
              </View>

              <View style={s.briefMeta}>
                <View style={s.briefMetaItem}>
                  <Ionicons name="cash-outline" size={12} color={palette.mint} />
                  <Text style={[s.briefMetaText, { color: palette.mint }]}>{brief.budget}</Text>
                </View>
                <View style={s.briefMetaItem}>
                  <Ionicons name="time-outline" size={12} color={palette.amber} />
                  <Text style={[s.briefMetaText, { color: palette.amber }]}>{brief.deadline}</Text>
                </View>
                <View style={s.briefMetaItem}>
                  <Ionicons name="people-outline" size={12} color={palette.textDim} />
                  <Text style={s.briefMetaText}>{brief.applicants} applied</Text>
                </View>
              </View>

              <View style={s.reqRow}>
                {brief.requirements.map((r, i) => (
                  <View key={i} style={s.reqChip}><Text style={s.reqText}>{r}</Text></View>
                ))}
              </View>

              <View style={s.briefActions}>
                <PressableScale
                  onPress={() =>
                    router.push({
                      pathname: '/campaign-apply',
                      params: { id: brief.id, title: brief.title, brand: brief.brand, budget: brief.budget },
                    })
                  }
                  style={s.applyBtn}>
                  <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.applyBtnGrad}>
                    <Text style={s.applyBtnText}>Apply Now</Text>
                    <Ionicons name="arrow-forward" size={14} color={palette.onPrimary} />
                  </LinearGradient>
                </PressableScale>
                <PressableScale
                  onPress={() => toggleSave(brief.id)}
                  style={s.saveBtn}
                  accessibilityRole="button"
                  accessibilityLabel={savedBriefs.has(brief.id)
                    ? `Remove ${brief.title} from your saved campaigns`
                    : `Save ${brief.title} to look at later`}>
                  <Ionicons name={savedBriefs.has(brief.id) ? "bookmark" : "bookmark-outline"} size={18} color={savedBriefs.has(brief.id) ? palette.primary : palette.textDim} />
                </PressableScale>
              </View>
            </PressableScale>
          ))}
        </View>
      </ScrollView>

      {/* Advanced Filters Modal */}
      <Modal visible={showFilters} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Filters</Text>
              <PressableScale onPress={() => setShowFilters(false)} accessibilityLabel="Close"><Ionicons name="close" size={24} color={palette.text} /></PressableScale>
            </View>
            <View style={{ gap: spacing.lg }}>
              <View>
                <Text style={s.filterLabel}>Platforms</Text>
                <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.sm }}>
                  {['Instagram', 'YouTube', 'TikTok', 'X'].map(p => (
                    <View key={p} style={s.filterOption}><Text style={s.filterOptionText}>{p}</Text></View>
                  ))}
                </View>
              </View>
              <View>
                <Text style={s.filterLabel}>Content Format</Text>
                <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.sm }}>
                  {['Video', 'Photo', 'Story', 'Reel', 'Short'].map(p => (
                    <View key={p} style={s.filterOption}><Text style={s.filterOptionText}>{p}</Text></View>
                  ))}
                </View>
              </View>
            </View>
            <PressableScale style={s.applyFilterBtn} onPress={() => { setShowFilters(false); showToast('success', 'Filters Applied'); }}>
              <Text style={s.applyFilterText}>Apply Filters</Text>
            </PressableScale>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  statCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  statValue: { fontSize: 18, fontWeight: '800' },
  statLabel: { fontSize: 9, color: palette.textDim, marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.5 },
  searchRow: { paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingVertical: 10, borderWidth: 1, borderColor: palette.border },
  minRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: spacing.lg, marginBottom: spacing.md,
  },
  minLabel: { color: palette.textDim, fontSize: 13, fontWeight: '600' },
  minInputWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    paddingHorizontal: spacing.md, borderRadius: radius.md, backgroundColor: palette.surfaceRaised,
  },
  minCurrency: { color: palette.textDim, fontSize: 15 },
  minInput: { color: palette.text, fontSize: 15, paddingVertical: spacing.sm, minWidth: 70 },
  searchInput: { flex: 1, fontSize: 14, color: palette.text },
  filterChip: { paddingHorizontal: spacing.lg, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, marginRight: spacing.sm },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  briefCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  briefCardClosing: { borderColor: alpha(palette.amber, 0.3) },
  closingBadge: { position: 'absolute', top: -8, right: 12, backgroundColor: palette.amber, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, zIndex: 1 },
  closingText: { fontSize: 9, fontWeight: '700', color: '#000' },
  briefTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  brandAvatar: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  brandAvatarText: { fontSize: 18, fontWeight: '700', color: palette.primary },
  briefTitle: { fontSize: 15, fontWeight: '700', color: palette.text },
  briefBrand: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  briefMeta: { flexDirection: 'row', gap: spacing.lg, marginBottom: spacing.md },
  briefMetaItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  briefMetaText: { fontSize: 11, color: palette.textDim, fontWeight: '600' },
  reqRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginBottom: spacing.md },
  reqChip: { backgroundColor: alpha(palette.blue, 0.08), paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  reqText: { fontSize: 9, color: palette.blue, fontWeight: '600' },
  briefActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  /* Measured on the rendered page: twenty "Apply Now" buttons at 274x38 and
     twenty bookmark controls at 42x42, six and two pixels under the 44pt
     minimum. react-native-web does not implement hitSlop on Pressable, so
     nothing was making up the difference on the web. The bookmark also had no
     accessible name — twenty identical unnamed controls on one screen. */
  applyBtn: { flex: 1, borderRadius: radius.lg, overflow: 'hidden' },
  applyBtnGrad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, paddingVertical: 10, borderRadius: radius.lg },
  applyBtnText: { fontSize: 13, fontWeight: '700', color: palette.onPrimary },
  saveBtn: { width: 44, height: 44, borderRadius: radius.lg, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: palette.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  modalTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  filterLabel: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  filterOption: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surfaceRaised },
  filterOptionText: { fontSize: 12, color: palette.text },
  applyFilterBtn: { backgroundColor: palette.primary, padding: spacing.md, borderRadius: radius.md, alignItems: 'center', marginTop: spacing.xl },
  applyFilterText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
});
