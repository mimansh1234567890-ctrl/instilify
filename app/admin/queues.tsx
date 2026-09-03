import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { ReasonPrompt } from '@/components/ReasonPrompt';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { fromMinor, money } from '@/lib/money';
import { useServerData } from '@/lib/useServerData';
import { useStaff } from '@/lib/useStaff';

/**
 * The four queues that mean somebody is waiting.
 *
 * Every action here re-runs work the platform already does — a refund the
 * provider never answered, a webhook we failed to process. None of them writes
 * a balance, because `/ops` offers no way to: corrections go through the same
 * services everyone else uses. A screen that implied otherwise would be
 * promising something the server refuses.
 *
 * Each one takes a reason because the server requires one. The question asked
 * six months later is never "what happened" — the audit row answers that.
 */

type Row = Record<string, unknown>;

/** Reads a field that different endpoints spell differently, without guessing. */
const pick = (r: Row, keys: string[]) => {
  for (const k of keys) if (r[k] != null) return r[k];
  return undefined;
};

const attemptsOf = (r: Row) => (r.attempts != null ? `${r.attempts} attempts` : null);

const amountOf = (r: Row) => {
  const v = pick(r, ['amount', 'amountMinor', 'creatorAmount']);
  return v == null ? null : money(fromMinor(Number(v)));
};

const whenOf = (r: Row) => {
  const v = pick(r, ['createdAt', 'requestedAt', 'fundedAt', 'lastAttemptAt', 'runAt']);
  return v ? shortDate(String(v)) : null;
};

export default function AdminQueues() {
  const { canOperate, canReplayWebhooks } = useStaff();
  const [pending, setPending] = useState<{ kind: 'refund' | 'webhook' | 'task'; id: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const refunds = useServerData(() => api.opsStuckRefunds() as Promise<Row[]>, [] as Row[]);
  const payouts = useServerData(() => api.opsStuckPayouts() as Promise<Row[]>, [] as Row[]);
  const webhooks = useServerData(() => api.opsFailedWebhooks() as Promise<Row[]>, [] as Row[]);
  const ageing = useServerData(() => api.opsAgeingEscrows() as Promise<Row[]>, [] as Row[]);
  const tasks = useServerData(() => api.opsDeadTasks() as Promise<Row[]>, [] as Row[]);

  const all = [refunds, payouts, webhooks, ageing, tasks];
  const reload = () => all.forEach((q) => q.reload());
  const loading = all.some((q) => q.source === 'loading');
  const anyFailed = all.some((q) => !q.loaded && q.source !== 'loading');

  const act = async (reason: string) => {
    if (!pending) return;
    setBusy(true);
    try {
      if (pending.kind === 'refund') await api.opsRetryRefund(pending.id, reason);
      else if (pending.kind === 'task') await api.opsRetryTask(pending.id, reason);
      else await api.opsReplayWebhook(pending.id, reason);
      showToast('success', 'Sent', 'The platform will report the outcome as it always does.');
      reload();
    } catch (e) {
      showToast('error', 'Not sent', e instanceof Error ? e.message : 'The server refused.');
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Queues" />
        <Loading label="Loading the operations queues" />
      </SafeAreaView>
    );
  }

  const section = (
    title: string,
    why: string,
    rows: Row[],
    loaded: boolean,
    action?: { label: string; allowed: boolean; kind: 'refund' | 'webhook' | 'task' },
  ) => (
    <View key={title}>
      <Text style={s.section}>{title}</Text>
      {!loaded ? (
        <View style={s.card}>
          <Text style={s.cardBody}>This queue did not load. That is not the same as it being empty.</Text>
        </View>
      ) : rows.length === 0 ? (
        <View style={s.empty}>
          <Ionicons name="checkmark-circle" size={16} color={palette.mint} />
          <Text style={s.emptyText}>Nothing here. {why}</Text>
        </View>
      ) : (
        rows.map((r, i) => {
          const id = String(pick(r, ['id', 'refundId', 'escrowId']) ?? i);
          const amount = amountOf(r);
          const when = whenOf(r);
          return (
            <View key={id} style={s.row}>
              <View style={s.rowText}>
                <Text style={s.rowLabel}>
                  {String(pick(r, ['status', 'event', 'state', 'kind']) ?? 'Unknown state')}
                  {amount ? ` · ${amount}` : ''}
                </Text>
                <Text style={s.rowHint} numberOfLines={2}>
                  {String(pick(r, ['reason', 'error', 'lastError', 'failureReason', 'campaignTitle']) ?? id)}
                  {attemptsOf(r) ? ` · ${attemptsOf(r)}` : ''}{when ? ` · ${when}` : ''}
                </Text>
              </View>
              {action ? (
                <PressableScale
                  style={[s.action, !action.allowed && s.actionOff]}
                  disabled={!action.allowed}
                  accessibilityRole="button"
                  accessibilityLabel={
                    action.allowed
                      ? `${action.label}. You will be asked why.`
                      : `${action.label} — your access level does not allow this`
                  }
                  onPress={() => setPending({ kind: action.kind, id })}>
                  <Text style={[s.actionText, !action.allowed && s.actionTextOff]}>{action.label}</Text>
                </PressableScale>
              ) : null}
            </View>
          );
        })
      )}
    </View>
  );

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Queues" />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {anyFailed ? (
          <View style={s.warn}>
            <Text style={s.warnText}>
              At least one queue did not load. An empty section below may mean nothing is stuck, or
              may mean the request failed — each one says which.
            </Text>
          </View>
        ) : null}

        {section(
          'Refunds stuck',
          'No refund is waiting on an answer from the provider.',
          refunds.data, refunds.loaded,
          { label: 'Retry', allowed: canOperate, kind: 'refund' },
        )}
        {section(
          'Payouts stuck',
          'No creator is waiting on money that has left escrow.',
          payouts.data, payouts.loaded,
        )}
        {section(
          'Webhooks failed',
          'Everything the provider told us was processed.',
          webhooks.data, webhooks.loaded,
          { label: 'Replay', allowed: canReplayWebhooks, kind: 'webhook' },
        )}
        {section(
          'Escrows ageing',
          'Nothing has been funded and left holding.',
          ageing.data, ageing.loaded,
        )}
        {/* The overview counts these and links here. It did so before this
            section existed, which made that count a link to nothing. */}
        {section(
          'Scheduled tasks dead',
          'Nothing was retried to exhaustion and given up on.',
          tasks.data, tasks.loaded,
          { label: 'Requeue', allowed: canOperate, kind: 'task' },
        )}

        <Text style={s.footnote}>
          Retrying a refund re-sends one the provider never answered. Replaying a webhook asks the
          platform to process an event again. Requeuing a job runs it from the start. All three are
          safe to repeat by construction, and none of them moves money by hand — there is no way to
          do that here, on purpose.
        </Text>
      </ScrollView>

      <ReasonPrompt
        visible={pending !== null}
        title={
          pending?.kind === 'refund'
            ? 'Retry this refund?'
            : pending?.kind === 'task'
              ? 'Requeue this job?'
              : 'Replay this webhook?'
        }
        description={
          pending?.kind === 'refund'
            ? 'The refund is re-sent to the provider. Recorded against your account with the reason you give.'
            : pending?.kind === 'task'
              ? 'The job runs again from the start. Handlers are idempotent by design, so a repeat is safe. Recorded with the reason you give.'
              : 'The event is processed again. Recorded against your account with the reason you give.'
        }
        placeholder="Why are you doing this?"
        confirmLabel={busy ? 'Sending…' : 'Send'}
        onSubmit={act}
        onCancel={() => setPending(null)}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.xs },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.lg, marginBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md,
         minHeight: 64, borderRadius: radius.md, backgroundColor: palette.surface, marginBottom: spacing.xs },
  rowText: { flex: 1 },
  rowLabel: { color: palette.text, fontSize: 14.5, fontWeight: '600' },
  rowHint: { color: palette.textMuted, fontSize: 12.5, marginTop: 2, lineHeight: 17 },
  action: { minHeight: 44, minWidth: 88, paddingHorizontal: spacing.md, borderRadius: radius.sm,
            alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(palette.primary, 0.14) },
  actionOff: { backgroundColor: palette.surfaceHigh },
  actionText: { color: palette.primary, fontWeight: '700', fontSize: 13.5 },
  actionTextOff: { color: palette.textDim },
  empty: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md,
           borderRadius: radius.md, backgroundColor: palette.surface },
  emptyText: { color: palette.textMuted, fontSize: 13, flex: 1 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20 },
  warn: { padding: spacing.md, borderRadius: radius.md, backgroundColor: alpha(palette.amber, 0.1),
          borderWidth: 1, borderColor: alpha(palette.amber, 0.3) },
  warnText: { color: palette.amber, fontSize: 13, lineHeight: 19 },
  footnote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginTop: spacing.xl },
});
