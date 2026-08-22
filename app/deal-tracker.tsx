import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { StatusBadge } from '@/components/StatusBadge';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type Deal = { id: string; brand: string; amount: string; stage: 'lead' | 'negotiation' | 'contract' | 'active' | 'closed'; probability: number; expectedDate: string; };

function DealTrackerScreenContent() {
  const router = useRouter();
  const stages = ['lead', 'negotiation', 'contract', 'active', 'closed'];
  const stageLabels = { lead: 'Leads', negotiation: 'Negotiating', contract: 'Contracts', active: 'Active', closed: 'Closed Won' };
  const stageColors = { lead: palette.blue, negotiation: palette.amber, contract: palette.pink, active: palette.mint, closed: palette.textDim };

  const [activeStage, setActiveStage] = useState<string>('all');
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getDeals();
          setDeals(res.deals || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load deals', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const filteredDeals = activeStage === 'all' ? deals : deals.filter((d: any) => d.stage === activeStage);

  const totalPipeline = deals.filter((d: any) => d.stage !== 'closed').reduce((acc: number, curr: any) => acc + parseInt(curr.amount.replace(/\D/g, '')), 0);
  const weightedPipeline = deals.filter((d: any) => d.stage !== 'closed').reduce((acc: number, curr: any) => acc + (parseInt(curr.amount.replace(/\D/g, '')) * curr.probability / 100), 0);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Deal Tracker</Text>
        <TouchableOpacity onPress={() => showToast('info', 'Deals', 'Deal action completed.')} style={s.backBtn}><Ionicons name="add" size={20} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Pipeline Summary */}
        <View style={s.summaryCard}>
          <View style={s.summaryRow}>
            <View style={s.summaryItem}>
              <Text style={s.summaryLabel}>Total Pipeline</Text>
              <Text style={s.summaryValue}>₹{totalPipeline}K</Text>
            </View>
            <View style={s.summaryDivider} />
            <View style={s.summaryItem}>
              <Text style={s.summaryLabel}>Weighted (AI)</Text>
              <Text style={[s.summaryValue, { color: palette.primary }]}>₹{Math.round(weightedPipeline)}K</Text>
            </View>
          </View>
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          <TouchableOpacity onPress={() => setActiveStage('all')} style={[s.filterChip, activeStage === 'all' && s.filterChipActive]}>
            <Text style={[s.filterText, activeStage === 'all' && s.filterTextActive]}>All Deals</Text>
          </TouchableOpacity>
          {stages.map(stage => (
            <TouchableOpacity key={stage} onPress={() => setActiveStage(stage)} style={[s.filterChip, activeStage === stage && s.filterChipActive]}>
              <View style={[s.stageDot, { backgroundColor: stageColors[stage as keyof typeof stageColors] }]} />
              <Text style={[s.filterText, activeStage === stage && s.filterTextActive]}>{stageLabels[stage as keyof typeof stageLabels]}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Deals List */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filteredDeals.map((deal: any) => (
            <TouchableOpacity
              key={deal.id}
              style={s.dealCard}
              onPress={() =>
                router.push({
                  pathname: '/modal',
                  params: {
                    title: deal.brand,
                    message: `${deal.amount} · ${deal.stage}\n${deal.probability}% likely to close\nExpected ${deal.expectedDate}`,
                    icon: 'trending-up',
                    accent: palette.primary,
                  },
                })
              }>
              <View style={s.dealHeader}>
                <View style={s.brandRow}>
                  <View style={[s.brandAvatar, { backgroundColor: alpha(palette.primary, 0.1) }]}><Text style={s.brandAvatarText}>{deal.brand.charAt(0)}</Text></View>
                  <Text style={s.brandName}>{deal.brand}</Text>
                </View>
                <Text style={s.dealAmount}>{deal.amount}</Text>
              </View>
              <View style={s.dealFooter}>
                <StatusBadge
                  label={stageLabels[deal.stage as keyof typeof stageLabels]?.toUpperCase() || deal.stage.toUpperCase()}
                  variant={
                    deal.stage === 'closed_won' ? 'success' :
                    deal.stage === 'negotiating' ? 'warning' :
                    deal.stage === 'closed_lost' ? 'danger' :
                    deal.stage === 'proposal' ? 'info' :
                    'neutral'
                  }
                />
                <View style={s.probRow}>
                  <Ionicons name="analytics-outline" size={12} color={palette.textGhost} />
                  <Text style={s.probText}>{deal.probability}% Win Rate</Text>
                </View>
                <Text style={s.dateText}>Est: {deal.expectedDate}</Text>
              </View>
              {/* Progress Bar */}
              <View style={s.probBarBg}>
                <View style={[s.probBarFill, { width: `${deal.probability}%`, backgroundColor: deal.probability > 75 ? palette.mint : deal.probability > 40 ? palette.amber : palette.danger }]} />
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  summaryCard: { marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border },
  summaryRow: { flexDirection: 'row', alignItems: 'center' },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryLabel: { fontSize: 11, color: palette.textDim, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 },
  summaryValue: { fontSize: 24, fontWeight: '800', color: palette.text },
  summaryDivider: { width: 1, height: 40, backgroundColor: palette.border },
  filterChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, marginRight: spacing.sm },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  stageDot: { width: 8, height: 8, borderRadius: 4 },
  dealCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  dealHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  brandAvatar: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  brandAvatarText: { fontSize: 14, fontWeight: '800', color: palette.primary },
  brandName: { fontSize: 15, fontWeight: '700', color: palette.text },
  dealAmount: { fontSize: 16, fontWeight: '800', color: palette.mint },
  dealFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  stageBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm },
  stageBadgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  probRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  probText: { fontSize: 11, color: palette.textDim, fontWeight: '600' },
  dateText: { fontSize: 11, color: palette.textGhost },
  probBarBg: { height: 4, backgroundColor: palette.surfaceHigh, borderRadius: 2, overflow: 'hidden' },
  probBarFill: { height: 4, borderRadius: 2 },
});

/**
 * Gated: this screen renders invented figures. See `lib/features.ts`.
 */

export default function DealTrackerScreen() {
  return (
    <FeatureGate feature="dealTracker">
      <DealTrackerScreenContent />
    </FeatureGate>
  );
}
