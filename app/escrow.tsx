import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { moneyShort } from '../lib/money';

const { width } = Dimensions.get('window');

type EscrowItem = {
  id: string;
  campaign: string;
  brand: string;
  creator: string;
  amount: string;
  status: 'held' | 'released' | 'disputed' | 'refunded';
  milestone: string;
  date: string;
};

const ESCROWS: EscrowItem[] = [
  { id: '1', campaign: 'Summer Fashion', brand: 'Nike', creator: 'Priya Sharma', amount: '₹50,000', status: 'held', milestone: 'Content Delivery', date: '2026-08-08' },
  { id: '2', campaign: 'Tech Review', brand: 'Samsung', creator: 'Rahul Tech', amount: '₹35,000', status: 'held', milestone: 'First Draft', date: '2026-08-10' },
  { id: '3', campaign: 'Beauty Series', brand: "L'Oréal", creator: 'Aisha Beauty', amount: '₹25,000', status: 'released', milestone: 'Final Approval', date: '2026-08-01' },
  { id: '4', campaign: 'Gaming Launch', brand: 'Riot', creator: 'Arjun Gamer', amount: '₹1,00,000', status: 'held', milestone: 'Campaign Start', date: '2026-08-15' },
  { id: '5', campaign: 'Food Collab', brand: 'Swiggy', creator: 'Neha Foodie', amount: '₹20,000', status: 'disputed', milestone: 'Content Revision', date: '2026-07-28' },
  { id: '6', campaign: 'Fitness Campaign', brand: 'Adidas', creator: 'Vikram Fit', amount: '₹40,000', status: 'refunded', milestone: 'Cancelled', date: '2026-07-15' },
];

const statusConfig: Record<string, { label: string; color: string; icon: string }> = {
  held: { label: 'In Escrow', color: palette.amber, icon: 'lock-closed' },
  released: { label: 'Released', color: palette.mint, icon: 'checkmark-circle' },
  disputed: { label: 'Disputed', color: palette.danger, icon: 'warning' },
  refunded: { label: 'Refunded', color: palette.textDim, icon: 'arrow-undo' },
};

export default function EscrowScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState('all');

  const filtered = filter === 'all' ? ESCROWS : ESCROWS.filter(e => e.status === filter);

  const totalHeld = ESCROWS.filter(e => e.status === 'held').reduce((s, e) => s + parseInt(e.amount.replace(/[^0-9]/g, '')), 0);
  const totalReleased = ESCROWS.filter(e => e.status === 'released').reduce((s, e) => s + parseInt(e.amount.replace(/[^0-9]/g, '')), 0);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Escrow</Text>
        <TouchableOpacity onPress={() => router.push('/help-center')} style={s.backBtn}>
          <Ionicons name="help-circle-outline" size={20} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Info Banner */}
        <View style={s.infoBanner}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.infoBannerGrad}>
            <Ionicons name="shield-checkmark" size={22} color="#fff" />
            <View style={{ flex: 1 }}>
              <Text style={s.infoTitle}>Secure Escrow Protection</Text>
              <Text style={s.infoSub}>Funds are held safely until both parties approve deliverables</Text>
            </View>
          </LinearGradient>
        </View>

        {/* Summary */}
        <View style={s.summaryRow}>
          <View style={s.summaryCard}>
            <Ionicons name="lock-closed" size={18} color={palette.amber} />
            <Text style={[s.summaryValue, { color: palette.amber }]}>{moneyShort(totalHeld)}</Text>
            <Text style={s.summaryLabel}>In Escrow</Text>
          </View>
          <View style={s.summaryCard}>
            <Ionicons name="checkmark-circle" size={18} color={palette.mint} />
            <Text style={[s.summaryValue, { color: palette.mint }]}>{moneyShort(totalReleased)}</Text>
            <Text style={s.summaryLabel}>Released</Text>
          </View>
          <View style={s.summaryCard}>
            <Ionicons name="apps" size={18} color={palette.primary} />
            <Text style={[s.summaryValue, { color: palette.primary }]}>{ESCROWS.length}</Text>
            <Text style={s.summaryLabel}>Total</Text>
          </View>
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {['all', 'held', 'released', 'disputed', 'refunded'].map(f => {
            const cfg = f === 'all' ? { label: 'All', color: palette.primary } : statusConfig[f];
            return (
              <TouchableOpacity
                key={f}
                onPress={() => setFilter(f)}
                style={[s.filterChip, filter === f && { backgroundColor: alpha(cfg.color, 0.15), borderColor: cfg.color }]}
              >
                <Text style={[s.filterText, filter === f && { color: cfg.color }]}>
                  {cfg.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Escrow List */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.map(item => {
            const cfg = statusConfig[item.status];
            return (
              <TouchableOpacity
                key={item.id}
                style={s.escrowCard}
                activeOpacity={0.7}
                onPress={() =>
                  router.push({
                    pathname: '/modal',
                    params: {
                      title: item.campaign,
                      message: `${item.amount} held in escrow\nMilestone: ${item.milestone}\nStatus: ${item.status}`,
                      icon: 'lock-closed',
                      accent: cfg.color,
                    },
                  })
                }>
                <View style={s.escrowHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.escrowCampaign}>{item.campaign}</Text>
                    <Text style={s.escrowBrand}>{item.brand} → {item.creator}</Text>
                  </View>
                  <Text style={[s.escrowAmount, { color: cfg.color }]}>{item.amount}</Text>
                </View>
                <View style={s.escrowFooter}>
                  <View style={s.escrowMilestone}>
                    <Ionicons name="flag-outline" size={12} color={palette.textDim} />
                    <Text style={s.escrowMilestoneText}>{item.milestone}</Text>
                  </View>
                  <View style={[s.statusBadge, { backgroundColor: alpha(cfg.color, 0.12) }]}>
                    <Ionicons name={cfg.icon as any} size={12} color={cfg.color} />
                    <Text style={[s.statusText, { color: cfg.color }]}>{cfg.label}</Text>
                  </View>
                </View>
                {item.status === 'held' && (
                  <View style={s.actionRow}>
                    <TouchableOpacity onPress={() => notReady('Release')} style={[s.actionBtn, { backgroundColor: alpha(palette.mint, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.mint }]}>Release</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => notReady('Dispute', 'This is destructive and is not wired up yet — it will ask for confirmation once it is.')} style={[s.actionBtn, { backgroundColor: alpha(palette.danger, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.danger }]}>Dispute</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* How it works */}
        <Text style={s.sectionTitle}>How Escrow Works</Text>
        <View style={s.stepsCard}>
          {[
            { step: '1', title: 'Fund Escrow', desc: 'Brand deposits payment when campaign starts', icon: 'card' },
            { step: '2', title: 'Secure Hold', desc: 'Money is held in a trusted escrow account', icon: 'shield-checkmark' },
            { step: '3', title: 'Deliver Content', desc: 'Creator submits work for brand approval', icon: 'camera' },
            { step: '4', title: 'Release Payment', desc: 'Funds released after brand approves', icon: 'checkmark-done' },
          ].map((item, i) => (
            <View key={i} style={s.stepRow}>
              <View style={s.stepNum}>
                <Text style={s.stepNumText}>{item.step}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.stepTitle}>{item.title}</Text>
                <Text style={s.stepDesc}>{item.desc}</Text>
              </View>
              {i < 3 && <View style={s.stepLine} />}
            </View>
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
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  infoBanner: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  infoBannerGrad: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  infoTitle: { fontSize: 14, fontWeight: '700', color: '#fff' },
  infoSub: { fontSize: 11, color: 'rgba(255,255,255,0.7)', marginTop: 2 },
  summaryRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  summaryCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', gap: 4, borderWidth: 1, borderColor: palette.border },
  summaryValue: { fontSize: 18, fontWeight: '800' },
  summaryLabel: { fontSize: 10, color: palette.textDim },
  filterChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  escrowCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  escrowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  escrowCampaign: { fontSize: 14, fontWeight: '700', color: palette.text },
  escrowBrand: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  escrowAmount: { fontSize: 16, fontWeight: '800' },
  escrowFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.md },
  escrowMilestone: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  escrowMilestoneText: { fontSize: 11, color: palette.textDim },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  statusText: { fontSize: 10, fontWeight: '700' },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  actionBtn: { flex: 1, paddingVertical: 8, borderRadius: radius.md, alignItems: 'center' },
  actionBtnText: { fontSize: 12, fontWeight: '700' },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md },
  stepsCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.sm },
  stepNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: alpha(palette.primary, 0.15), alignItems: 'center', justifyContent: 'center' },
  stepNumText: { fontSize: 11, fontWeight: '800', color: palette.primary },
  stepTitle: { fontSize: 13, fontWeight: '700', color: palette.text },
  stepDesc: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  stepLine: { position: 'absolute', left: 11.5, top: 32, width: 1, height: 16, backgroundColor: palette.border },
});
