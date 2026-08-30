import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { moneyShort, parseMoney, toMinor } from '@/lib/money';
import { useRole } from '@/lib/useRole';
import { ScreenTitle } from '@/components/ScreenTitle';

const PITCH_MIN = 40;
const PITCH_MAX = 600;

/**
 * The creator's way into a campaign.
 *
 * This is the first step of the whole value chain — apply, get accepted, work
 * gets escrowed, milestone releases, payout. Until now the marketplace's
 * "Apply Now" button called notReady(), so the chain had no entry point at all.
 */
export default function CampaignApplyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { canApply } = useRole();

  const params = useLocalSearchParams<{ id?: string; title?: string; brand?: string; budget?: string }>();
  const campaignId = params.id ?? '';
  const title = params.title ?? 'this campaign';
  const brand = params.brand ?? '';

  const [pitch, setPitch] = useState('');
  const [rate, setRate] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rateValue = parseMoney(rate);

  const submit = async () => {
    const text = pitch.trim();

    if (text.length < PITCH_MIN) {
      setError(`Write at least ${PITCH_MIN} characters — brands skip one-line pitches.`);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (rate && rateValue <= 0) {
      setError('That rate does not look like an amount.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (!campaignId) {
      setError('This campaign is missing an id — go back and open it again.');
      return;
    }

    setError(null);
    setSending(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      // Rate is optional: sending 0 would read as "I'll work for nothing".
      // `proposedRate` is BigInt paise on the server; the field collects
      // rupees, so an unconverted number quoted a hundredth of the real ask.
      await api.applyCampaign(campaignId, text, rateValue > 0 ? toMinor(rateValue) : undefined);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Application sent', `${brand || 'The brand'} will see it in their inbox`);
      router.back();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(err instanceof Error ? err.message : 'Could not send your application. Try again.');
    } finally {
      setSending(false);
    }
  };

  // Brands get a 403 from this endpoint, so say so rather than letting them try.
  if (!canApply) {
    return (
      <View style={[s.container, s.centre, { paddingTop: insets.top }]}>
        <View style={s.blockedIcon}>
          <Ionicons name="briefcase-outline" size={30} color={palette.amber} />
        </View>
        <Text style={s.blockedTitle}>Applying is for creator accounts</Text>
        <Text style={s.blockedBody}>
          You are signed in as a brand. Brands post campaigns and review applications — creators apply to them.
        </Text>
        <PressableScale style={s.blockedBtn} onPress={() => router.back()}>
          <Text style={s.blockedBtnText}>Go back</Text>
        </PressableScale>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale
          onPress={() => router.back()}
          style={s.iconBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Apply</ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 30 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={s.campaignCard}>
          <Text style={s.campaignLabel}>Applying to</Text>
          <Text style={s.campaignTitle}>{title}</Text>
          {!!brand && <Text style={s.campaignBrand}>{brand}</Text>}
          {!!params.budget && (
            <View style={s.budgetChip}>
              <Ionicons name="wallet-outline" size={13} color={palette.mint} />
              <Text style={s.budgetText}>{params.budget}</Text>
            </View>
          )}
        </View>

        <View style={s.labelRow}>
          <Text style={s.label}>Your pitch</Text>
          <Text style={[s.counter, pitch.length > PITCH_MAX && { color: palette.danger }]}>
            {pitch.length}/{PITCH_MAX}
          </Text>
        </View>
        <View style={s.inputWrap}>
          <TextInput
            value={pitch}
            onChangeText={(v) => {
              setPitch(v.slice(0, PITCH_MAX));
              if (error) setError(null);
            }}
            placeholder="What would you make for this brand, and why you? Mention relevant work and your audience."
            placeholderTextColor={palette.textGhost}
            multiline
            editable={!sending}
            style={[s.input, { minHeight: 150, textAlignVertical: 'top' }]}
          />
        </View>

        <Text style={s.label}>Your rate (optional)</Text>
        <View style={s.inputWrap}>
          <TextInput
            value={rate}
            onChangeText={(v) => {
              setRate(v);
              if (error) setError(null);
            }}
            placeholder="25000"
            placeholderTextColor={palette.textGhost}
            keyboardType="numeric"
            editable={!sending}
            style={s.input}
          />
        </View>
        <Text style={s.hint}>
          {rateValue > 0
            ? `You'll quote ${moneyShort(rateValue)}. Leave blank to accept the brand's budget.`
            : "Leave blank to accept the brand's budget."}
        </Text>

        {!!error && (
          <View style={s.errorRow}>
            <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
            <Text style={s.errorText}>{error}</Text>
          </View>
        )}

        <PressableScale onPress={submit} disabled={sending} style={{ marginTop: spacing.xxl }} accessibilityLabel="Send application">
          <LinearGradient
            colors={gradients.primary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[s.submitBtn, sending && { opacity: 0.7 }]}>
            {sending ? (
              <ActivityIndicator color={palette.onPrimary} />
            ) : (
              <>
                <Ionicons name="paper-plane-outline" size={18} color={palette.onPrimary} />
                <Text style={s.submitText}>Send Application</Text>
              </>
            )}
          </LinearGradient>
        </PressableScale>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 34 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  iconBtn: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', color: palette.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },

  campaignCard: {
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: palette.border,
    marginBottom: 22,
  },
  campaignLabel: { color: palette.textFaint, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  campaignTitle: { color: palette.text, fontSize: 17, fontWeight: '700', letterSpacing: -0.2, marginTop: 6 },
  campaignBrand: { color: palette.textFaint, fontSize: 13, marginTop: 3 },
  budgetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: alpha(palette.mint, 0.1),
    borderRadius: radius.sm,
    paddingHorizontal: 9,
    paddingVertical: spacing.xs,
    marginTop: spacing.md,
  },
  budgetText: { color: palette.mint, fontSize: 12, fontWeight: '700' },

  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  label: { color: palette.textFaint, fontSize: 12.5, fontWeight: '700', marginBottom: spacing.sm, letterSpacing: 0.2 },
  counter: { color: palette.textGhost, fontSize: 11.5, fontWeight: '600' },
  inputWrap: {
    backgroundColor: palette.fill,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: palette.border,
    marginBottom: spacing.sm,
  },
  input: { color: palette.text, fontSize: 15, paddingVertical: 14 },
  hint: { color: palette.textGhost, fontSize: 12, marginBottom: 6, lineHeight: 17 },

  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: alpha(palette.danger, 0.08),
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginTop: 14,
  },
  errorText: { color: palette.danger, fontSize: 12.5, flex: 1, lineHeight: 17 },

  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.lg,
    paddingVertical: spacing.lg,
    minHeight: 54,
  },
  submitText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },

  blockedIcon: {
    width: 68,
    height: 68,
    borderRadius: radius.xxl,
    backgroundColor: alpha(palette.amber, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  blockedTitle: { color: palette.text, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  blockedBody: { color: palette.textFaint, fontSize: 14, textAlign: 'center', lineHeight: 21, marginTop: 10 },
  blockedBtn: {
    marginTop: spacing.xxl,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 38,
  },
  blockedBtnText: { color: palette.text, fontSize: 15, fontWeight: '700' },
});
