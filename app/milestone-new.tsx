import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet,
  Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { money, parseMoney, toMinor, fromMinor } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * A brand defines a piece of work and hands it to a creator.
 *
 * `addMilestone` and `assignMilestone` both existed and neither was reachable,
 * so the deal loop had no way to *create* the thing everything downstream
 * depends on: escrow releases against a milestone, disputes read its
 * deliverables, and the creator's score counts whether it was delivered on
 * time.
 *
 * Two server rules will refuse work here, and both are worth surfacing rather
 * than discovering as a red toast: milestones cannot exceed the campaign
 * budget in total, and a creator's assigned milestones cannot exceed the price
 * that creator agreed to.
 */
export default function NewMilestoneScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { campaignId } = useLocalSearchParams<{ campaignId?: string }>();

  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [creators, setCreators] = useState<any[]>([]);
  const [assignTo, setAssignTo] = useState<string | null>(null);
  const [budget, setBudget] = useState<{ total: number; allocated: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!campaignId) { setLoading(false); return; }
    try {
      const campaign: any = await api.getCampaign(campaignId);
      // Only creators actually on the campaign can be assigned work.
      setCreators((campaign.applications ?? []).filter((a: any) => a.status === 'ACCEPTED'));
      const allocated = (campaign.milestones ?? []).reduce(
        (sum: number, m: any) => sum + Number(m.amount ?? 0), 0,
      );
      setBudget({ total: Number(campaign.budgetTotal ?? 0), allocated });
    } catch {
      // Non-fatal: the form still works, the server still enforces the rules.
    } finally {
      setLoading(false);
    }
  }, [campaignId]);

  useEffect(() => { load(); }, [load]);

  const remaining = budget ? budget.total - budget.allocated : null;
  const rupees = parseMoney(amount);

  const create = async () => {
    if (!title.trim()) { showToast('error', 'Give it a title', 'The creator sees this.'); return; }
    if (rupees <= 0) { showToast('error', 'Enter an amount'); return; }

    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const created: any = await api.addMilestone(campaignId!, {
        title: title.trim(),
        amount: toMinor(rupees),
        ...(dueDate.trim() && { dueDate: dueDate.trim() }),
      });
      // Assigning is a second call, and a separate server rule: it checks this
      // creator's milestones against the price they agreed to.
      if (assignTo) await api.assignMilestone(created.id, assignTo);

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Milestone added', assignTo ? 'Assigned to the creator.' : 'Assign it when you are ready.');
      router.back();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'Could not add it', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <View style={[s.container, s.centre]}><Loading color={palette.primary} /></View>;
  }

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>New milestone</ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 32 }}>
        {remaining !== null && (
          <View style={s.budget}>
            <Text style={s.budgetLabel}>Unallocated budget</Text>
            <Text style={s.budgetValue}>{money(fromMinor(remaining))}</Text>
            <Text style={s.budgetHint}>Milestones cannot add up to more than the campaign budget.</Text>
          </View>
        )}

        <Text style={s.label}>What is the work?</Text>
        <TextInput
          value={title} onChangeText={setTitle}
          placeholder="One 30s reel, final cut"
          placeholderTextColor={palette.textGhost}
          style={s.input} accessibilityLabel="Milestone title"
        />

        <Text style={s.label}>What is it worth?</Text>
        <View style={s.amountRow}>
          <Text style={s.currency}>₹</Text>
          <TextInput
            value={amount} onChangeText={setAmount}
            placeholder="0" placeholderTextColor={palette.textGhost}
            keyboardType="decimal-pad" style={s.amountInput}
            accessibilityLabel="Milestone amount in rupees"
          />
        </View>
        <Text style={s.hint}>
          The creator receives this less the platform fee, which was taken when the escrow was funded.
        </Text>

        <Text style={s.label}>Due date (optional)</Text>
        <TextInput
          value={dueDate} onChangeText={setDueDate}
          placeholder="YYYY-MM-DD" placeholderTextColor={palette.textGhost}
          autoCapitalize="none" style={s.input} accessibilityLabel="Due date"
        />
        <Text style={s.hint}>Delivering by this date counts towards the creator&apos;s on-time record.</Text>

        <Text style={s.label}>Assign to</Text>
        {creators.length === 0 ? (
          <Text style={s.empty}>
            No creator has been accepted onto this campaign yet. You can add the milestone now and
            assign it later.
          </Text>
        ) : (
          creators.map((a) => {
            const picked = assignTo === a.creatorId;
            return (
              <PressableScale
                key={a.id}
                style={[s.creator, picked && s.creatorPicked]}
                onPress={() => { Haptics.selectionAsync(); setAssignTo(picked ? null : a.creatorId); }}>
                <Ionicons
                  name={picked ? 'radio-button-on' : 'radio-button-off'}
                  size={18}
                  color={picked ? palette.primary : palette.textDim}
                />
                <View style={{ flex: 1 }}>
                  <Text style={s.creatorName}>{a.creator?.name ?? 'Creator'}</Text>
                  {!!a.agreedAmount && (
                    <Text style={s.creatorMeta}>
                      Agreed at {money(fromMinor(Number(a.agreedAmount)))}
                    </Text>
                  )}
                </View>
              </PressableScale>
            );
          })
        )}

        <PressableScale style={[s.btn, busy && s.btnDisabled]} disabled={busy} onPress={create}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Add milestone</Text>}
        </PressableScale>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },

  budget: { padding: 14, borderRadius: 14, backgroundColor: alpha(palette.primary, 0.08), marginBottom: spacing.xl },
  budgetLabel: { color: palette.textDim, fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  budgetValue: { color: palette.text, fontSize: 22, fontWeight: '800', marginTop: 2 },
  budgetHint: { color: palette.textGhost, fontSize: 12, marginTop: spacing.xs },

  label: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, marginTop: spacing.xl, marginBottom: spacing.sm },
  input: { padding: 14, borderRadius: radius.md, backgroundColor: palette.surface, color: palette.text, fontSize: 15 },
  hint: { color: palette.textGhost, fontSize: 12, marginTop: 6, lineHeight: 18 },
  amountRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: palette.surface },
  currency: { color: palette.textDim, fontSize: 20, fontWeight: '700' },
  amountInput: { flex: 1, color: palette.text, fontSize: 24, fontWeight: '700', paddingVertical: spacing.md },

  empty: { color: palette.textGhost, fontSize: 13, lineHeight: 20 },
  creator: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.md, backgroundColor: palette.surface, marginBottom: spacing.sm },
  creatorPicked: { backgroundColor: alpha(palette.primary, 0.1) },
  creatorName: { color: palette.text, fontSize: 15, fontWeight: '600' },
  creatorMeta: { color: palette.textDim, fontSize: 12, marginTop: 2 },

  btn: { marginTop: 26, paddingVertical: 15, borderRadius: radius.md, backgroundColor: palette.primary, alignItems: 'center' },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
});
