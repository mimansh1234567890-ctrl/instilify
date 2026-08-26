import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { api, DeliverableVersion } from '@/lib/api';
import { shortDate } from '@/lib/dates';

/**
 * Every version of the work, and what was said about each one.
 *
 * The deliverable used to be a single column, so resubmitting after a revision
 * destroyed what came before — the revision counter survived and the evidence
 * did not. That is precisely what a dispute needs to look at, and what a
 * creator needs in order to show they delivered the first time.
 *
 * The brand's verdict is stored beside the version it was about, so "what was
 * said about version 2" has an answer even after version 3 exists.
 */
const VERDICT: Record<DeliverableVersion['status'], { label: string; colour: string; icon: any }> = {
  SUBMITTED: { label: 'Awaiting review', colour: palette.textDim, icon: 'time-outline' },
  APPROVED: { label: 'Approved', colour: palette.mint, icon: 'checkmark-circle' },
  REVISION_REQUESTED: { label: 'Changes requested', colour: palette.amber, icon: 'arrow-undo' },
};

export default function DeliverableHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { milestoneId, title } = useLocalSearchParams<{ milestoneId?: string; title?: string }>();

  const [versions, setVersions] = useState<DeliverableVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!milestoneId) { setError('This milestone is missing an id.'); setLoading(false); return; }
    try {
      setVersions(await api.getDeliverables(milestoneId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the submissions.');
    } finally {
      setLoading(false);
    }
  }, [milestoneId]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return <View style={[s.container, s.centre]}><ActivityIndicator color={palette.primary} /></View>;
  }

  return (
    <View style={s.container}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle} numberOfLines={1}>{title || 'Submissions'}</Text>
        <View style={s.iconBtn} />
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 24 }}>
        {error ? (
          <Text style={s.errorText}>{error}</Text>
        ) : versions.length === 0 ? (
          <Text style={s.empty}>Nothing has been submitted for this milestone yet.</Text>
        ) : (
          versions.map((v) => {
            const verdict = VERDICT[v.status];
            return (
              <View key={v.id} style={s.card}>
                <View style={s.cardHead}>
                  <Text style={s.version}>Version {v.version}</Text>
                  <View style={[s.badge, { backgroundColor: alpha(verdict.colour, 0.12) }]}>
                    <Ionicons name={verdict.icon} size={13} color={verdict.colour} />
                    <Text style={[s.badgeText, { color: verdict.colour }]}>{verdict.label}</Text>
                  </View>
                </View>

                <Text style={s.meta}>
                  {v.submittedBy?.name ?? 'Creator'} · {new Date(v.createdAt).toLocaleString()}
                </Text>

                <PressableScale style={s.link} onPress={() => Linking.openURL(v.url)} accessibilityRole="link">
                  <Ionicons name="link-outline" size={15} color={palette.primary} />
                  <Text style={s.linkText} numberOfLines={1}>{v.url}</Text>
                </PressableScale>

                {!!v.reviewComments && (
                  <View style={s.feedback}>
                    <Text style={s.feedbackLabel}>What the brand said</Text>
                    <Text style={s.feedbackText}>{v.reviewComments}</Text>
                    {!!v.reviewedAt && (
                      <Text style={s.feedbackDate}>{shortDate(v.reviewedAt)}</Text>
                    )}
                  </View>
                )}
              </View>
            );
          })
        )}
        {versions.length > 1 && (
          <Text style={s.footnote}>
            Earlier versions are kept, not replaced — so a dispute can see exactly what was
            delivered at each stage.
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  errorText: { color: palette.textMuted, fontSize: 15 },
  empty: { color: palette.textGhost, fontSize: 14 },

  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, marginBottom: spacing.md },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  version: { color: palette.text, fontSize: 16, fontWeight: '700' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: spacing.xs, paddingHorizontal: 9, borderRadius: radius.pill },
  badgeText: { fontSize: 11, fontWeight: '700' },
  meta: { color: palette.textDim, fontSize: 12, marginTop: spacing.xs },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  linkText: { flex: 1, color: palette.primary, fontSize: 13 },
  feedback: { marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: palette.fill },
  feedbackLabel: { color: palette.textDim, fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  feedbackText: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
  feedbackDate: { color: palette.textGhost, fontSize: 11, marginTop: spacing.xs },
  footnote: { color: palette.textGhost, fontSize: 12, lineHeight: 18, marginTop: spacing.lg, textAlign: 'center' },
});
