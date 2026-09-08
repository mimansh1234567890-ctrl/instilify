import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput,
  RefreshControl, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Rule, Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { alpha, figure, gradients, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { fromMinor } from '@/lib/money';
import { money, moneyShort } from '../lib/money';
import { EmptyState } from '@/components/EmptyState';
import { StatusBadge } from '@/components/StatusBadge';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

type Contract = {
  id: string;
  title: string;
  brandName: string;
  creatorName: string;
  /* All seven the server can send. This listed five, and `fromServer` casts
     `c.status` straight out of an `any` — so a TERMINATED or DISPUTED contract
     came back, missed `statusConfig`, and the screen read `.label` off
     undefined. That is a crash on the list, not a styling slip, and the two
     missing states are exactly the ones a party most needs to see.
     Authoritative source: `ContractStatus` in server/prisma/schema.prisma. */
  status:
    | 'DRAFT'
    | 'PENDING_SIGNATURE'
    | 'SIGNED'
    | 'ACTIVE'
    | 'COMPLETED'
    | 'TERMINATED'
    | 'DISPUTED';
  amount: number;
  startDate: string;
  endDate: string;
};

/**
 * The contracts API has been live since the module landed and this screen
 * showed five invented ones — Nike, Samsung, Riot Games — to every account.
 *
 * `totalAmount` is BigInt paise; the card renders rupees.
 */
function fromServer(c: any): Contract {
  return {
    id: c.id,
    title: c.title,
    brandName: c.brand?.name ?? 'Brand',
    creatorName: c.creator?.handle ? `@${c.creator.handle}` : (c.creator?.name ?? 'Creator'),
    status: c.status,
    amount: fromMinor(Number(c.totalAmount ?? 0)),
    startDate: c.startDate ?? '',
    endDate: c.endDate ?? '',
  };
}

const statusConfig: Record<string, { label: string; color: string; bg: string }> = {
  DRAFT: { label: 'Draft', color: palette.textDim, bg: alpha(palette.textDim, 0.12) },
  PENDING_SIGNATURE: { label: 'Pending', color: palette.amber, bg: alpha(palette.amber, 0.12) },
  SIGNED: { label: 'Signed', color: palette.blue, bg: alpha(palette.blue, 0.12) },
  ACTIVE: { label: 'Active', color: palette.mint, bg: alpha(palette.mint, 0.12) },
  COMPLETED: { label: 'Completed', color: palette.primary, bg: alpha(palette.primary, 0.12) },
  TERMINATED: { label: 'Terminated', color: palette.danger, bg: alpha(palette.danger, 0.12) },
  DISPUTED: { label: 'Disputed', color: palette.danger, bg: alpha(palette.danger, 0.12) },
};

function ContractCard({ contract }: { contract: Contract }) {
  const router = useRouter();
  /* Falls back rather than crashing. The enum and this table can drift again
     — a new server state ships before the app does — and an unrecognised
     status should render as itself, not take the screen down. */
  const status = statusConfig[contract.status] ?? { label: String(contract.status ?? 'Unknown'), color: palette.textDim, bg: alpha(palette.textDim, 0.12) };

  /* Weight, not tint — matching contract-detail. Awaiting acceptance is the one
     row a party has to act on, so it carries full ink; a terminated or disputed
     agreement takes the seal. Active is the ordinary case and stays quiet. */
  const tone =
    contract.status === 'TERMINATED' || contract.status === 'DISPUTED' ? identity.seal
      : contract.status === 'PENDING_SIGNATURE' ? onPaper.primary
        : onPaper.secondary;

  return (
    <Sheet style={s.sheetGap}>
    <PressableScale
      style={s.card}
      onPress={() => router.push({ pathname: '/contract-detail', params: { id: contract.id } })}
    >
      <View style={s.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle}>{contract.title}</Text>
          <Text style={s.cardSub}>{contract.brandName} → {contract.creatorName}</Text>
        </View>
        <Text
          style={[
            s.statusLine,
            { color: tone, fontWeight: contract.status === 'PENDING_SIGNATURE' ? '800' : '600' },
          ]}>
          {status.label.toUpperCase()}
        </Text>
      </View>

      <Rule style={s.footRule} />
      <View style={s.cardFooter}>
        <View style={s.cardStat}>
          <Ionicons name="cash-outline" size={14} color={onPaper.faint} />
          <Text style={[s.cardStatText, figure]}>{money(contract.amount)}</Text>
        </View>
        {/* A contract with no dates rendered as a calendar icon and a bare
            arrow with nothing on either side of it. */}
        {(!!contract.startDate || !!contract.endDate) && (
          <View style={s.cardStat}>
            <Ionicons name="calendar-outline" size={14} color={onPaper.faint} />
            <Text style={s.cardStatText}>
              {[contract.startDate, contract.endDate].filter(Boolean).join(' → ')}
            </Text>
          </View>
        )}
      </View>
    </PressableScale>
    </Sheet>
  );
}

export default function ContractsScreen() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [refreshing, setRefreshing] = useState(false);

  const filters = ['ALL', 'ACTIVE', 'PENDING_SIGNATURE', 'DRAFT', 'COMPLETED'];
  const filterLabels: Record<string, string> = {
    ALL: 'All', ACTIVE: 'Active', PENDING_SIGNATURE: 'Pending', DRAFT: 'Draft', COMPLETED: 'Done',
  };

  const { data: remote, source, reload } = useServerData(
    () => api.getContracts() as Promise<any[]>,
    [] as any[],
  );
  const contracts: Contract[] = (remote ?? []).map(fromServer);

  const filtered = contracts.filter(c => {
    if (filter !== 'ALL' && c.status !== filter) return false;
    if (search && !c.title.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  /**
   * Was an 800ms timer that refreshed nothing — pull-to-refresh spun and the
   * list never changed. `reload()` fixed that, but the spinner was still on a
   * timer: 600ms, whatever the request was doing. On a slow connection it
   * stopped while the fetch was still in flight, and on a failed one it
   * stopped exactly as if the fetch had succeeded.
   *
   * `useServerData` sets `source` to 'loading' the moment a reload starts and
   * off it when the request settles either way, so the spinner can follow the
   * work instead of the clock. `reload` returns void — the fetch lives in the
   * hook's effect — so there is nothing to await here.
   */
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    reload();
  }, [reload]);

  useEffect(() => {
    if (refreshing && source !== 'loading') setRefreshing(false);
  }, [refreshing, source]);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Contracts</ScreenTitle>
        {/**
          * Drafting is built, so the button is here.
          *
          * It was removed on the grounds that `contract-create` was
          * FeatureGated off and saved nothing. That screen calls
          * `createContract` and `sendContract`, both of which are live, and
          * nothing gates it — the empty state has been routing to it all
          * along. So a creator with no contracts could draft one and a
          * creator with any contracts could not.
          */}
        <PressableScale onPress={() => router.push('/contract-create')} style={s.addBtn} hitSlop={8} accessibilityLabel="New contract">
          <Ionicons name="add" size={22} color={palette.text} />
        </PressableScale>
      </View>

      {/* Search */}
      <View style={s.searchWrap}>
        <Ionicons name="search" size={16} color={palette.textGhost} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search contracts..."
          placeholderTextColor={palette.textGhost}
          style={s.searchInput}
        />
      </View>

      {/* Filters */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterRow} contentContainerStyle={{ paddingHorizontal: spacing.lg, alignItems: 'center' }}>
        {filters.map(f => (
          <PressableScale
            key={f}
            onPress={() => setFilter(f)}
            style={[s.filterChip, filter === f && s.filterChipActive]}
          >
            <Text style={[s.filterChipText, filter === f && s.filterChipTextActive]}>
              {filterLabels[f]}
            </Text>
          </PressableScale>
        ))}
      </ScrollView>

      {/* Stats */}
      <View style={s.statsRow}>
        {[
          { label: 'Active', value: contracts.filter(c => c.status === 'ACTIVE').length, color: palette.mint },
          { label: 'Pending', value: contracts.filter(c => c.status === 'PENDING_SIGNATURE').length, color: palette.amber },
          { label: 'Total Value', value: moneyShort(contracts.reduce((sum, c) => sum + c.amount, 0)), color: palette.primary },
        ].map((stat, i) => (
          <View key={i} style={s.statCard}>
            <Text style={[s.statValue, { color: stat.color }]}>{stat.value}</Text>
            <Text style={s.statLabel}>{stat.label}</Text>
          </View>
        ))}
      </View>

      {/* List */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.primary} />}
      >
        {filtered.map(contract => (
          <ContractCard key={contract.id} contract={contract} />
        ))}
        {filtered.length === 0 && (
          <EmptyState
            icon="document-text-outline"
            title="No Contracts"
            subtitle="Create a contract to formalize your brand-creator partnerships."
            actionLabel="Create Contract"
            onAction={() => router.push('/contract-create')}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  addBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  addBtnGrad: {
    width: 36, height: 36, borderRadius: radius.md,
    alignItems: 'center', justifyContent: 'center',
  },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginBottom: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    paddingHorizontal: spacing.md, paddingVertical: 10,
    borderWidth: 1, borderColor: palette.border,
  },
  searchInput: { flex: 1, color: palette.text, fontSize: 14 },
  filterRow: { marginBottom: spacing.md, flexGrow: 0 },
  filterChip: { minHeight: 44, justifyContent: 'center',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderRadius: radius.pill, marginRight: spacing.sm,
    backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border,
  },
  filterChipActive: { minHeight: 44, justifyContent: 'center', backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterChipText: { minHeight: 44, justifyContent: 'center', fontSize: 13, fontWeight: '600', color: palette.textDim },
  filterChipTextActive: { minHeight: 44, justifyContent: 'center', color: palette.primary },
  statsRow: {
    flexDirection: 'row', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginBottom: spacing.lg,
  },
  statCard: {
    flex: 1, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: palette.border, alignItems: 'center',
  },
  statValue: { fontSize: 20, fontWeight: '800' },
  statLabel: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  sheetGap: { marginBottom: spacing.md },
  card: { padding: spacing.lg },
  footRule: { marginTop: spacing.md },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md },
  cardTitle: { fontSize: 15, fontWeight: '700', color: onPaper.primary, marginBottom: spacing.xs },
  cardSub: { fontSize: 12, color: onPaper.secondary },
  statusLine: { fontSize: 9, letterSpacing: 1, marginTop: 2 },
  badge: { paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { fontSize: 11, fontWeight: '700' },
  cardFooter: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md, flexWrap: 'wrap' },
  cardStat: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  cardStatText: { fontSize: 12, color: onPaper.secondary },
  empty: { alignItems: 'center', marginTop: 60 },
  emptyText: { fontSize: 14, color: palette.textGhost, marginTop: spacing.md },
});
