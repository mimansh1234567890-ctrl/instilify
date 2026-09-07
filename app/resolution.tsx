import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, RefreshControl, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { figure, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { showToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { fullDate } from '@/lib/dates';
import { useAuth } from '@/lib/auth';
import { fromMinor } from '@/lib/money';
import {
  agreedSplit, availableAction, dealState, moneyExplanation, moneyHeadline, moneyState, paise,
  timeline, type Cancellation, type EscrowMoney, type RefundView, type Step,
} from '@/lib/resolution';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * What is happening to this deal, and to the money in it.
 *
 * ── Why this is its own screen ─────────────────────────────────────────
 *
 * `escrow.tsx` is a list with release and dispute actions on it; `deal-timeline`
 * is a campaign's audit events. Neither is a per-escrow view of one deal ending,
 * and folding a money-resolution timeline into either would make both harder to
 * read. This is reached from the escrow it belongs to.
 *
 * ── What it can honestly say, and what it cannot ───────────────────────
 *
 * Two records answer two halves of the question and only one is visible here.
 * `DealCancellation` says what the parties agreed. `Refund` says where the money
 * actually is — and it is read by the settlement webhook, the operations
 * console, the refund state machine and the integrity detector, none of which is
 * party-facing.
 *
 * So this screen knows one bit about settlement: `escrow.refundedAt`, written
 * only by `refund.succeeded` inside the same transaction as the ledger posting.
 * Set means the provider confirmed it. Unset means *not yet* — not processing,
 * not failed, not late. Those are different situations and the difference is
 * genuinely invisible from here.
 *
 * Every sentence about money therefore comes from `lib/resolution.ts`, where the
 * rules are tested: no promise, no estimate, no implied failure, and never
 * "returned" merely because both sides agreed. Agreement is a fact about an
 * agreement; it is not a fact about a payment.
 */
export default function ResolutionScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { escrowId } = useLocalSearchParams<{ escrowId: string }>();

  const [escrow, setEscrow] = useState<(EscrowMoney & { id: string; campaign?: { title?: string } }) | null>(null);
  const [cancellations, setCancellations] = useState<Cancellation[] | null>(null);
  const [refunds, setRefunds] = useState<RefundView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    if (!escrowId) {
      setError('No deal was named.');
      return;
    }
    try {
      setError(null);
      // Both are existing, party-scoped endpoints. The escrow list is the only
      // place a party can read `refundedAt`, which is why it is fetched here.
      const [escrows, rows] = await Promise.all([
        api.getEscrows() as Promise<any[]>,
        api.escrowCancellations(String(escrowId)),
      ]);
      const mine = escrows.find((e) => e.id === String(escrowId));
      if (!mine) {
        setError('This deal is not one of yours.');
        return;
      }
      setEscrow(mine);
      // The projection is server-derived and deliberately narrow — no provider
      // reference, no idempotency key, no operator error text.
      setCancellations(rows.cancellations ?? []);
      setRefunds(rows.refunds ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this deal.');
    }
  }, [escrowId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const respond = async (id: string, decision: 'accept' | 'reject' | 'withdraw') => {
    setActing(true);
    try {
      await api.respondToCancellation(id, decision);
      await load();
      showToast(
        'success',
        decision === 'accept' ? 'Deal ended' : decision === 'reject' ? 'Proposal declined' : 'Proposal withdrawn',
        decision === 'accept'
          ? 'Any refund is requested from the provider now. It is recorded when they confirm it.'
          : 'Nothing moved.',
      );
    } catch (err) {
      showToast('error', 'That did not go through', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setActing(false);
    }
  };

  const latest = cancellations?.[0] ?? null;
  const refund = refunds[0] ?? null;
  const viewerId = user?.id ?? '';

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} hitSlop={12} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Deal resolution</ScreenTitle>
        <View style={{ width: 24 }} />
      </View>

      {error ? (
        <View style={s.centre}>
          <Ionicons name="alert-circle-outline" size={26} color={palette.danger} />
          <Text style={s.errorText}>{error}</Text>
          <PressableScale onPress={load} style={s.retryBtn} accessibilityRole="button">
            <Text style={s.retry}>Try again</Text>
          </PressableScale>
        </View>
      ) : !escrow || cancellations === null ? (
        <View style={s.centre}>
          <Loading color={palette.primary} />
          <Text style={s.loadingText}>Reading this deal…</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={s.body}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.primary} />}
        >
          <Text style={s.deal}>{escrow.campaign?.title ?? 'This deal'}</Text>
          <Text style={s.dealMeta}>
            ₹{fromMinor(paise(escrow.amount)).toLocaleString('en-IN')} funded · ₹{fromMinor(paise(escrow.releasedAmount)).toLocaleString('en-IN')} released
          </Text>

          {latest === null ? (
            <View style={s.calm}>
              <Ionicons name="checkmark-circle-outline" size={20} color={palette.textDim} />
              <Text style={s.calmText}>
                Nobody has proposed ending this deal. The money is held in escrow until work is
                approved and released.
              </Text>
            </View>
          ) : (
            <>
              <MoneyCard escrow={escrow} latest={latest} refund={refund} />
              <Timeline steps={timeline(latest, escrow, refund)} />
              <Split latest={latest} />
              <Reason latest={latest} />
              <Actions
                latest={latest}
                viewerId={viewerId}
                acting={acting}
                onRespond={respond}
                state={dealState(latest, viewerId)}
              />
            </>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

/**
 * The one thing nobody may misread.
 *
 * Kept at the top, in the largest type on the screen, and worded by the tested
 * module rather than inline — "Not back yet" has to survive a redesign.
 */
function MoneyCard({
  escrow, latest, refund,
}: {
  escrow: EscrowMoney;
  latest: Cancellation;
  refund: RefundView | null;
}) {
  const state = moneyState(escrow, latest, refund);
  const settled = state === 'returned';
  return (
    <View style={[s.money, settled && s.moneySettled]}>
      <Text style={s.moneyLabel}>The money</Text>
      <Text style={s.moneyHeadline}>{moneyHeadline(state)}</Text>
      <Text style={s.moneyBody}>{moneyExplanation(state)}</Text>
    </View>
  );
}

function Timeline({ steps }: { steps: Step[] }) {
  if (steps.length === 0) return null;
  return (
    <Sheet style={s.card}>
      <Text style={s.cardTitle}>WHAT HAS HAPPENED</Text>
      {steps.map((step, i) => (
        <View key={step.key} style={s.step}>
          <View style={s.stepRail}>
            <Ionicons
              name={
                step.state === 'done' ? 'checkmark-circle'
                  : step.state === 'stopped' ? 'close-circle'
                    : step.state === 'current' ? 'ellipse-outline' : 'ellipse-outline'
              }
              size={17}
              color={
                /* On paper the timeline is read for one thing: how far this
                   went before it stopped. Done is full ink, stopped takes the
                   seal, and everything still ahead recedes — so the boundary
                   between what happened and what did not is visible without
                   reading a single label. */
                step.state === 'done' ? onPaper.primary
                  : step.state === 'stopped' ? identity.seal
                    : step.state === 'current' ? onPaper.primary : onPaper.faint
              }
            />
            {i < steps.length - 1 ? <View style={s.stepLine} /> : null}
          </View>
          <View style={s.stepBody}>
            <Text style={[s.stepLabel, step.state === 'pending' && s.stepPending]}>{step.label}</Text>
            {/* A date only where one genuinely exists. */}
            {step.at ? <Text style={s.stepAt}>{fullDate(step.at)}</Text> : null}
          </View>
        </View>
      ))}
    </Sheet>
  );
}

/** The split the two sides agreed. Read from the proposal, never recomputed. */
function Split({ latest }: { latest: Cancellation }) {
  const split = agreedSplit(latest);
  if (!split || latest.status !== 'ACCEPTED') return null;
  return (
    <Sheet style={s.card}>
      <Text style={s.cardTitle}>WHAT WAS AGREED</Text>
      <View style={s.splitRow}>
        <Text style={s.splitLabel}>Kept by the creator</Text>
        <Text style={[s.splitValue, figure]}>₹{fromMinor(split.toCreator).toLocaleString('en-IN')}</Text>
      </View>
      <View style={s.splitRow}>
        <Text style={s.splitLabel}>Back to the brand</Text>
        <Text style={[s.splitValue, figure]}>₹{fromMinor(split.toBrand).toLocaleString('en-IN')}</Text>
      </View>
      <Text style={s.splitNote}>
        Frozen when the proposal was made. If the deal had moved since, the server would have
        refused the acceptance rather than settle a different number.
      </Text>
    </Sheet>
  );
}

function Reason({ latest }: { latest: Cancellation }) {
  if (!latest.reason) return null;
  return (
    <Sheet style={s.card}>
      <Text style={s.cardTitle}>WHY</Text>
      <Text style={s.reason}>“{latest.reason}”</Text>
    </Sheet>
  );
}

/**
 * Offered only to the side that owes an answer.
 *
 * The server checks ownership on every one of these routes and refuses a
 * non-party outright — this decides what is shown, never what is allowed.
 */
function Actions({
  latest, viewerId, acting, onRespond, state,
}: {
  latest: Cancellation;
  viewerId: string;
  acting: boolean;
  onRespond: (id: string, d: 'accept' | 'reject' | 'withdraw') => void;
  state: ReturnType<typeof dealState>;
}) {
  const action = availableAction(latest, viewerId);
  if (action === 'none') return null;

  if (action === 'withdraw') {
    return (
      <View style={s.actions}>
        <Text style={s.actionsNote}>You proposed this. The other side has not answered yet.</Text>
        <PressableScale
          style={s.secondaryBtn}
          disabled={acting}
          onPress={() => onRespond(latest.id, 'withdraw')}
          accessibilityRole="button"
        >
          <Text style={s.secondaryBtnText}>Withdraw the proposal</Text>
        </PressableScale>
      </View>
    );
  }

  return (
    <View style={s.actions}>
      <Text style={s.actionsNote}>
        {state === 'awaiting-you' ? 'The other side proposed ending this deal.' : ''}
      </Text>
      <PressableScale
        style={[s.primaryBtn, acting && s.busy]}
        disabled={acting}
        onPress={() => onRespond(latest.id, 'accept')}
        accessibilityRole="button"
        accessibilityLabel="Agree to end this deal on the terms shown"
      >
        {acting ? <ActivityIndicator color={palette.text} /> : (
          <Text style={s.primaryBtnText}>Agree to these terms</Text>
        )}
      </PressableScale>
      <PressableScale
        style={s.secondaryBtn}
        disabled={acting}
        onPress={() => onRespond(latest.id, 'reject')}
        accessibilityRole="button"
      >
        <Text style={s.secondaryBtnText}>Decline — keep the deal running</Text>
      </PressableScale>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  headerTitle: { color: palette.text, fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },

  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl },
  loadingText: { color: palette.textDim, fontSize: 13 },
  errorText: { color: palette.textMuted, fontSize: 14, textAlign: 'center' },
  retryBtn: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  retry: { color: palette.primaryLight, fontSize: 14, fontWeight: '600' },

  deal: { color: palette.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.4 },
  dealMeta: { color: palette.textDim, fontSize: 13, marginTop: spacing.xs, marginBottom: spacing.lg },

  calm: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start',
    backgroundColor: palette.surface, borderRadius: radius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  calmText: { color: palette.textMuted, fontSize: 14, lineHeight: 21, flex: 1 },

  money: {
    backgroundColor: palette.surface, borderRadius: radius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: palette.borderStrong, marginBottom: spacing.sm,
  },
  moneySettled: { borderColor: palette.primary },
  moneyLabel: {
    color: palette.textDim, fontSize: 12, fontWeight: '600',
    textTransform: 'uppercase', letterSpacing: 0.8,
  },
  moneyHeadline: {
    color: palette.text, fontSize: 24, fontWeight: '700',
    letterSpacing: -0.5, marginTop: spacing.sm,
  },
  moneyBody: { color: palette.textMuted, fontSize: 14, lineHeight: 21, marginTop: spacing.sm },

  // Sheet paints the paper. This is padding and the gap that lets each ply show.
  card: { padding: spacing.lg, marginBottom: spacing.md },
  cardTitle: {
    color: onPaper.faint, fontSize: 9.5, fontWeight: '800',
    letterSpacing: 1.4, marginBottom: spacing.md,
  },

  step: { flexDirection: 'row', gap: spacing.md },
  stepRail: { alignItems: 'center', width: 18 },
  stepLine: { flex: 1, width: 1, backgroundColor: onPaper.rule, marginVertical: 2 },
  stepBody: { flex: 1, paddingBottom: spacing.md },
  stepLabel: { color: onPaper.primary, fontSize: 14, lineHeight: 20 },
  stepPending: { color: onPaper.faint },
  stepAt: { color: onPaper.faint, fontSize: 12, marginTop: 3 },

  splitRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: spacing.sm,
  },
  splitLabel: { color: onPaper.secondary, fontSize: 14 },
  // fontVariant alone was already here — the right instinct, reached for
  // before there was a token. `figure` now supplies the mono face with it.
  splitValue: { color: onPaper.primary, fontSize: 15, fontWeight: '700' },
  splitNote: { color: onPaper.faint, fontSize: 11.5, lineHeight: 17, marginTop: 8 },

  reason: { color: onPaper.secondary, fontSize: 14, lineHeight: 21, fontStyle: 'italic' },

  actions: { marginTop: spacing.md, gap: spacing.sm },
  actionsNote: { color: palette.textDim, fontSize: 13, marginBottom: 2 },
  primaryBtn: {
    backgroundColor: palette.primary, borderRadius: radius.lg,
    paddingVertical: 15, alignItems: 'center',
  },
  busy: { opacity: 0.6 },
  primaryBtnText: { color: palette.text, fontSize: 15, fontWeight: '600' },
  secondaryBtn: {
    borderRadius: radius.lg, paddingVertical: 14, alignItems: 'center',
    borderWidth: 1, borderColor: palette.borderStrong,
  },
  secondaryBtnText: { color: palette.textMuted, fontSize: 14, fontWeight: '500' },
});
