import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';
import { palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * Review the other side of a finished deal.
 *
 * The screen checks eligibility before offering the form, because the server
 * requires proof the deal actually happened — the campaign completed and money
 * was released between these two people. Showing the form first and failing on
 * submit would be a worse way to say the same thing.
 *
 * There is no "who are you reviewing" field: the server derives that from the
 * settled deal, so nobody can review someone they never worked with.
 */
const FACTORS = [
  { key: 'quality', label: 'Quality of work' },
  { key: 'communication', label: 'Communication' },
  { key: 'timeliness', label: 'Timeliness' },
  { key: 'professionalism', label: 'Professionalism' },
] as const;

export default function LeaveReviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { campaignId, title } = useLocalSearchParams<{ campaignId?: string; title?: string }>();

  const [eligible, setEligible] = useState<{ canReview: boolean; reason?: string } | null>(null);
  const [rating, setRating] = useState(0);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    if (!campaignId) { setEligible({ canReview: false, reason: 'This campaign is missing an id.' }); return; }
    try {
      setEligible(await api.reviewEligibility(campaignId));
    } catch (err) {
      setEligible({ canReview: false, reason: err instanceof Error ? err.message : 'Could not check.' });
    }
  }, [campaignId]);

  useEffect(() => { check(); }, [check]);

  const submit = async () => {
    if (rating < 1) { showToast('error', 'Pick a rating', 'One to five stars.'); return; }
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await api.createReview(campaignId!, { rating, comment: comment.trim() || undefined, ...scores });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Review posted', 'Thanks — this is what makes the marketplace work.');
      router.back();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'Could not post it', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (!eligible) {
    return <View style={[s.container, s.centre]}><Loading color={palette.primary} /></View>;
  }

  if (!eligible.canReview) {
    return (
      <View style={[s.container, s.centre, { padding: 32 }]}>
        <ScreenTitle hidden>Leave a review</ScreenTitle>
        <Ionicons name="lock-closed-outline" size={30} color={palette.textDim} />
        <Text style={s.blockedTitle}>Not available</Text>
        <Text style={s.blockedBody}>{eligible.reason}</Text>
        <Text style={s.blockedNote}>
          Reviews need a completed campaign with money actually released, so a rating always stands
          for a real deal.
        </Text>
        <PressableScale onPress={() => router.back()} style={s.ghostBtn}>
          <Text style={s.ghostBtnText}>Go back</Text>
        </PressableScale>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenTitle hidden>Leave a review</ScreenTitle>
      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32 }}>
        <Text style={s.title}>How did it go?</Text>
        {!!title && <Text style={s.subtitle}>{title}</Text>}

        <View style={s.stars}>
          {[1, 2, 3, 4, 5].map((n) => (
            <PressableScale key={n} onPress={() => { setRating(n); Haptics.selectionAsync(); }} hitSlop={6} accessibilityLabel={`${n} stars`}>
              <Ionicons name={n <= rating ? 'star' : 'star-outline'} size={38} color={n <= rating ? palette.amber : palette.textGhost} />
            </PressableScale>
          ))}
        </View>

        <Text style={s.sectionTitle}>Break it down (optional)</Text>
        {FACTORS.map((f) => (
          <View key={f.key} style={s.factorRow}>
            <Text style={s.factorLabel}>{f.label}</Text>
            <View style={s.miniStars}>
              {[1, 2, 3, 4, 5].map((n) => (
                <PressableScale key={n} onPress={() => { setScores((p) => ({ ...p, [f.key]: n })); Haptics.selectionAsync(); }} hitSlop={4}>
                  <Ionicons name={n <= (scores[f.key] ?? 0) ? 'star' : 'star-outline'} size={18} color={n <= (scores[f.key] ?? 0) ? palette.amber : palette.textGhost} />
                </PressableScale>
              ))}
            </View>
          </View>
        ))}

        <TextInput
          value={comment}
          onChangeText={setComment}
          placeholder="What should the next brand or creator know?"
          placeholderTextColor={palette.textGhost}
          multiline
          style={s.comment}
          accessibilityLabel="Your review"
        />

        <PressableScale style={[s.btn, busy && s.btnDisabled]} disabled={busy} onPress={submit}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Post review</Text>}
        </PressableScale>
        <Text style={s.footnote}>You can review this deal once, and they can reply once.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  title: { color: palette.text, fontSize: 26, fontWeight: '800' },
  subtitle: { color: palette.textDim, fontSize: 14, marginTop: spacing.xs },
  stars: { flexDirection: 'row', gap: 10, justifyContent: 'center', marginVertical: 28 },
  sectionTitle: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, marginBottom: 10 },
  factorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 },
  factorLabel: { color: palette.text, fontSize: 15 },
  miniStars: { flexDirection: 'row', gap: spacing.xs },
  comment: { marginTop: 18, padding: 14, minHeight: 110, borderRadius: radius.md, backgroundColor: palette.surface, color: palette.text, fontSize: 14, textAlignVertical: 'top' },
  btn: { marginTop: spacing.xl, paddingVertical: 15, borderRadius: radius.md, backgroundColor: palette.primary, alignItems: 'center' },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
  footnote: { color: palette.textGhost, fontSize: 12, textAlign: 'center', marginTop: spacing.md },
  blockedTitle: { color: palette.text, fontSize: 19, fontWeight: '700', marginTop: spacing.md },
  blockedBody: { color: palette.textMuted, fontSize: 14, textAlign: 'center', marginTop: 6, lineHeight: 21 },
  blockedNote: { color: palette.textGhost, fontSize: 12, textAlign: 'center', marginTop: 10, lineHeight: 18 },
  ghostBtn: { marginTop: 18, paddingVertical: 10, paddingHorizontal: 18 },
  ghostBtnText: { color: palette.primary, fontSize: 15, fontWeight: '600' },
});
