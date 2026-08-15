import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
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

type Proposal = {
  id: string;
  campaign: string;
  brand: string;
  creator: string;
  amount: string;
  status: 'sent' | 'accepted' | 'declined' | 'negotiating' | 'expired';
  date: string;
  deliverables: string;
  deadline: string;
};

const PROPOSALS: Proposal[] = [
  { id: '1', campaign: 'Summer Fashion', brand: 'Nike', creator: 'Priya Sharma', amount: '₹50,000', status: 'accepted', date: '2026-08-05', deliverables: '3 Reels + 2 Stories', deadline: '2026-08-20' },
  { id: '2', campaign: 'Tech Review', brand: 'Samsung', creator: 'Rahul Tech', amount: '₹35,000', status: 'negotiating', date: '2026-08-04', deliverables: '1 YouTube Video', deadline: '2026-08-25' },
  { id: '3', campaign: 'Beauty Series', brand: "L'Oréal", creator: 'Aisha Beauty', amount: '₹25,000', status: 'sent', date: '2026-08-03', deliverables: '2 Reels + 1 Post', deadline: '2026-08-18' },
  { id: '4', campaign: 'Gaming Launch', brand: 'Riot Games', creator: 'Arjun Gamer', amount: '₹1,00,000', status: 'declined', date: '2026-07-28', deliverables: '2 YouTube Videos + 5 Shorts', deadline: '2026-08-30' },
  { id: '5', campaign: 'Food Campaign', brand: 'Swiggy', creator: 'Neha Foodie', amount: '₹20,000', status: 'expired', date: '2026-07-20', deliverables: '4 Reels', deadline: '2026-08-01' },
  { id: '6', campaign: 'Fitness Collab', brand: 'Adidas', creator: 'Vikram Fit', amount: '₹45,000', status: 'sent', date: '2026-08-06', deliverables: '2 Reels + 1 YouTube Short', deadline: '2026-08-22' },
];

const statusConfig: Record<string, { label: string; color: string; icon: string }> = {
  sent: { label: 'Sent', color: palette.blue, icon: 'paper-plane' },
  accepted: { label: 'Accepted', color: palette.mint, icon: 'checkmark-circle' },
  declined: { label: 'Declined', color: palette.danger, icon: 'close-circle' },
  negotiating: { label: 'Negotiating', color: palette.amber, icon: 'chatbubbles' },
  expired: { label: 'Expired', color: palette.textDim, icon: 'time' },
};

function ProposalsScreenContent() {
  const router = useRouter();
  const [filter, setFilter] = useState('all');

  const filtered = filter === 'all' ? PROPOSALS : PROPOSALS.filter(p => p.status === filter);
  const sent = PROPOSALS.filter(p => p.status === 'sent').length;
  const accepted = PROPOSALS.filter(p => p.status === 'accepted').length;
  const negotiating = PROPOSALS.filter(p => p.status === 'negotiating').length;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Proposals</Text>
        <TouchableOpacity onPress={() => notReady('Create')} style={s.backBtn}>
          <Ionicons name="add" size={22} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Stats */}
        <View style={s.statsRow}>
          {[
            { value: sent.toString(), label: 'Pending', color: palette.blue },
            { value: accepted.toString(), label: 'Accepted', color: palette.mint },
            { value: negotiating.toString(), label: 'Negotiating', color: palette.amber },
          ].map((stat, i) => (
            <View key={i} style={s.statCard}>
              <Text style={[s.statValue, { color: stat.color }]}>{stat.value}</Text>
              <Text style={s.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {['all', 'sent', 'accepted', 'negotiating', 'declined', 'expired'].map(f => {
            const cfg = f === 'all' ? { label: 'All', color: palette.primary } : statusConfig[f];
            return (
              <TouchableOpacity key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && { backgroundColor: alpha(cfg.color, 0.15), borderColor: cfg.color }]}>
                <Text style={[s.filterText, filter === f && { color: cfg.color }]}>{cfg.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Proposals */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.map(proposal => {
            const cfg = statusConfig[proposal.status];
            return (
              <TouchableOpacity
                key={proposal.id}
                style={s.proposalCard}
                activeOpacity={0.7}
                onPress={() =>
                  router.push({
                    pathname: '/modal',
                    params: {
                      title: proposal.campaign,
                      message: `${proposal.brand} → ${proposal.creator}\n${proposal.amount} · ${proposal.status}\n${proposal.deliverables}\nDue ${proposal.deadline}`,
                      icon: 'document-text',
                      accent: cfg.color,
                    },
                  })
                }>
                {/* Header */}
                <View style={s.proposalHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.proposalCampaign}>{proposal.campaign}</Text>
                    <Text style={s.proposalBrand}>{proposal.brand} → {proposal.creator}</Text>
                  </View>
                  <View style={[s.statusBadge, { backgroundColor: alpha(cfg.color, 0.12) }]}>
                    <Ionicons name={cfg.icon as any} size={12} color={cfg.color} />
                    <Text style={[s.statusText, { color: cfg.color }]}>{cfg.label}</Text>
                  </View>
                </View>

                {/* Details */}
                <View style={s.proposalDetails}>
                  <View style={s.proposalDetail}>
                    <Ionicons name="cash-outline" size={14} color={palette.textDim} />
                    <Text style={s.proposalDetailText}>{proposal.amount}</Text>
                  </View>
                  <View style={s.proposalDetail}>
                    <Ionicons name="layers-outline" size={14} color={palette.textDim} />
                    <Text style={s.proposalDetailText}>{proposal.deliverables}</Text>
                  </View>
                  <View style={s.proposalDetail}>
                    <Ionicons name="calendar-outline" size={14} color={palette.textDim} />
                    <Text style={s.proposalDetailText}>Due {proposal.deadline}</Text>
                  </View>
                </View>

                {/* Actions */}
                {proposal.status === 'sent' && (
                  <View style={s.actionRow}>
                    <TouchableOpacity onPress={() => notReady('Edit')} style={[s.actionBtn, { backgroundColor: alpha(palette.primary, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.primary }]}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => notReady('Withdraw', 'This is destructive and is not wired up yet — it will ask for confirmation once it is.')} style={[s.actionBtn, { backgroundColor: alpha(palette.danger, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.danger }]}>Withdraw</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {proposal.status === 'negotiating' && (
                  <View style={s.actionRow}>
                    <TouchableOpacity onPress={() => notReady('Accept Counter')} style={[s.actionBtn, { flex: 1, backgroundColor: alpha(palette.mint, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.mint }]}>Accept Counter</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => notReady('Counter')} style={[s.actionBtn, { backgroundColor: alpha(palette.amber, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.amber }]}>Counter</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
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
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  statCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  statValue: { fontSize: 20, fontWeight: '800' },
  statLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  filterChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  proposalCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  proposalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  proposalCampaign: { fontSize: 15, fontWeight: '700', color: palette.text },
  proposalBrand: { fontSize: 12, color: palette.textDim, marginTop: 3 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  statusText: { fontSize: 10, fontWeight: '700' },
  proposalDetails: { marginTop: spacing.md, gap: spacing.sm },
  proposalDetail: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  proposalDetailText: { fontSize: 12, color: palette.textMuted },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  actionBtn: { flex: 1, paddingVertical: 8, borderRadius: radius.md, alignItems: 'center' },
  actionBtnText: { fontSize: 12, fontWeight: '700' },
});

/**
 * Gated: this screen renders invented figures. See `lib/features.ts`.
 */
export default function ProposalsScreen() {
  return (
    <FeatureGate feature="mockProposals">
      <ProposalsScreenContent />
    </FeatureGate>
  );
}
