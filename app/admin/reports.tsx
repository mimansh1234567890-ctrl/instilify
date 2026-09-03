import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Loading } from '@/components/Loading';
import { PressableScale } from '@/components/motion';
import { ReasonPrompt } from '@/components/ReasonPrompt';
import { ScreenHeader } from '@/components/ScreenHeader';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api, type ReportQueueEntry } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { useServerData } from '@/lib/useServerData';
import { useStaff } from '@/lib/useStaff';

/**
 * The report queue.
 *
 * Reports had nowhere to go: staff could already suspend an account, and
 * nothing could tell them an account needed suspending. This is the missing
 * half.
 *
 * Ordering is the server's, and the screen does not re-sort. Urgency there is
 * derived per request from the reason and from what has already been upheld
 * against the subject — sorting again here with a different rule would put a
 * second opinion in front of staff without saying so.
 */

const URGENCY_STYLE: Record<ReportQueueEntry['urgency'], { color: string; label: string }> = {
  urgent: { color: palette.danger, label: 'Urgent' },
  elevated: { color: palette.amber, label: 'Elevated' },
  normal: { color: palette.textDim, label: 'Queue' },
};

/** The reasons, in the words the reporter picked them by. */
const REASON_LABEL: Record<string, string> = {
  HARASSMENT: 'Harassment or abuse',
  OFF_PLATFORM_PAYMENT: 'Asked to pay off-platform',
  SCAM: 'Scam or fraud',
  IMPERSONATION: 'Impersonation',
  SPAM: 'Spam',
  INAPPROPRIATE_CONTENT: 'Inappropriate content',
  OTHER: 'Something else',
};

export default function AdminReportsScreen() {
  const { level } = useStaff();
  const canDecide = level === 'SUPER_ADMIN';

  const { data: rows, loaded, reload } = useServerData(
    () => api.opsReports(),
    [] as ReportQueueEntry[],
  );

  /** The report being decided, and which way. */
  const [deciding, setDeciding] = useState<
    { report: ReportQueueEntry; status: 'UPHELD' | 'DISMISSED' } | null
  >(null);
  const [submitting, setSubmitting] = useState(false);

  const decide = async (resolution: string) => {
    if (!deciding) return;
    setSubmitting(true);
    try {
      await api.opsDecideReport(deciding.report.id, deciding.status, resolution);
      setDeciding(null);
      showToast(
        'success',
        deciding.status === 'UPHELD' ? 'Upheld' : 'Dismissed',
        // Says what did not happen, because the two are easy to confuse and
        // only one of them stops the person.
        deciding.status === 'UPHELD'
          ? 'Recorded. Suspending the account is a separate action.'
          : 'Recorded. The reporter is not told the outcome.',
      );
      reload();
    } catch (err) {
      showToast('error', 'Could not record', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Reports" />

      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={!loaded} onRefresh={reload} tintColor={palette.textDim} />}
      >
        {!loaded && rows.length === 0 ? (
          <Loading color={palette.textDim} style={{ marginVertical: spacing.xl }} />
        ) : rows.length === 0 ? (
          <View style={s.empty}>
            <Ionicons name="shield-checkmark-outline" size={40} color={palette.textDim} />
            <Text style={s.emptyTitle}>Nothing waiting</Text>
            <Text style={s.emptyBody}>Open and in-review reports appear here, most urgent first.</Text>
          </View>
        ) : (
          rows.map((r) => {
            const urgency = URGENCY_STYLE[r.urgency];
            return (
              <View key={r.id} style={s.card}>
                <View style={s.cardHead}>
                  <View style={[s.badge, { backgroundColor: alpha(urgency.color, 0.15) }]}>
                    <Text style={[s.badgeText, { color: urgency.color }]}>{urgency.label}</Text>
                  </View>
                  <Text style={s.when}>{shortDate(r.createdAt)}</Text>
                </View>

                <Text style={s.reason}>{REASON_LABEL[r.reason] ?? r.reason}</Text>

                <Text style={s.parties}>
                  <Text style={s.partyName}>{r.subject.name}</Text>
                  {r.subject.handle ? ` @${r.subject.handle}` : ''}
                  {'  ·  reported by '}
                  <Text style={s.partyName}>{r.reporter.name}</Text>
                </Text>

                {/* Two facts that change the decision, stated rather than left
                    for staff to go and look up. */}
                <View style={s.flags}>
                  {r.priorUpheld > 0 ? (
                    <Text style={[s.flag, { color: palette.danger }]}>
                      {r.priorUpheld} report{r.priorUpheld === 1 ? '' : 's'} already upheld
                    </Text>
                  ) : null}
                  {r.subject.suspendedAt ? (
                    <Text style={[s.flag, { color: palette.amber }]}>Account already suspended</Text>
                  ) : null}
                  {r.status === 'REVIEWING' ? (
                    <Text style={[s.flag, { color: palette.textDim }]}>Picked up</Text>
                  ) : null}
                </View>

                <Text style={s.detail}>{r.detail}</Text>

                {canDecide ? (
                  <View style={s.actions}>
                    <PressableScale
                      onPress={() => setDeciding({ report: r, status: 'UPHELD' })}
                      style={[s.btn, s.uphold]}
                      accessibilityRole="button"
                      accessibilityLabel={`Uphold the report about ${r.subject.name}`}
                    >
                      <Text style={s.upholdText}>Uphold</Text>
                    </PressableScale>
                    <PressableScale
                      onPress={() => setDeciding({ report: r, status: 'DISMISSED' })}
                      style={[s.btn, s.dismiss]}
                      accessibilityRole="button"
                      accessibilityLabel={`Dismiss the report about ${r.subject.name}`}
                    >
                      <Text style={s.dismissText}>Dismiss</Text>
                    </PressableScale>
                  </View>
                ) : (
                  // Read-only rather than buttons that will 403. `useStaff` is
                  // not the boundary — the server is — but offering a control
                  // guaranteed to be refused wastes somebody's time.
                  <Text style={s.readOnly}>Deciding a report needs super-admin.</Text>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <ReasonPrompt
        visible={deciding !== null}
        title={deciding?.status === 'UPHELD' ? 'Uphold this report' : 'Dismiss this report'}
        description={
          deciding?.status === 'UPHELD'
            ? 'What did you find, and what did you do about it? This is read by whoever picks up the next report about the same person.'
            : 'Why is there nothing to act on? The reporter is not shown this.'
        }
        placeholder="What you found, and what you did"
        confirmLabel={deciding?.status === 'UPHELD' ? 'Uphold' : 'Dismiss'}
        destructive={deciding?.status === 'UPHELD'}
        submitting={submitting}
        onSubmit={decide}
        onCancel={() => setDeciding(null)}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  card: {
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 6,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm },
  badgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  when: { color: palette.textMuted, fontSize: 12 },
  reason: { color: palette.text, fontSize: 16, fontWeight: '700' },
  parties: { color: palette.textDim, fontSize: 13, lineHeight: 19 },
  partyName: { color: palette.text, fontWeight: '600' },
  flags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  flag: { fontSize: 12, fontWeight: '700' },
  detail: { color: palette.textDim, fontSize: 14, lineHeight: 20, marginTop: 2 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  btn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uphold: { backgroundColor: alpha(palette.danger, 0.18) },
  upholdText: { color: palette.danger, fontSize: 14, fontWeight: '700' },
  dismiss: { backgroundColor: palette.surface },
  dismissText: { color: palette.text, fontSize: 14, fontWeight: '700' },
  readOnly: { color: palette.textMuted, fontSize: 12, marginTop: 4 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: spacing.xl * 2 },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  emptyBody: { color: palette.textDim, fontSize: 13, textAlign: 'center', paddingHorizontal: spacing.xl },
});
