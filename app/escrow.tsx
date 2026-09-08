import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Rule, Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { alpha, figure, gradients, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { proposeCancellation } from '@/lib/dealActions';
import { ReasonPrompt } from '@/components/ReasonPrompt';
import { useAuth } from '@/lib/auth';
import { useServerData } from '@/lib/useServerData';
import { showToast } from '@/components/Toast';
import { fromMinor, money, moneyShort } from '../lib/money';
import { holdingLine } from '../lib/escrowHolding';
import { ScreenTitle } from '@/components/ScreenTitle';
import { SealWatch } from '@/components/SealWatch';

const { width } = Dimensions.get('window');

/**
 * Escrows, from the server.
 *
 * This screen was six invented rows — Nike, Samsung, Riot — and its Release
 * and Dispute buttons both called `notReady`. Escrow is the whole product
 * promise, so it was the most misleading screen in the app.
 */
type EscrowItem = {
  id: string;
  campaign: string;
  counterparty: string;
  /** Paise still held. */
  heldMinor: number;
  /** Paise that have actually left the escrow and reached the creator. */
  releasedMinor: number;
  status: string;
  creatorId: string;
  isBrand: boolean;
  openDispute: string | null;
};

function fromServer(e: any, myId: string): EscrowItem {
  return {
    id: e.id,
    campaign: e.campaign?.title ?? 'Campaign',
    counterparty: e.brandId === myId
      ? (e.creator?.name ?? 'Creator')
      : (e.brand?.name ?? 'Brand'),
    heldMinor: Number(e.creatorAmount) - Number(e.releasedAmount ?? 0),
    releasedMinor: Number(e.releasedAmount ?? 0),
    status: e.status,
    creatorId: e.creatorId,
    isBrand: e.brandId === myId,
    openDispute: e.disputes?.[0]?.id ?? null,
  };
}

const statusConfig: Record<string, { label: string; color: string; icon: string }> = {
  PENDING_PAYMENT: { label: 'Awaiting payment', color: palette.textDim, icon: 'time-outline' },
  FUNDED: { label: 'In Escrow', color: palette.amber, icon: 'lock-closed' },
  /* Was `palette.blue`, the only blue on the screen and a fifth hue on a
     palette that is orange, red, amber and mint. Part-released is the active
     middle of a deal, which is what orange means everywhere else here. */
  PARTIAL_RELEASE: { label: 'Part released', color: palette.primary, icon: 'hourglass' },
  RELEASED: { label: 'Released', color: palette.mint, icon: 'checkmark-circle' },
  DISPUTED: { label: 'Disputed', color: palette.danger, icon: 'warning' },
  REFUNDED: { label: 'Refunded', color: palette.textDim, icon: 'arrow-undo' },
  /* Missing until now, and the fallback was `FUNDED` — so an escrow ended by
     agreement rendered as "In Escrow" behind a closed padlock. The screen told
     a brand its money was still held on a deal that had been cancelled. A
     wrong answer about money is worse than a crash, because nobody reports it.

     Kept distinct from REFUNDED, exactly as the schema insists: refunded is
     what staff resolve a dispute into, cancelled is what two people agree.
     Collapsing them makes a brand's cancellation rate unreadable. */
  CANCELLED: { label: 'Ended by agreement', color: palette.textDim, icon: 'hand-left-outline' },
};

/*
  The same six states, read on paper.

  The ink palette above cannot simply be reused on a light ground: amber and
  mint were chosen to glow against #12100F and go muddy on #F2EAE0. More to the
  point, colour is the wrong carrier here — an escrow list is scanned for one
  thing, "is my money still held", and that is a question about WEIGHT, not hue.

  So paper says it with ink weight and spends the seal exactly once: on
  DISPUTED, the only state that needs a hand on the shoulder. Money merely held
  is not an alarm — it is the product working — and colouring it amber every
  day is what trained brands to ignore the one row that mattered.
*/
const paperStatus: Record<string, { tone: string; heavy: boolean }> = {
  PENDING_PAYMENT: { tone: onPaper.faint, heavy: false },
  FUNDED: { tone: onPaper.primary, heavy: true },
  PARTIAL_RELEASE: { tone: onPaper.primary, heavy: true },
  RELEASED: { tone: onPaper.secondary, heavy: false },
  DISPUTED: { tone: identity.seal, heavy: true },
  REFUNDED: { tone: onPaper.faint, heavy: false },
  CANCELLED: { tone: onPaper.faint, heavy: false },
};

export default function EscrowScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  /*
   * Which question is open, and about which deal.
   *
   * Both of these need a sentence back, and `Alert.prompt` — the only thing
   * this screen had for that — exists on iOS alone.
   */
  const [asking, setAsking] = useState<{ kind: 'dispute' | 'cancel'; item: EscrowItem } | null>(null);
  const { user } = useAuth();

  const { data: raw, reload } = useServerData(() => api.getEscrows() as Promise<any[]>, [] as any[]);
  const escrows: EscrowItem[] = (raw ?? []).map((e) => fromServer(e, user?.id ?? ''));

  const filtered = filter === 'all' ? escrows : escrows.filter(e => e.status === filter);

  const totalHeld = escrows
    .filter(e => e.status === 'FUNDED' || e.status === 'PARTIAL_RELEASE')
    .reduce((sum, e) => sum + fromMinor(e.heldMinor), 0);
  /**
   * The same figure in paise, for the mark.
   *
   * `totalHeld` is rupees because the screen prints it. The mark takes minor
   * units like everything else that touches money — converting back from a
   * display value is how a rounding error gets into a status light.
   */
  const totalHeldMinor = escrows
    .filter(e => e.status === 'FUNDED' || e.status === 'PARTIAL_RELEASE')
    .reduce((sum, e) => sum + e.heldMinor, 0);
  /**
   * This summed `heldMinor` over escrows whose status is RELEASED — and
   * `heldMinor` is `creatorAmount - releasedAmount`, which for a fully released
   * escrow is zero by definition. So the figure was structurally always ₹0,
   * however much had been paid out. Checked against the database: thirteen
   * RELEASED escrows, every one with creatorAmount 285,000 and releasedAmount
   * 285,000, every one contributing nothing to a total labelled "Released".
   *
   * PARTIAL_RELEASE counts too. Money paid out of a half-finished deal has
   * genuinely been released, and filtering on RELEASED alone dropped it.
   */
  const totalReleased = escrows
    .filter(e => e.status === 'RELEASED' || e.status === 'PARTIAL_RELEASE')
    .reduce((sum, e) => sum + fromMinor(e.releasedMinor), 0);

  const release = async (item: EscrowItem) => {
    setBusyId(item.id);
    try {
      /**
       * Ask the server what is releasable rather than sending the whole held
       * balance.
       *
       * A release settles one approved milestone, at that milestone's value
       * net of the platform fee taken at funding. Sending `heldMinor` with no
       * milestone named is now rejected — correctly, but it would read as a
       * broken button.
       */
      const releasable = await api.getReleasable(item.id);
      if (releasable.blocked) {
        showToast('error', 'Nothing to release', releasable.blocked);
        return;
      }
      const next = releasable.items[0];
      if (!next) {
        showToast(
          'info',
          'Nothing approved yet',
          'Approve a milestone first — money is released against accepted work.',
        );
        return;
      }

      const amount = Number(next.payable);
      await api.releaseEscrow(item.id, item.creatorId, amount, next.milestoneId ?? undefined);
      showToast('success', 'Released', `${money(fromMinor(amount))} sent for "${next.title}"`);
      reload();
    } catch (err) {
      showToast('error', 'Could not release', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  };

  /**
   * Filing a dispute, which until now did nothing outside iOS.
   *
   * This was `Alert.prompt?.(…)`. On Android and web that member is undefined,
   * so the optional call swallowed it: the button rendered, took the tap, and
   * nothing happened — no dialog, no request, no error. Escrow is the product's
   * central promise and this is how a creator says something went wrong with
   * it, so it was dead on two of the three platforms this ships to.
   */
  const fileDispute = async (item: EscrowItem, reason: string) => {
    setBusyId(item.id);
    try {
      await api.fileDispute(item.id, reason);
      setAsking(null);
      showToast('success', 'Dispute filed', 'The escrow is frozen until it is resolved.');
      reload();
    } catch (err) {
      showToast('error', 'Could not file', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  };

  /**
   * Proposing an end to the deal.
   *
   * The server has accepted this since cancellations were built, and nothing in
   * the app ever called it — so a deal that fell apart left the money held with
   * no way out except raising a dispute, which is the wrong instrument for two
   * people who simply agree to stop.
   *
   * It proposes; it does not cancel. The other party has to accept, and the
   * toast says so rather than implying the deal is over.
   */
  const endDeal = async (item: EscrowItem, reason: string) => {
    setBusyId(item.id);
    try {
      await proposeCancellation(item.id, reason);
      setAsking(null);
      showToast(
        'success',
        'Proposal sent',
        `${item.counterparty} has to agree before anything moves.`,
      );
      reload();
    } catch (err) {
      showToast('error', 'Could not propose', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Escrow</ScreenTitle>
        <PressableScale onPress={() => router.push('/disputes')} style={s.backBtn} accessibilityLabel="Open disputes">
          <Ionicons name="alert-circle-outline" size={20} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Info Banner */}
        <View style={s.infoBanner}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.infoBannerGrad}>
            <Ionicons name="shield-checkmark" size={22} color={palette.onPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={s.infoTitle}>Secure Escrow Protection</Text>
              <Text style={s.infoSub}>Funds are held safely until both parties approve deliverables</Text>
            </View>
          </LinearGradient>
        </View>

        {/* Summary */}
        <View style={s.summaryRow}>
          <View style={s.summaryCard}>
            <Ionicons name="lock-closed" size={18} color={palette.amber} />
            <Text style={[s.summaryValue, { color: palette.amber }]}>{moneyShort(totalHeld)}</Text>
            <Text style={s.summaryLabel}>In Escrow</Text>
          </View>
          <View style={s.summaryCard}>
            <Ionicons name="checkmark-circle" size={18} color={palette.mint} />
            <Text style={[s.summaryValue, { color: palette.mint }]}>{moneyShort(totalReleased)}</Text>
            <Text style={s.summaryLabel}>Released</Text>
          </View>
          <View style={s.summaryCard}>
            <Ionicons name="apps" size={18} color={palette.primary} />
            <Text style={[s.summaryValue, { color: palette.primary }]}>{escrows.length}</Text>
            <Text style={s.summaryLabel}>Total</Text>
          </View>
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {['all', 'FUNDED', 'PARTIAL_RELEASE', 'RELEASED', 'DISPUTED', 'REFUNDED'].map(f => {
            const cfg = f === 'all' ? { label: 'All', color: palette.primary } : statusConfig[f];
            if (!cfg) return null;
            return (
              <PressableScale
                key={f}
                onPress={() => setFilter(f)}
                style={[s.filterChip, filter === f && { backgroundColor: alpha(cfg.color, 0.15), borderColor: cfg.color }]}
              >
                <Text style={[s.filterText, filter === f && { color: cfg.color }]}>
                  {cfg.label}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>

        {/* Escrow List */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.map(item => {
            /* Falls back to the state that claims nothing, not to FUNDED.
               A status this screen does not recognise must never be rendered
               as "your money is held". */
            const cfg = statusConfig[item.status] ?? {
              label: String(item.status ?? 'Unknown'), color: palette.textDim, icon: 'help-circle-outline',
            };
            const ps = paperStatus[item.status] ?? paperStatus.PENDING_PAYMENT;
            const canAct = item.status === 'FUNDED' || item.status === 'PARTIAL_RELEASE';
            const busy = busyId === item.id;
            return (
              <Sheet key={item.id} style={s.escrowCard}>
                {/*
                  Through to the deal's resolution.
                  
                  A cancellation and its refund happen to one escrow and are
                  invisible from a list — "is my money coming back" needs the
                  timeline, not a status chip.
                */}
                <PressableScale
                  onPress={() => router.push({ pathname: '/resolution', params: { escrowId: item.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`See what is happening to the ${item.campaign} deal`}
                >
                <View style={s.escrowHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.escrowCampaign}>{item.campaign}</Text>
                    <Text style={s.escrowBrand}>
                      {item.isBrand ? 'to ' : 'from '}{item.counterparty}
                    </Text>
                  </View>
                  <Text style={[s.escrowAmount, figure, { color: ps.tone }]}>
                    {/* Exact here, short only in the summary above.
                        A tile is scanned; a deal is reconciled. ₹1,425 held
                        rendered as "₹1.43K", and the true figure appeared
                        nowhere on the screen — so a brand could not match this
                        against anything. */}
                    {money(fromMinor(item.heldMinor))}
                  </Text>
                </View>
                <Rule style={s.footRule} />
                <View style={s.escrowFooter}>
                  <View style={s.escrowMilestone}>
                    <Ionicons name="flag-outline" size={12} color={onPaper.faint} />
                    <Text style={s.escrowMilestoneText}>
                      {holdingLine(item.status, item.heldMinor, item.releasedMinor, item.openDispute)}
                    </Text>
                  </View>
                  {/* No tinted pill. On paper a state is stamped, not
                      highlighted: the icon and the label share one ink tone and
                      the weight carries the urgency. */}
                  <View style={s.statusStamp}>
                    <Ionicons name={cfg.icon as any} size={11} color={ps.tone} />
                    <Text style={[s.statusText, { color: ps.tone, fontWeight: ps.heavy ? '800' : '600' }]}>
                      {cfg.label.toUpperCase()}
                    </Text>
                  </View>
                </View>
                </PressableScale>

                {/* Release is the brand's call; either party can dispute. Both
                    were `notReady` stubs on a screen made of invented rows. */}
                {canAct && !item.openDispute && (
                  <View style={s.actionRow}>
                    {!!item.isBrand && (
                      <PressableScale
                        onPress={() => release(item)}
                        disabled={busy}
                        style={s.actionBtn}>
                        <Text style={s.actionBtnText}>
                          {busy ? 'Working…' : 'Release'}
                        </Text>
                      </PressableScale>
                    )}
                    {/* Quiet, and it does not stretch.
                        A creator sees no Release button — that is the brand's
                        call — so this was the only control on the card and
                        `flex: 1` gave it the full width, filled in red. The most
                        prominent thing on a healthy, part-released deal was an
                        invitation to start a fight. Raising a dispute is a real
                        and necessary action, so it stays findable and stays in
                        the danger colour; it just stops being the loudest thing
                        on a card where nothing has gone wrong. */}
                    {/* Ending by agreement, offered before disputing.
                        Two people who simply want to stop had only the
                        adversarial instrument, because nothing in the app ever
                        called the endpoint for this one. Quieter than Dispute,
                        because agreeing to stop is the ordinary outcome. */}
                    <PressableScale
                      onPress={() => setAsking({ kind: 'cancel', item })}
                      disabled={busy}
                      style={s.endBtn}>
                      <Text style={s.endText}>End deal</Text>
                    </PressableScale>
                    <PressableScale
                      onPress={() => setAsking({ kind: 'dispute', item })}
                      disabled={busy}
                      style={s.disputeBtn}>
                      <Text style={s.disputeText}>Dispute</Text>
                    </PressableScale>
                  </View>
                )}
              </Sheet>
            );
          })}
        </View>

        {/* How it works */}
        <Text style={s.sectionTitle}>How Escrow Works</Text>
        <View style={s.stepsCard}>
          {[
            { step: '1', title: 'Fund Escrow', desc: 'Brand deposits payment when campaign starts', icon: 'card' },
            { step: '2', title: 'Secure Hold', desc: 'Money is held in a trusted escrow account', icon: 'shield-checkmark' },
            { step: '3', title: 'Deliver Content', desc: 'Creator submits work for brand approval', icon: 'camera' },
            { step: '4', title: 'Release Payment', desc: 'Funds released after brand approves', icon: 'checkmark-done' },
          ].map((item, i) => (
            <View key={i} style={s.stepRow}>
              <View style={s.stepNum}>
                <Text style={s.stepNumText}>{item.step}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.stepTitle}>{item.title}</Text>
                <Text style={s.stepDesc}>{item.desc}</Text>
              </View>
              {i < 3 && <View style={s.stepLine} />}
            </View>
          ))}
        </View>
      </ScrollView>

      {/*
        The mark reads the same escrows the list does, so it cannot disagree
        with what is on screen: nothing funded means eyes level, anything held
        means eyes down on it.
      */}
      <SealWatch heldMinor={totalHeldMinor} />

      {/*
        * One prompt, two questions. Rendered outside the list so it is not
        * remounted as rows change, and so the keyboard has somewhere stable to
        * sit.
        */}
      <ReasonPrompt
        visible={asking !== null}
        submitting={asking !== null && busyId === asking.item.id}
        destructive={asking?.kind === 'dispute'}
        title={asking?.kind === 'dispute' ? 'Raise a dispute' : 'End this deal'}
        description={
          asking?.kind === 'dispute'
            ? 'This freezes the escrow until it is resolved. What went wrong?'
            : `Nothing moves until ${asking?.item.counterparty ?? 'the other party'} agrees. Whatever has already been released stays with the creator; the rest is refunded. Why are you ending it?`
        }
        placeholder={asking?.kind === 'dispute' ? 'What went wrong' : 'Why this deal is ending'}
        confirmLabel={asking?.kind === 'dispute' ? 'File dispute' : 'Send proposal'}
        onCancel={() => setAsking(null)}
        onSubmit={(reason) => {
          if (!asking) return;
          if (asking.kind === 'dispute') fileDispute(asking.item, reason);
          else endDeal(asking.item, reason);
        }}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  /* 44, measured. These were 36x36 — the back button and the disputes
     shortcut, both in the header of the screen that holds people's money.
     `hitSlop` is not a way out: react-native-web implements it on the legacy
     `Touchable` only, so on web the tap area is exactly what is drawn. */
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  infoBanner: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  infoBannerGrad: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  infoTitle: { fontSize: 14, fontWeight: '700', color: palette.onPrimary },
  infoSub: { fontSize: 11, color: 'rgba(255,255,255,0.7)', marginTop: 2 },
  summaryRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  summaryCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', gap: spacing.xs, borderWidth: 1, borderColor: onPaper.rule },
  summaryValue: { fontSize: 18, fontWeight: '800' },
  summaryLabel: { fontSize: 10, color: palette.textDim },
  /* 34pt tall before; the row of them is how a person narrows a list of
     deals. */
  filterChip: { paddingHorizontal: spacing.lg, minHeight: 44, justifyContent: 'center', borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: onPaper.rule },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  // No background, border or radius here any more — Sheet owns the surface,
  // and a record that also drew its own border would be a card wearing paper.
  escrowCard: { padding: spacing.lg },
  footRule: { marginTop: spacing.md },
  escrowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  escrowCampaign: { fontSize: 14.5, fontWeight: '700', color: onPaper.primary },
  escrowBrand: { fontSize: 11.5, color: onPaper.faint, marginTop: 2 },
  escrowAmount: { fontSize: 15.5, fontWeight: '800' },
  escrowFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.md },
  escrowMilestone: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  escrowMilestoneText: { fontSize: 11.5, color: onPaper.secondary },
  statusStamp: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusText: { fontSize: 9.5, letterSpacing: 0.9 },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  // Release is the one thing a brand comes here to do, so on paper it is the
  // stamp: solid ink, paper-coloured text — the inverse of the surface it
  // sits on, which is the strongest a control can be without using the seal.
  actionBtn: { flex: 1, paddingVertical: 11, borderRadius: 3, alignItems: 'center', backgroundColor: identity.ink },
  actionBtnText: { fontSize: 12.5, fontWeight: '700', color: identity.paper, letterSpacing: 0.2 },
  // Quieter than Dispute: agreeing to stop is the ordinary outcome.
  endBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: radius.md,
    // A wash of the paper's own ink, not `palette.textFaint` — that is a
    // warm grey tuned to sit on #12100F, and at 10% on cream it was very
    // nearly nothing. The whole button had all but disappeared.
    backgroundColor: alpha(identity.ink, 0.055),
  },
  endText: { fontSize: 13, fontWeight: '600', color: onPaper.secondary },
  disputeBtn: { paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md },
  disputeText: { fontSize: 12.5, fontWeight: '700', color: identity.seal },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md },
  stepsCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: onPaper.rule },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.sm },
  stepNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: alpha(palette.primary, 0.15), alignItems: 'center', justifyContent: 'center' },
  stepNumText: { fontSize: 11, fontWeight: '800', color: palette.primary },
  stepTitle: { fontSize: 13, fontWeight: '700', color: palette.text },
  stepDesc: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  stepLine: { position: 'absolute', left: 11.5, top: 32, width: 1, height: 16, backgroundColor: palette.border },
});
