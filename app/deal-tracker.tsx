import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { LoadFailed } from '@/components/LoadFailed';
import { EmptyState } from '@/components/EmptyState';
import { api } from '@/lib/api';
import { shortDate, dayKey } from '@/lib/dates';
import { money, parseMoney, toMinor, fromMinor, moneyShort } from '@/lib/money';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { StatusBadge } from '@/components/StatusBadge';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

type Deal = { id: string; brand: string; amount: string; stage: 'lead' | 'negotiation' | 'contract' | 'active' | 'closed'; probability: number; expectedDate: string; };

function DealTrackerScreenContent() {
  const router = useRouter();
  /**
   * The stages the server actually stores.
   *
   * `CrmDeal.stage` defaults to "prospect" and documents prospect, proposal,
   * negotiation, won and lost. This screen listed lead / negotiation /
   * contract / active / closed and compared elsewhere against 'closed_won',
   * 'negotiating' and 'proposal' — so three of five filters could never match
   * a row, and the badge fell through to a default on almost everything.
   */
  const stages = ['prospect', 'proposal', 'negotiation', 'won', 'lost'];
  const stageLabels: Record<string, string> = {
    prospect: 'Prospect', proposal: 'Proposal', negotiation: 'Negotiating', won: 'Won', lost: 'Lost',
  };
  const stageColors: Record<string, string> = {
    prospect: palette.textMuted, proposal: palette.primaryLight, negotiation: palette.amber,
    won: palette.mint, lost: palette.danger,
  };
  const stageOf = (d: any) => String(d?.stage ?? 'prospect').toLowerCase();
  /** Decided, either way — so there is nothing left to forecast about it. */
  const isClosed = (d: any) => ['won', 'lost'].includes(stageOf(d));

  const [activeStage, setActiveStage] = useState<string>('all');
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = React.useState(false);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<any>({
    id: 'new', title: '', value: '0', stage: 'prospect', probability: '50', closeDate: ''
  });

  const openForm = (deal?: any) => {
    if (deal) {
      setForm({
        id: deal.id,
        title: deal.title || '',
        value: fromMinor(Number(deal.value || 0)).toString(),
        stage: stageOf(deal),
        probability: (deal.probability || 0).toString(),
        /* `toISOString()` answers in UTC, so a deal closing at 2am IST loaded as
           the previous day — and line 80 writes the form value straight back,
           which moved the date one day earlier on every edit. */
        closeDate: deal.closeDate ? dayKey(new Date(deal.closeDate)) : ''
      });
    } else {
      setForm({ id: 'new', title: '', value: '', stage: 'prospect', probability: '50', closeDate: '' });
    }
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.title) return showToast('error', 'Error', 'Title is required');
    try {
      setSaving(true);
      const payload = {
        title: form.title,
        value: Math.floor(Number(form.value) * 100),
        stage: form.stage,
        probability: Number(form.probability),
        closeDate: form.closeDate ? new Date(form.closeDate).toISOString() : null,
        contactId: 'clk3j8f1h0000j8l' // placeholder for required field
      };

      if (form.id === 'new') {
        const res = await api.createDeal(payload);
        setDeals([res, ...deals]);
        showToast('success', 'Created', 'Deal created');
      } else {
        const res = await api.updateDeal(form.id, payload);
        setDeals(deals.map(d => d.id === form.id ? { ...d, ...res } : d));
        showToast('success', 'Updated', 'Deal updated');
      }
      setShowModal(false);
    } catch (e: any) {
      showToast('error', 'Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  const load = React.useCallback(async () => {
        try {
          setLoading(true);
          setFailed(false);
          const res = await api.getDeals();
          setDeals(res.deals || []);
        } catch (e: any) {
          setFailed(true);
          Toast.show({ type: 'error', text1: 'Failed to load deals', text2: e.message });
        } finally {
          setLoading(false);
        }
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      load();
    }, [load])
  );

  const filteredDeals = activeStage === 'all' ? deals : deals.filter((d: any) => stageOf(d) === activeStage);

  /* `value` is BigInt paise, like every other amount on this platform. The
     totals here parsed `curr.amount.replace(/\D/g, '')` — there is no
     `amount` on a deal, so the screen threw on the first one that existed. */
  const rupees = (d: any) => fromMinor(Number(d?.value ?? 0));
  const open = deals.filter((d: any) => !isClosed(d));
  const totalPipeline = open.reduce((acc: number, d: any) => acc + rupees(d), 0);
  const weightedPipeline = open.reduce(
    (acc: number, d: any) => acc + (rupees(d) * (Number(d?.probability ?? 0) / 100)),
    0,
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Deal Tracker</ScreenTitle>
        <PressableScale onPress={() => openForm()} style={s.backBtn} accessibilityLabel="New deal"><Ionicons name="add" size={20} color={palette.text} /></PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Pipeline Summary */}
        {/* Hidden on failure with the list it summarises: ₹0 pipeline over a
            request that never answered is the same lie in smaller type. */}
        {!failed && (
        <View style={s.summaryCard}>
          <View style={s.summaryRow}>
            <View style={s.summaryItem}>
              <Text style={s.summaryLabel}>Total Pipeline</Text>
              <Text style={s.summaryValue}>{moneyShort(totalPipeline)}</Text>
            </View>
            <View style={s.summaryDivider} />
            <View style={s.summaryItem}>
              <Text style={s.summaryLabel}>Weighted</Text>
              <Text style={[s.summaryValue, { color: palette.primary }]}>{moneyShort(Math.round(weightedPipeline))}</Text>
            </View>
          </View>
        </View>
        )}

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          <PressableScale onPress={() => setActiveStage('all')} style={[s.filterChip, activeStage === 'all' && s.filterChipActive]}>
            <Text style={[s.filterText, activeStage === 'all' && s.filterTextActive]}>All Deals</Text>
          </PressableScale>
          {stages.map(stage => (
            <PressableScale key={stage} onPress={() => setActiveStage(stage)} style={[s.filterChip, activeStage === stage && s.filterChipActive]}>
              <View style={[s.stageDot, { backgroundColor: stageColors[stage as keyof typeof stageColors] }]} />
              <Text style={[s.filterText, activeStage === stage && s.filterTextActive]}>{stageLabels[stage as keyof typeof stageLabels]}</Text>
            </PressableScale>
          ))}
        </ScrollView>

        {/* Deals List */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {failed && <LoadFailed what="your deals" onRetry={load} />}
          {!failed && filteredDeals.length === 0 && (
            <EmptyState
              icon="briefcase-outline"
              title="No deals yet"
              subtitle="Deals you track show up here with their value and stage."
            />
          )}
          {filteredDeals.map((deal: any) => (
            <PressableScale
              key={deal.id}
              style={s.dealCard}
              onPress={() => openForm(deal)}>
              <View style={s.dealHeader}>
                <View style={s.brandRow}>
                  <View style={[s.brandAvatar, { backgroundColor: alpha(palette.primary, 0.1) }]}><Text style={s.brandAvatarText}>{(deal.title ?? '?').charAt(0).toUpperCase()}</Text></View>
                  <Text style={s.brandName} numberOfLines={1}>{deal.title}</Text>
                </View>
                <Text style={s.dealAmount}>{moneyShort(rupees(deal))}</Text>
              </View>
              <View style={s.dealFooter}>
                <StatusBadge
                  label={(stageLabels[stageOf(deal)] ?? stageOf(deal)).toUpperCase()}
                  variant={
                    stageOf(deal) === 'won' ? 'success' :
                    stageOf(deal) === 'negotiation' ? 'warning' :
                    stageOf(deal) === 'lost' ? 'danger' :
                    stageOf(deal) === 'proposal' ? 'info' :
                    'neutral'
                  }
                />
                {/* Not shown once the deal is decided.
                    `probability` is an estimate somebody typed while the deal
                    was open, and nothing rewrites it on close — so a deal
                    marked LOST carried "80% Win Rate" and one marked WON
                    carried "60%", each card contradicting its own badge.
                    Writing 0% or 100% instead would be inventing a figure
                    nobody entered; a decided deal simply has no forecast. */}
                {!isClosed(deal) && (
                  <View style={s.probRow}>
                    <Ionicons name="analytics-outline" size={12} color={palette.textGhost} />
                    <Text style={s.probText}>{deal.probability ?? 0}% Win Rate</Text>
                  </View>
                )}
                <Text style={s.dateText}>
                  {deal.closeDate
                    ? `Est: ${shortDate(deal.closeDate)}`
                    : 'No close date'}
                </Text>
              </View>
              {/* The same figure drawn, so it goes for the same reason. It also
                  read backwards: the bar is coloured by probability band, so
                  the LOST deal's stale 80% painted it mint while an open
                  proposal at 40% painted red — green for lost, red for
                  healthy. */}
              {!isClosed(deal) && (
                <View style={s.probBarBg}>
                  <View
                    style={[
                      s.probBarFill,
                      {
                        width: `${deal.probability ?? 0}%`,
                        backgroundColor:
                          (deal.probability ?? 0) > 75 ? palette.mint
                          : (deal.probability ?? 0) > 40 ? palette.amber
                          : palette.danger,
                      },
                    ]}
                  />
                </View>
              )}
            </PressableScale>
          ))}
        </View>
      </ScrollView>

      <Modal visible={showModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{form.id === 'new' ? 'New Deal' : 'Edit Deal'}</Text>
              <PressableScale onPress={() => setShowModal(false)} accessibilityLabel="Close"><Ionicons name="close" size={24} color={palette.text} /></PressableScale>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: spacing.md }}>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Title *</Text>
                <TextInput style={s.input} value={form.title} onChangeText={(t) => setForm({...form, title: t})} placeholder="Q4 Campaign" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Value (₹)</Text>
                <TextInput style={s.input} value={form.value} onChangeText={(t) => setForm({...form, value: t})} placeholder="50000" keyboardType="numeric" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Stage</Text>
                <View style={s.stageSelector}>
                  {stages.map((st) => (
                    <PressableScale key={st} onPress={() => setForm({...form, stage: st})} style={[s.stageBtn, form.stage === st && s.stageBtnActive]}>
                      <Text style={[s.stageText, form.stage === st && s.stageTextActive]}>{stageLabels[st]}</Text>
                    </PressableScale>
                  ))}
                </View>
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Probability (%)</Text>
                <TextInput style={s.input} value={form.probability} onChangeText={(t) => setForm({...form, probability: t})} placeholder="50" keyboardType="numeric" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Expected Close Date</Text>
                <TextInput style={s.input} value={form.closeDate} onChangeText={(t) => setForm({...form, closeDate: t})} placeholder="YYYY-MM-DD" placeholderTextColor={palette.textGhost} />
              </View>
            </ScrollView>
            <View style={s.modalFooter}>
              <PressableScale style={s.saveBtn} onPress={handleSave} disabled={saving}>
                <Text style={s.saveBtnText}>{saving ? 'Saving...' : 'Save Deal'}</Text>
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
  summaryCard: { marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border },
  summaryRow: { flexDirection: 'row', alignItems: 'center' },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryLabel: { fontSize: 11, color: palette.textDim, textTransform: 'uppercase', letterSpacing: 1, marginBottom: spacing.xs },
  summaryValue: { fontSize: 24, fontWeight: '800', color: palette.text },
  summaryDivider: { width: 1, height: 40, backgroundColor: palette.border },
  filterChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, marginRight: spacing.sm },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  stageDot: { width: 8, height: 8, borderRadius: 4 },
  dealCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  dealHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  brandAvatar: { width: 32, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  brandAvatarText: { fontSize: 14, fontWeight: '800', color: palette.primary },
  brandName: { fontSize: 15, fontWeight: '700', color: palette.text },
  dealAmount: { fontSize: 16, fontWeight: '800', color: palette.mint },
  dealFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  stageBadge: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm },
  stageBadgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  probRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  probText: { fontSize: 11, color: palette.textDim, fontWeight: '600' },
  dateText: { fontSize: 11, color: palette.textGhost },
  probBarBg: { height: 4, backgroundColor: palette.surfaceHigh, borderRadius: 2, overflow: 'hidden' },
  probBarFill: { height: 4, borderRadius: 2 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: palette.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, maxHeight: '90%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  modalTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  inputGroup: { gap: spacing.xs },
  inputLabel: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase' },
  input: { backgroundColor: palette.surfaceRaised, borderRadius: radius.md, padding: spacing.md, color: palette.text, borderWidth: 1, borderColor: palette.border },
  modalFooter: { marginTop: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  saveBtn: { backgroundColor: palette.primary, padding: spacing.md, borderRadius: radius.md, alignItems: 'center' },
  saveBtnText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
  stageSelector: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stageBtn: { backgroundColor: palette.surfaceRaised, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.pill, borderWidth: 1, borderColor: palette.border },
  stageBtnActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  stageText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  stageTextActive: { color: palette.primary },
});

export default function DealTrackerScreen() {
  return (
          <DealTrackerScreenContent />

  );
}
