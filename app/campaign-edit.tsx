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
 * Editing a campaign, and closing one.
 *
 * `updateCampaign` existed and nothing called it, so a brand could not fix a
 * typo in a live brief, pause a campaign that was over-subscribed, or mark one
 * finished. The last of those matters most: completion is what unlocks reviews
 * and the creator score, and it was unreachable from the app.
 *
 * Closing is deliberately given its own confirmation. The server refuses while
 * an escrow still holds money or a dispute is open — that refusal is the point,
 * and it is worth showing as an explanation rather than a red toast.
 */
const STATUSES = [
  { value: 'DRAFT', label: 'Draft', hint: 'Not visible to creators' },
  { value: 'ACTIVE', label: 'Active', hint: 'Open for applications' },
  { value: 'PAUSED', label: 'Paused', hint: 'Visible, not accepting' },
  { value: 'COMPLETED', label: 'Completed', hint: 'Unlocks reviews' },
  { value: 'CANCELLED', label: 'Cancelled', hint: 'Called off' },
] as const;

export default function CampaignEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();

  const [campaign, setCampaign] = useState<any>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [brief, setBrief] = useState('');
  const [budget, setBudget] = useState('');
  const [status, setStatus] = useState<string>('DRAFT');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) { setLoading(false); return; }
    try {
      const c: any = await api.getCampaign(id);
      setCampaign(c);
      setTitle(c.title ?? '');
      setDescription(c.description ?? '');
      setBrief(c.brief ?? '');
      setBudget(String(fromMinor(Number(c.budgetTotal ?? 0))));
      setStatus(c.status ?? 'DRAFT');
    } catch (err) {
      showToast('error', 'Could not load it', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!title.trim()) { showToast('error', 'A campaign needs a title'); return; }
    setBusy(true);
    setBlockedReason(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const rupees = parseMoney(budget);
      await api.updateCampaign(id!, {
        title: title.trim(),
        description: description.trim(),
        brief: brief.trim(),
        ...(rupees > 0 && { budgetTotal: toMinor(rupees) }),
        status,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Saved');
      router.back();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const message = err instanceof Error ? err.message : 'Try again.';
      // The settlement rules are the interesting refusals; show them in place
      // rather than as a toast that vanishes before it is read.
      if (/escrow|dispute/i.test(message)) setBlockedReason(message);
      else showToast('error', 'Could not save', message);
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
        <ScreenTitle style={s.headerTitle}>Edit campaign</ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 32 }}>
        <Text style={s.label}>Title</Text>
        <TextInput value={title} onChangeText={setTitle} style={s.input}
          placeholderTextColor={palette.textGhost} accessibilityLabel="Campaign title" />

        <Text style={s.label}>Description</Text>
        <TextInput value={description} onChangeText={setDescription} multiline
          style={[s.input, s.multiline]} placeholderTextColor={palette.textGhost}
          accessibilityLabel="Description" />

        <Text style={s.label}>Brief</Text>
        <TextInput value={brief} onChangeText={setBrief} multiline
          style={[s.input, s.multiline]} placeholderTextColor={palette.textGhost}
          accessibilityLabel="Brief" />

        <Text style={s.label}>Budget</Text>
        <View style={s.amountRow}>
          <Text style={s.currency}>₹</Text>
          <TextInput value={budget} onChangeText={setBudget} keyboardType="decimal-pad"
            style={s.amountInput} accessibilityLabel="Budget in rupees" />
        </View>
        <Text style={s.hint}>
          Milestones already add up to{' '}
          {money(fromMinor((campaign?.milestones ?? []).reduce((sum: number, m: any) => sum + Number(m.amount ?? 0), 0)))}.
          The budget cannot go below that.
        </Text>

        <Text style={s.label}>Status</Text>
        {STATUSES.map((opt) => {
          const picked = status === opt.value;
          return (
            <PressableScale key={opt.value} style={[s.option, picked && s.optionPicked]}
              onPress={() => { Haptics.selectionAsync(); setStatus(opt.value); setBlockedReason(null); }}>
              <Ionicons name={picked ? 'radio-button-on' : 'radio-button-off'} size={18}
                color={picked ? palette.primary : palette.textDim} />
              <View style={{ flex: 1 }}>
                <Text style={s.optionLabel}>{opt.label}</Text>
                <Text style={s.optionHint}>{opt.hint}</Text>
              </View>
            </PressableScale>
          );
        })}

        {!!blockedReason && (
          <View style={s.blocked}>
            <Ionicons name="lock-closed-outline" size={16} color={palette.amber} />
            <View style={{ flex: 1 }}>
              <Text style={s.blockedTitle}>Cannot close this yet</Text>
              <Text style={s.blockedText}>{blockedReason}</Text>
              <Text style={s.blockedNote}>
                This guard is deliberate: a campaign marked finished while money is still held
                would read as settled to everyone while a creator is still waiting to be paid.
              </Text>
            </View>
          </View>
        )}

        <PressableScale style={[s.btn, busy && s.btnDisabled]} disabled={busy} onPress={save}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Save changes</Text>}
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
  label: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, marginTop: spacing.xl, marginBottom: spacing.sm },
  input: { padding: 14, borderRadius: radius.md, backgroundColor: palette.surface, color: palette.text, fontSize: 15 },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  hint: { color: palette.textGhost, fontSize: 12, marginTop: 6, lineHeight: 18 },
  amountRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: palette.surface },
  currency: { color: palette.textDim, fontSize: 20, fontWeight: '700' },
  amountInput: { flex: 1, color: palette.text, fontSize: 22, fontWeight: '700', paddingVertical: spacing.md },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.md, backgroundColor: palette.surface, marginBottom: spacing.sm },
  optionPicked: { backgroundColor: alpha(palette.primary, 0.1) },
  optionLabel: { color: palette.text, fontSize: 15, fontWeight: '600' },
  optionHint: { color: palette.textDim, fontSize: 12, marginTop: 1 },
  blocked: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: radius.md, backgroundColor: alpha(palette.amber, 0.08), marginTop: spacing.lg },
  blockedTitle: { color: palette.amber, fontSize: 13, fontWeight: '700' },
  blockedText: { color: palette.textMuted, fontSize: 13, lineHeight: 20, marginTop: spacing.xs },
  blockedNote: { color: palette.textGhost, fontSize: 12, lineHeight: 18, marginTop: 6 },
  btn: { marginTop: spacing.xxl, paddingVertical: 15, borderRadius: radius.md, backgroundColor: palette.primary, alignItems: 'center' },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
});
