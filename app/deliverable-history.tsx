import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { api, DeliverableVersion } from '@/lib/api';
import { openExternal } from '@/lib/openExternal';
import { useAuth } from '@/lib/auth';
import { showToast } from '@/components/Toast';
import { setDeliverableFeatured, type FeaturableVersion } from '@/lib/dealActions';
import { shortDate } from '@/lib/dates';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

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

  const { user } = useAuth();
  const [versions, setVersions] = useState<FeaturableVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [featuring, setFeaturing] = useState<string | null>(null);

  /**
   * Putting a piece of finished work on the public profile.
   *
   * The portfolio reads approved deliverables marked `featuredOnProfile`, the
   * route that sets the flag has always existed, and nothing in the app called
   * it — so the flag could never become true and the portfolio was empty for
   * every creator, permanently. This is the missing half of that loop.
   *
   * The answer comes back from the server rather than being assumed, because
   * being marked is not the same as appearing: the public card also requires
   * the campaign to be complete.
   */
  const toggleFeatured = async (v: FeaturableVersion) => {
    setFeaturing(v.id);
    try {
      const saved = await setDeliverableFeatured(v.id, !v.featuredOnProfile);
      setVersions((rows) =>
        rows.map((r) =>
          r.id === v.id ? { ...r, featuredOnProfile: saved.featuredOnProfile } : r,
        ),
      );
      showToast(
        'success',
        saved.featuredOnProfile ? 'Added to your profile' : 'Removed from your profile',
        saved.featuredOnProfile
          ? 'It appears on your public card once the campaign is complete.'
          : 'It will no longer be shown to brands.',
      );
    } catch (err) {
      showToast('error', 'Could not save', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setFeaturing(null);
    }
  };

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
    return <View style={[s.container, s.centre]}><Loading color={palette.primary} /></View>;
  }

  return (
    <View style={s.container}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle} numberOfLines={1}>{title || 'Submissions'}</ScreenTitle>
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

                <PressableScale style={s.link} onPress={async () => {
              const r = await openExternal(v.url);
              if (!r.opened) showToast('info', 'Link not opened', r.reason);
            }} accessibilityRole="link" accessibilityLabel="Open this deliverable">
                  <Ionicons name="link-outline" size={15} color={palette.primary} />
                  <Text style={s.linkText} numberOfLines={1}>{v.url}</Text>
                </PressableScale>

                {/*
                  * Only the creator who submitted it, and only once the brand
                  * has approved it — those are the server's rules, and offering
                  * the control where they do not hold would be a button that
                  * always fails.
                  */}
                {v.status === 'APPROVED' && !!user && v.submittedBy?.id === user.id && (
                  <PressableScale
                    onPress={() => toggleFeatured(v)}
                    disabled={featuring === v.id}
                    accessibilityRole="button"
                    /* `accessibilityState` reaches native and stops there: react-native-web
                       emits nothing for it, so which of these was selected could only be
                       seen, never heard. Measured on the rendered page — aria-pressed,
                       aria-selected and aria-checked were all absent. `pressed` is the one
                       ARIA allows on a button. */
                    accessibilityState={{ checked: !!v.featuredOnProfile }}
                    {...(Platform.OS === 'web' ? { 'aria-pressed': !!v.featuredOnProfile } : null)}
                    accessibilityLabel={
                      v.featuredOnProfile ? 'Remove from your profile' : 'Show on your profile'
                    }
                    style={s.feature}>
                    {featuring === v.id ? (
                      <Loading size="small" color={palette.primary} />
                    ) : (
                      <Ionicons
                        name={v.featuredOnProfile ? 'star' : 'star-outline'}
                        size={16}
                        color={v.featuredOnProfile ? palette.amber : palette.textDim}
                      />
                    )}
                    <Text style={[s.featureText, v.featuredOnProfile && { color: palette.text }]}>
                      {v.featuredOnProfile ? 'On your profile' : 'Show on your profile'}
                    </Text>
                  </PressableScale>
                )}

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
  // 44pt, and deliberately quiet: featuring is an option here, not the point
  // of the screen, which is the record of what was delivered.
  feature: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
    marginTop: spacing.xs,
  },
  featureText: { fontSize: 14, fontWeight: '600', color: palette.textDim },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  linkText: { flex: 1, color: palette.primary, fontSize: 13 },
  feedback: { marginTop: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: palette.fill },
  feedbackLabel: { color: palette.textDim, fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  feedbackText: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
  feedbackDate: { color: palette.textGhost, fontSize: 11, marginTop: spacing.xs },
  footnote: { color: palette.textGhost, fontSize: 12, lineHeight: 18, marginTop: spacing.lg, textAlign: 'center' },
});
