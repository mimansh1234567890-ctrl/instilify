import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type CampaignStatus } from '@/constants/mockData';
import { alpha, gradients, palette } from '@/constants/theme';
import { useCampaigns } from '@/lib/campaigns';
import { showToast } from '@/components/Toast';

const STATUSES: CampaignStatus[] = ['Draft', 'Open', 'Active'];

export default function NewCampaignScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { addCampaign } = useCampaigns();

  /**
   * Prefilled when this came from "Book again".
   *
   * Rebooking used to open an empty form, so "same creator, same terms" meant
   * the brand typing everything out again from a sheet they had just closed —
   * which is exactly the friction that stops a second deal happening. The
   * previous price is carried in as a starting point and is fully editable;
   * nothing is reused without the brand seeing it.
   */
  const prefill = useLocalSearchParams<{
    rebookTitle?: string;
    rebookBudget?: string;
    rebookCreator?: string;
    rebookCreatorName?: string;
  }>();

  const [form, setForm] = useState({
    title: prefill.rebookTitle ? `${prefill.rebookTitle} (repeat)` : '',
    brand: '',
    budget: prefill.rebookBudget ?? '',
    slots: prefill.rebookCreator ? '1' : '',
  });
  const [status, setStatus] = useState<CampaignStatus>('Draft');
  const [error, setError] = useState<string | null>(null);

  const set = (key: keyof typeof form) => (v: string) => {
    setForm((prev) => ({ ...prev, [key]: v }));
    if (error) setError(null);
  };

  const submit = async () => {
    if (!form.title.trim()) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); return setError('Give the campaign a title.'); }
    if (!form.brand.trim()) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); return setError('Which brand is this campaign for?'); }

    const budget = Number(form.budget.replace(/[^0-9.]/g, ''));
    if (!budget || budget <= 0) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); return setError('Enter a budget greater than zero.'); }

    const slots = parseInt(form.slots, 10);
    if (!slots || slots <= 0) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); return setError('Enter how many creator slots you need.'); }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // addCampaign inserts optimistically, then reconciles with the server.
    // Awaiting it means the toast reflects what actually happened.
    await addCampaign({ ...form, status });
    showToast('success', 'Campaign created! 🚀', `"${form.title}" is now ${status.toLowerCase()}`);
    router.back();
  };

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {!!prefill.rebookCreatorName && (
        <View style={[s.rebookBanner, { marginTop: insets.top + 8 }]}>
          <Ionicons name="repeat" size={16} color={palette.primary} />
          <Text style={s.rebookText}>
            Booking {prefill.rebookCreatorName} again — their last price is filled in. Change
            anything you like; you will still agree it with them before funding.
          </Text>
        </View>
      )}
      <View style={[s.header, { paddingTop: prefill.rebookCreatorName ? 8 : insets.top + 10 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={s.backBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>New Campaign</Text>
        <View style={s.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 30 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <Field label="Campaign title">
          <TextInput
            value={form.title}
            onChangeText={set('title')}
            placeholder="Summer Vibes Collection"
            placeholderTextColor={palette.textGhost}
            style={s.input}
          />
        </Field>

        <Field label="Brand">
          <TextInput
            value={form.brand}
            onChangeText={set('brand')}
            placeholder="Nike"
            placeholderTextColor={palette.textGhost}
            style={s.input}
          />
        </Field>

        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Field label="Budget (USD)">
              <TextInput
                value={form.budget}
                onChangeText={set('budget')}
                placeholder="15000"
                placeholderTextColor={palette.textGhost}
                keyboardType="numeric"
                style={s.input}
              />
            </Field>
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Creator slots">
              <TextInput
                value={form.slots}
                onChangeText={set('slots')}
                placeholder="20"
                placeholderTextColor={palette.textGhost}
                keyboardType="number-pad"
                style={s.input}
              />
            </Field>
          </View>
        </View>

        <Text style={s.label}>Status</Text>
        <View style={s.statusRow}>
          {STATUSES.map((st) => (
            <TouchableOpacity
              key={st}
              onPress={() => setStatus(st)}
              style={[s.statusChip, status === st && s.statusChipActive]}
              activeOpacity={0.7}>
              <Text style={[s.statusText, status === st && s.statusTextActive]}>{st}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {error && (
          <View style={s.errorRow}>
            <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
            <Text style={s.errorText}>{error}</Text>
          </View>
        )}

        <TouchableOpacity onPress={submit} activeOpacity={0.85} style={{ marginTop: 24 }}>
          <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.submitBtn}>
            <Ionicons name="rocket-outline" size={19} color="#fff" />
            <Text style={s.submitText}>Create Campaign</Text>
          </LinearGradient>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.inputWrap}>{children}</View>
    </View>
  );
}

const s = StyleSheet.create({
  rebookBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    marginHorizontal: 16, padding: 12, borderRadius: 12,
    backgroundColor: alpha(palette.primary, 0.1),
  },
  rebookText: { flex: 1, color: palette.textMuted, fontSize: 12, lineHeight: 18 },
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  backBtn: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', color: palette.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },

  label: { color: palette.textFaint, fontSize: 12.5, fontWeight: '700', marginBottom: 8, letterSpacing: 0.2 },
  inputWrap: {
    backgroundColor: palette.fill,
    borderRadius: 16,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: palette.border,
  },
  input: { color: palette.text, fontSize: 15, paddingVertical: 14 },
  row: { flexDirection: 'row', gap: 12 },

  statusRow: { flexDirection: 'row', gap: 10 },
  statusChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: palette.fill,
    borderWidth: 1,
    borderColor: palette.border,
  },
  statusChipActive: { backgroundColor: alpha(palette.primary, 0.14), borderColor: alpha(palette.primary, 0.3) },
  statusText: { color: palette.textFaint, fontSize: 13.5, fontWeight: '600' },
  statusTextActive: { color: palette.primarySoft },

  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: alpha(palette.danger, 0.08),
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 18,
  },
  errorText: { color: palette.danger, fontSize: 12.5, flex: 1, lineHeight: 17 },

  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 16,
    paddingVertical: 16,
  },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
