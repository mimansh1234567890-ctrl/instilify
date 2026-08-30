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
import { ScreenTitle } from '@/components/ScreenTitle';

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
  /** Whether the caller proposed it: they may withdraw, the other side answers. */
  mine?: boolean;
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

  const load = React.useCallback(async () => {
      try {
        setLoading(true);
        const res = await api.getProposals();
        /*
         * Whatever came back, including nothing.
         *
         * This read `res.proposals?.length ? res.proposals : DUMMY_DATA`, and
         * the endpoint returned an empty list until it was wired to real
         * offers — so what a user saw was three invented deals with Nike and
         * GymShark on them. The "No Proposals Yet" state below has been here
         * the whole time and could never be reached.
         */
        setProposals(res.proposals ?? []);
      } catch (e: any) {
        Toast.show({ type: 'error', text1: 'Could not load your offers', text2: e.message });
      } finally {
        setLoading(false);
      }
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      load();
    }, [load]),
  );

  /**
   * Answers an offer, on the server.
   *
   * This was `setProposals(...)` plus a success toast — the status changed on
   * screen, nothing was sent, and a reload put it back. Creating one was the
   * same: an id from `Date.now()`, pushed into local state, "Proposal submitted
   * successfully".
   *
   * The three endpoints have always existed, and so have the client methods.
   */
  const [busyId, setBusyId] = useState<string | null>(null);

  const respond = async (id: string, action: 'accept' | 'reject' | 'withdraw') => {
    setBusyId(id);
    try {
      if (action === 'accept') await api.acceptOffer(id);
      else if (action === 'reject') await api.rejectOffer(id);
      else await api.withdrawOffer(id);
      showToast(
        'success',
        action === 'accept' ? 'Accepted' : action === 'reject' ? 'Declined' : 'Withdrawn',
        action === 'accept' ? 'The agreed price is set on the deal.' : 'The other side has been told.',
      );
      await load();
    } catch (e: any) {
      showToast('error', 'Could not update', e.message ?? 'Try again.');
    } finally {
      setBusyId(null);
    }
  };


  const filtered = filter === 'all' ? proposals : proposals.filter(p => p.status === filter);
  const sent = proposals.filter(p => p.status === 'sent').length;
  const accepted = proposals.filter(p => p.status === 'accepted').length;
  const negotiating = proposals.filter(p => p.status === 'negotiating').length;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        {/* "Offers", because that is the object. The product had two words
            for one thing — this screen said Proposals, everything else said
            Offer, and the API, the database and the state machine all say
            Offer. The route keeps its old path; a route is not a word a person
            reads. */}
        <ScreenTitle style={s.headerTitle}>Offers</ScreenTitle>
        {/* The header held a "+" that opened a form asking for a campaign and a
            brand as free text. An offer belongs to an application and carries an
            amount, so that form could not create one — and did not: it pushed a
            row into local state and said "Proposal submitted successfully". An
            offer is made from the application it belongs to. */}
        <View style={s.backBtn} />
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

        {/* Offers */}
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

                {/* Actions
                      The four here were Edit, Withdraw, Accept Counter and
                      Counter, all calling a local `updateStatus`. Two of them
                      map onto endpoints that exist; the other two would create
                      a counter-offer, which needs an application and an amount
                      this screen does not have. They are gone rather than
                      pretending. */}
                  {proposal.status === 'sent' && (
                    <View style={s.actionRow}>
                      {proposal.mine ? (
                        <PressableScale
                          onPress={() => respond(proposal.id, 'withdraw')}
                          disabled={busyId === proposal.id}
                          accessibilityRole="button"
                          accessibilityLabel="Withdraw this offer"
                          style={[s.actionBtn, { backgroundColor: alpha(palette.danger, 0.12) }]}>
                          <Text style={[s.actionBtnText, { color: palette.danger }]}>Withdraw</Text>
                        </PressableScale>
                      ) : (
                        <>
                          <PressableScale
                            onPress={() => respond(proposal.id, 'accept')}
                            disabled={busyId === proposal.id}
                            accessibilityRole="button"
                            accessibilityLabel="Accept this offer"
                            style={[s.actionBtn, { backgroundColor: alpha(palette.mint, 0.12) }]}>
                            <Text style={[s.actionBtnText, { color: palette.mint }]}>Accept</Text>
                          </PressableScale>
                          <PressableScale
                            onPress={() => respond(proposal.id, 'reject')}
                            disabled={busyId === proposal.id}
                            accessibilityRole="button"
                            accessibilityLabel="Decline this offer"
                            style={[s.actionBtn, { backgroundColor: alpha(palette.danger, 0.12) }]}>
                            <Text style={[s.actionBtnText, { color: palette.danger }]}>Decline</Text>
                          </PressableScale>
                        </>
                      )}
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
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  statCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  statValue: { fontSize: 20, fontWeight: '800' },
  statLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  filterChip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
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
  actionBtn: { minHeight: 44, justifyContent: 'center', flex: 1, paddingVertical: spacing.sm, borderRadius: radius.md, alignItems: 'center' },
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
