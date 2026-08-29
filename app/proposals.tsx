import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { money } from '@/lib/money';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { EmptyState } from '@/components/EmptyState';
import { StatusBadge } from '@/components/StatusBadge';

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
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ campaign: '', brand: '', amount: '₹0', deliverables: '', deadline: '' });

  const DUMMY_DATA: Proposal[] = [
    { id: '1', campaign: 'Summer Activewear Launch', brand: 'Nike', creator: 'You', amount: money(150000), status: 'sent', date: '2026-08-15', deliverables: '2 Instagram Reels, 1 Story', deadline: '2026-08-30' },
    { id: '2', campaign: 'Q4 Fitness Challenge', brand: 'GymShark', creator: 'You', amount: money(220000), status: 'negotiating', date: '2026-08-14', deliverables: '3 TikToks, 2 IG Posts', deadline: '2026-09-15' },
    { id: '3', campaign: 'Protein Powder Review', brand: 'Optimum Nutrition', creator: 'You', amount: money(75000), status: 'accepted', date: '2026-08-10', deliverables: '1 YouTube Integration', deadline: '2026-08-25' },
  ];

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getProposals();
          setProposals(res.proposals?.length ? res.proposals : DUMMY_DATA);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load proposals', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const updateStatus = (id: string, status: Proposal['status']) => {
    setProposals(prev => prev.map(p => p.id === id ? { ...p, status } : p));
    showToast('success', 'Updated', `Proposal marked as ${status}`);
  };

  const handleCreate = () => {
    if (!form.campaign || !form.brand) return showToast('error', 'Error', 'Campaign and brand are required');
    const newProposal: Proposal = {
      id: Date.now().toString(),
      campaign: form.campaign,
      brand: form.brand,
      creator: 'You',
      amount: form.amount,
      status: 'sent',
      date: new Date().toISOString().split('T')[0],
      deliverables: form.deliverables,
      deadline: form.deadline
    };
    setProposals([newProposal, ...proposals]);
    setShowModal(false);
    setForm({ campaign: '', brand: '', amount: '₹0', deliverables: '', deadline: '' });
    showToast('success', 'Sent', 'Proposal submitted successfully');
  };

  const filtered = filter === 'all' ? proposals : proposals.filter(p => p.status === filter);
  const sent = proposals.filter(p => p.status === 'sent').length;
  const accepted = proposals.filter(p => p.status === 'accepted').length;
  const negotiating = proposals.filter(p => p.status === 'negotiating').length;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Proposals</Text>
        <PressableScale onPress={() => setShowModal(true)} style={s.backBtn}>
          <Ionicons name="add" size={22} color={palette.text} />
        </PressableScale>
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
              <PressableScale key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && { backgroundColor: alpha(cfg.color, 0.15), borderColor: cfg.color }]}>
                <Text style={[s.filterText, filter === f && { color: cfg.color }]}>{cfg.label}</Text>
              </PressableScale>
            );
          })}
        </ScrollView>

        {/* Proposals */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.map(proposal => {
            const cfg = statusConfig[proposal.status];
            return (
              <PressableScale
                key={proposal.id}
                style={s.proposalCard}
                scale={false}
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
                  <StatusBadge
                    label={cfg.label}
                    variant={
                      proposal.status === 'accepted' ? 'success' :
                      proposal.status === 'negotiating' ? 'warning' :
                      proposal.status === 'declined' ? 'danger' :
                      'neutral'
                    }
                  />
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
                    <PressableScale onPress={() => updateStatus(proposal.id, 'negotiating')} style={[s.actionBtn, { backgroundColor: alpha(palette.primary, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.primary }]}>Edit</Text>
                    </PressableScale>
                    <PressableScale onPress={() => updateStatus(proposal.id, 'declined')} style={[s.actionBtn, { backgroundColor: alpha(palette.danger, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.danger }]}>Withdraw</Text>
                    </PressableScale>
                  </View>
                )}
                {proposal.status === 'negotiating' && (
                  <View style={s.actionRow}>
                    <PressableScale onPress={() => updateStatus(proposal.id, 'accepted')} style={[s.actionBtn, { flex: 1, backgroundColor: alpha(palette.mint, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.mint }]}>Accept Counter</Text>
                    </PressableScale>
                    <PressableScale onPress={() => updateStatus(proposal.id, 'sent')} style={[s.actionBtn, { backgroundColor: alpha(palette.amber, 0.12) }]}>
                      <Text style={[s.actionBtnText, { color: palette.amber }]}>Counter</Text>
                    </PressableScale>
                  </View>
                )}
              </PressableScale>
            );
          })}
          {filtered.length === 0 && (
            <EmptyState
              icon="paper-plane-outline"
              title="No Proposals Yet"
              subtitle="Browse campaigns and submit proposals to start earning."
              actionLabel="Browse Campaigns"
              onAction={() => router.push('/campaign-marketplace')}
            />
          )}
        </View>
      </ScrollView>

      {/* Create Proposal Modal */}
      <Modal visible={showModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>New Proposal</Text>
              <PressableScale onPress={() => setShowModal(false)}><Ionicons name="close" size={24} color={palette.text} /></PressableScale>
            </View>
            <View style={{ gap: spacing.md }}>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Campaign Name</Text>
                <TextInput style={s.input} value={form.campaign} onChangeText={t => setForm({...form, campaign: t})} placeholder="Summer Launch" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Brand Name</Text>
                <TextInput style={s.input} value={form.brand} onChangeText={t => setForm({...form, brand: t})} placeholder="e.g. Nike" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Amount</Text>
                <TextInput style={s.input} value={form.amount} onChangeText={t => setForm({...form, amount: t})} placeholder="₹1,50,000" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Deliverables</Text>
                <TextInput style={s.input} value={form.deliverables} onChangeText={t => setForm({...form, deliverables: t})} placeholder="2 Reels, 1 Story" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Deadline</Text>
                <TextInput style={s.input} value={form.deadline} onChangeText={t => setForm({...form, deadline: t})} placeholder="YYYY-MM-DD" placeholderTextColor={palette.textGhost} />
              </View>
            </View>
            <View style={s.modalFooter}>
              <PressableScale style={s.saveBtn} onPress={handleCreate}>
                <Text style={s.saveBtnText}>Submit Proposal</Text>
              </PressableScale>
            </View>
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
  statValue: { fontSize: 20, fontWeight: '800' },
  statLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  filterChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  proposalCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  proposalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  proposalCampaign: { fontSize: 15, fontWeight: '700', color: palette.text },
  proposalBrand: { fontSize: 12, color: palette.textDim, marginTop: 3 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.pill },
  statusText: { fontSize: 10, fontWeight: '700' },
  proposalDetails: { marginTop: spacing.md, gap: spacing.sm },
  proposalDetail: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  proposalDetailText: { fontSize: 12, color: palette.textMuted },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  actionBtn: { flex: 1, paddingVertical: spacing.sm, borderRadius: radius.md, alignItems: 'center' },
  actionBtnText: { fontSize: 12, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: palette.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  modalTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  inputGroup: { gap: spacing.xs },
  inputLabel: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase' },
  input: { backgroundColor: palette.surfaceRaised, borderRadius: radius.md, padding: spacing.md, color: palette.text, borderWidth: 1, borderColor: palette.border },
  modalFooter: { marginTop: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  saveBtn: { backgroundColor: palette.primary, padding: spacing.md, borderRadius: radius.md, alignItems: 'center' },
  saveBtnText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
});

export default function ProposalsScreen() {
  return (
          <ProposalsScreenContent />
  );
}
