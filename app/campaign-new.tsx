import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BriefRules } from '@/components/BriefRules';
import { PressableScale } from '@/components/motion';
import { type CampaignStatus } from '@/constants/mockData';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { useCampaigns, type CampaignDeliverable } from '@/lib/campaigns';
import { api } from '@/lib/api';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';

/** `ContentPlatform` as the server spells it, labelled as a person reads it. */
const PLATFORMS = [
  { value: 'INSTAGRAM', label: 'Instagram' },
  { value: 'YOUTUBE', label: 'YouTube' },
  { value: 'TIKTOK', label: 'TikTok' },
  { value: 'TWITTER', label: 'X' },
  { value: 'LINKEDIN', label: 'LinkedIn' },
  { value: 'FACEBOOK', label: 'Facebook' },
];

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
    brief: '',
  });

  /**
   * The brief, which the campaign did not have.
   *
   * A campaign was a title, a budget and a slot count. A creator reading it had
   * no idea what they would be making, on which platform, or by when — so they
   * applied blind, the offer was a number attached to a slogan, and the
   * milestones were invented after the money had already moved. Every column
   * below has existed in the schema since it was written; nothing wrote them.
   */
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [deliverables, setDeliverables] = useState<CampaignDeliverable[]>([]);
  /* `dos` and `donts` have been columns on Campaign the whole time, and the
     DTO and service have accepted them — nothing collected them. So a brand
     could not write "mention the code in the first ten seconds", and every
     one of those arrived as a revision instead. */
  const [rules, setRules] = useState<{ dos: string[]; donts: string[] }>({ dos: [], donts: [] });
  const [templates, setTemplates] = useState<any[]>([]);
  const [templateId, setTemplateId] = useState<string | null>(null);

  useEffect(() => {
    // `GET /campaigns/brief-templates` shipped with five written briefs and had
    // no callers at all — a brand who cannot write a brief was left to invent
    // one, which is the gap the templates were built to close.
    api.getBriefTemplates()
      .then((t: any) => setTemplates(t as any[]))
      .catch(() => setTemplates([]));
  }, []);

  const applyTemplate = (t: any) => {
    Haptics.selectionAsync();
    setTemplateId(t.id);
    setForm((prev) => ({ ...prev, brief: t.brief }));
    setDeliverables(
      (t.milestones ?? []).map((m: any) => ({ format: m.title, quantity: 1, notes: m.description })),
    );
  };

  const addDeliverable = () =>
    setDeliverables((prev) => [...prev, { format: '', quantity: 1 }]);
  const setDeliverable = (i: number, patch: Partial<CampaignDeliverable>) =>
    setDeliverables((prev) => prev.map((d, n) => (n === i ? { ...d, ...patch } : d)));
  const removeDeliverable = (i: number) =>
    setDeliverables((prev) => prev.filter((_, n) => n !== i));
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
    await addCampaign({
      ...form,
      status,
      platforms: platforms.length ? platforms : undefined,
      // Blank rows are a half-typed thought, not a deliverable.
      deliverables: deliverables.filter((d) => d.format.trim()).length
        ? deliverables.filter((d) => d.format.trim())
        : undefined,
      // Omitted rather than sent empty: an empty array would wipe rules the
      // brand had already set when they save again.
      dos: rules.dos.length ? rules.dos : undefined,
      donts: rules.donts.length ? rules.donts : undefined,
    });
    showToast('success', 'Campaign created', `"${form.title}" is now ${status.toLowerCase()}`);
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
        <PressableScale
          onPress={() => router.back()}
          style={s.backBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>New Campaign</ScreenTitle>
        <View style={s.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 30 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {/* A brief a brand can start from.
            Five are written and served by GET /campaigns/brief-templates, and
            nothing had ever asked for them. */}
        {templates.length > 0 && (
          <Field label="Start from a brief">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
              {templates.map((t) => (
                <PressableScale
                  key={t.id}
                  onPress={() => applyTemplate(t)}
                  style={[s.chip, templateId === t.id && s.chipOn]}>
                  <Text style={[s.chipText, templateId === t.id && s.chipTextOn]}>{t.label}</Text>
                </PressableScale>
              ))}
            </ScrollView>
          </Field>
        )}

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
            placeholder="e.g. Acme Corp"
            placeholderTextColor={palette.textGhost}
            style={s.input}
          />
        </Field>

        <View style={s.row}>
          <View style={{ flex: 1 }}>
            {/* INR. The product is paise-denominated end to end and this said
                USD, which is the kind of label that ends in a hundredfold
                argument. */}
            <Field label="Budget (₹)">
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
        <Field label="What are you asking for?">
          <TextInput
            value={form.brief}
            onChangeText={set('brief')}
            placeholder={'One 30s reel on your own profile.\nSay the product name once.\nDo not compare us to a competitor.'}
            placeholderTextColor={palette.textGhost}
            multiline
            style={[s.input, { minHeight: 120, textAlignVertical: 'top' }]}
          />
        </Field>

        <Field label="Where does it go?">
          <View style={s.chipWrap}>
            {PLATFORMS.map((p) => {
              const on = platforms.includes(p.value);
              return (
                <PressableScale
                  key={p.value}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setPlatforms((prev) =>
                      on ? prev.filter((x) => x !== p.value) : [...prev, p.value],
                    );
                  }}
                  style={[s.chip, on && s.chipOn]}>
                  <Text style={[s.chipText, on && s.chipTextOn]}>{p.label}</Text>
                </PressableScale>
              );
            })}
          </View>
        </Field>

        {/* The list a milestone can be built from, and an offer can price. */}
        <Field label="What will they make?">
          {deliverables.map((d, i) => (
            <View key={i} style={s.delivRow}>
              <TextInput
                value={d.format}
                onChangeText={(v) => setDeliverable(i, { format: v })}
                placeholder="Instagram Reel"
                placeholderTextColor={palette.textGhost}
                style={[s.input, { flex: 1 }]}
              />
              <TextInput
                value={String(d.quantity)}
                onChangeText={(v) => setDeliverable(i, { quantity: Math.max(1, parseInt(v, 10) || 1) })}
                keyboardType="number-pad"
                style={[s.input, { width: 58, textAlign: 'center' }]}
              />
              <PressableScale onPress={() => removeDeliverable(i)} hitSlop={8} accessibilityLabel="Remove this deliverable">
                <Ionicons name="close-circle" size={20} color={palette.textDim} />
              </PressableScale>
            </View>
          ))}
          <PressableScale onPress={addDeliverable} style={s.addDeliv}>
            <Ionicons name="add" size={16} color={palette.primary} />
            <Text style={s.addDelivText}>Add a deliverable</Text>
          </PressableScale>
        </Field>

        <Field label="Do's and don'ts">
          <BriefRules dos={rules.dos} donts={rules.donts} onChange={setRules} />
        </Field>

        <View style={s.statusRow}>
          {STATUSES.map((st) => (
            <PressableScale
              key={st}
              onPress={() => setStatus(st)}
              style={[s.statusChip, status === st && s.statusChipActive]}>
              <Text style={[s.statusText, status === st && s.statusTextActive]}>{st}</Text>
            </PressableScale>
          ))}
        </View>

        {!!error && (
          <View style={s.errorRow}>
            <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
            <Text style={s.errorText}>{error}</Text>
          </View>
        )}

        <PressableScale onPress={submit} style={{ marginTop: spacing.xxl }}>
          <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.submitBtn}>
            <Ionicons name="rocket-outline" size={19} color={palette.onPrimary} />
            <Text style={s.submitText}>Create Campaign</Text>
          </LinearGradient>
        </PressableScale>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ marginBottom: spacing.lg }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.inputWrap}>{children}</View>
    </View>
  );
}

const s = StyleSheet.create({
  rebookBanner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm,
    marginHorizontal: spacing.lg, padding: spacing.md, borderRadius: radius.md,
    backgroundColor: alpha(palette.primary, 0.1),
  },
  rebookText: { flex: 1, color: palette.textMuted, fontSize: 12, lineHeight: 18 },
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', color: palette.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },

  label: { color: palette.textFaint, fontSize: 12.5, fontWeight: '700', marginBottom: spacing.sm, letterSpacing: 0.2 },
  inputWrap: {
    backgroundColor: palette.fill,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: palette.border,
  },
  input: { color: palette.text, fontSize: 15, paddingVertical: 14 },
  row: { flexDirection: 'row', gap: spacing.md },

  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingVertical: 9, paddingHorizontal: 14, borderRadius: radius.pill,
    backgroundColor: alpha(palette.textDim, 0.1),
  },
  chipOn: { backgroundColor: alpha(palette.primary, 0.18) },
  chipText: { color: palette.textDim, fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: palette.primary },
  delivRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  addDeliv: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.sm },
  addDelivText: { color: palette.primary, fontSize: 14, fontWeight: '600' },
  statusRow: { flexDirection: 'row', gap: 10 },
  statusChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.md,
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
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginTop: 18,
  },
  errorText: { color: palette.danger, fontSize: 12.5, flex: 1, lineHeight: 17 },

  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    paddingVertical: spacing.lg,
  },
  submitText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
});
