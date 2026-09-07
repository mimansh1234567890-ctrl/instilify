import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Rule, Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SealWatch } from '@/components/SealWatch';
import { alpha, figure, gradients, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { shortDate } from '@/lib/dates';
import { fromMinor, money } from '@/lib/money';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { moneyShort } from '../lib/money';
import { EmptyState } from '@/components/EmptyState';
import { LoadFailed } from '@/components/LoadFailed';

const { width } = Dimensions.get('window');

/**
 * A row from `/milestones/mine`.
 *
 * The old shape typed `status` as a vocabulary the schema does not have and
 * `amount` as a string that was then parsed as rupees; `deliverables` is not
 * on the model at all. `escrow` is the useful addition the endpoint makes:
 * whether the money behind this work is actually held, named rather than
 * inferred, so no screen can decide that PENDING_PAYMENT means funded.
 */
type Milestone = {
  id: string;
  title: string;
  description?: string;
  status: string;
  dueDate?: string | null;
  /** Paise. */
  amount: string | number;
  submittedAt?: string | null;
  campaign?: { id: string; title?: string | null; brand?: { id: string; name?: string | null } | null } | null;
  escrow?: { status: string; funded: boolean; yours: string | number; released: string | number } | null;
};



/**
 * `MilestoneStatus`, as the schema defines it.
 *
 * This screen used completed / active / upcoming / overdue. None of those are
 * in the enum — it is PENDING, IN_PROGRESS, SUBMITTED, REVISION_REQUESTED,
 * APPROVED, PAID — so every row fell through to "Unknown", the progress bar
 * counted zero completed forever, and the Submit button, which only showed on
 * `status === 'active'`, could never appear.
 */
const statusConfig: Record<string, { color: string; icon: string; label: string }> = {
  PENDING: { color: palette.textDim, icon: 'ellipse-outline', label: 'Not started' },
  IN_PROGRESS: { color: palette.brand, icon: 'radio-button-on', label: 'In progress' },
  SUBMITTED: { color: palette.amber, icon: 'paper-plane-outline', label: 'With the brand' },
  REVISION_REQUESTED: { color: palette.danger, icon: 'refresh-outline', label: 'Revision asked' },
  APPROVED: { color: palette.mint, icon: 'checkmark-circle', label: 'Approved' },
  PAID: { color: palette.mint, icon: 'cash-outline', label: 'Paid' },
};

/*
  The six states, read on paper.

  A milestone list is a schedule of work, and the thing a creator scans it for
  is "which one is mine to move". So IN_PROGRESS and REVISION_REQUESTED — the
  two rows that are waiting on THEM — carry full ink; everything finished or
  parked recedes. Revision takes the seal because it is the only state here
  that means something came back.
*/
const paperStatus: Record<string, { tone: string; heavy: boolean }> = {
  PENDING: { tone: onPaper.faint, heavy: false },
  IN_PROGRESS: { tone: onPaper.primary, heavy: true },
  SUBMITTED: { tone: onPaper.secondary, heavy: false },
  REVISION_REQUESTED: { tone: identity.seal, heavy: true },
  APPROVED: { tone: onPaper.secondary, heavy: false },
  PAID: { tone: onPaper.secondary, heavy: false },
};

/** Work is finished once the brand has approved it, whether or not it has settled. */
/* PAID is listed for the campaign view. From the tab, /milestones/mine
   excludes PAID server-side, so only APPROVED can ever match there — kept
   rather than trimmed because this same constant serves both entry points. */
const DONE = ['APPROVED', 'PAID'];
/** The states a creator can submit from — including after a revision request. */
const SUBMITTABLE = ['PENDING', 'IN_PROGRESS', 'REVISION_REQUESTED'];

function MilestonesScreenContent() {
  const router = useRouter();
  const { campaign } = useLocalSearchParams<{ campaign: string }>();
  const [expandedId, setExpandedId] = useState<string | null>('3');
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [loading, setLoading] = useState(true);
  /* A failed request and an empty account are different answers, and a
     toast that disappears in four seconds is not a way to tell them
     apart — see components/LoadFailed.tsx. */
  const [failed, setFailed] = React.useState(false);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          setFailed(false);
          setMilestones((await api.myWork()) as any[]);
        } catch (e: any) {
          setFailed(true);
          Toast.show({ type: 'error', text1: 'Failed to load milestones', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  /**
   * Submitting a milestone now submits it.
   *
   * The button confirmed with an Alert and then showed "Submitted · Milestone
   * submitted for review." without calling anything. `POST
   * /milestones/:id/submit` exists, has existed, and `api.submitMilestone`
   * was already written for it — the screen simply never called it.
   *
   * On an escrow product this is the step that starts the brand's review and,
   * after approval, the release. A creator who pressed it and was told it was
   * submitted would have been waiting on a review that had not been asked for,
   * and on money that could not move.
   */
  const [submitting, setSubmitting] = useState<string | null>(null);

  const reload = React.useCallback(async () => {
    try {
      /* `/milestones` is a stub returning { milestones: [] } without touching
         the database. `/milestones/mine` is the real one, and work.tsx has
         been using it all along. */
      setMilestones((await api.myWork()) as any[]);
    } catch { /* the list stays as it was; the toast below already reported */ }
  }, []);

  const submitMilestone = async (id: string) => {
    setSubmitting(id);
    try {
      await api.submitMilestone(id);
      Toast.show({ type: 'success', text1: 'Submitted', text2: 'The brand has been asked to review it.' });
      await reload();
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Could not submit', text2: e.message });
    } finally {
      setSubmitting(null);
    }
  };

  const confirmSubmit = async (id: string) => {
    /* Was Alert.alert, which does nothing at all on web — the button opened no
       dialog and ran no handler. See lib/confirm.ts. */
    if (await confirm({
      title: 'Submit for review',
      message: 'Send this milestone to the brand for review?',
      confirmLabel: 'Submit',
    })) {
      await submitMilestone(id);
    }
  };

  /* `amount` is BigInt paise. Running it through `.replace(/[^0-9]/g,'')` and
     parseInt read the paise as rupees, so every figure was 100x too large. */
  const rupees = (m: any) => fromMinor(Number(m?.amount ?? 0));
  const totalAmount = milestones.reduce((sum, m: any) => sum + rupees(m), 0);
  /**
   * Work the brand has accepted. NOT money that has moved.
   *
   * This was labelled "Released" — and it is a sum over milestone *statuses*,
   * not over the escrow. Measured against the demo account: one APPROVED
   * milestone made the header read "₹750 Released" while every row's escrow
   * reported `released: 0` and the wallet reported ₹0 available with ₹1,425
   * still held. Approval and release are two separate steps: a brand accepting
   * a reel does not move a rupee, `/wallet/escrow/release` does.
   *
   * On a product whose whole promise is that money is held until it is earned,
   * telling a creator ₹750 has been released when nothing has left escrow is
   * the worst number on the screen to get wrong. What money has actually
   * arrived is the wallet's question, and the wallet answers it.
   */
  const approvedAmount = milestones
    .filter((m: any) => DONE.includes(m.status))
    .reduce((sum, m: any) => sum + rupees(m), 0);
  const progress = milestones.length
    ? (milestones.filter((m: any) => DONE.includes(m.status)).length / milestones.length) * 100
    : 0;

  /**
   * What is actually still held, in paise, for the mark.
   *
   * Read off each milestone's ESCROW rather than its status, for the same
   * reason the comment above `approvedAmount` exists: approval and release are
   * two separate steps, and a mark that treated an approved milestone as paid
   * would be telling a creator their money has moved when it has not. That is
   * the one lie this product cannot afford, and it is the one a status light
   * would tell most convincingly.
   */
  const heldMinor = milestones.reduce((sum, m: any) => {
    const e = m?.escrow;
    if (!e || !e.funded) return sum;
    return sum + Math.max(0, Number(e.yours ?? 0) - Number(e.released ?? 0));
  }, 0);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Milestones" />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Campaign Header */}
        {/* Hidden on failure with the list it summarises. */}
        {!failed && (
        <View style={s.campaignCard}>
          {/* `campaign` is a route param, absent when this screen is opened
              from the tab rather than from one campaign. It fell back to
              "Summer Fashion Campaign", a name belonging to nothing — so the
              header labelled a mixed list with one invented campaign. The
              milestones below already say which campaign each belongs to. */}
          {/* "Your milestones" over a list that deliberately excludes paid work
              — the server drops PAID because "paid work is history; it belongs
              in the financial centre" — so the heading claimed to cover
              everything while the numbers under it covered what is left. After
              one milestone was released, Total fell from ₹3K to ₹2.25K and the
              count from 4 to 3, which reads as work going missing rather than
              work being finished. */}
          <Text style={s.campaignName}>{campaign || 'Work outstanding'}</Text>
          {!campaign && (
            <Text style={s.campaignNote}>Paid milestones move to your financial centre.</Text>
          )}
          {/* The bare percentage is gone with it. Over a list that excludes
              paid work it measured approved ÷ still-outstanding — so a creator
              paid for three of four milestones saw 0%. The bar sits between the
              two figures it actually relates. */}
          <View style={s.progressWrap}>
            <View style={s.progressBar}>
              <View style={[s.progressFill, { width: `${progress}%` }]} />
            </View>
          </View>
          <View style={s.campaignStats}>
            <View style={s.campaignStat}>
              <Text style={[s.campaignStatValue, { color: palette.mint }]}>{moneyShort(approvedAmount)}</Text>
              <Text style={s.campaignStatLabel}>Approved</Text>
            </View>
            <View style={s.campaignStat}>
              <Text style={[s.campaignStatValue, { color: palette.amber }]}>{moneyShort(totalAmount)}</Text>
              <Text style={s.campaignStatLabel}>Outstanding</Text>
            </View>
            <View style={s.campaignStat}>
              <Text style={[s.campaignStatValue, { color: palette.primary }]}>{milestones.length}</Text>
              <Text style={s.campaignStatLabel}>Milestones</Text>
            </View>
          </View>
        </View>
        )}

        {/* Timeline */}
        <View style={s.timeline}>
          {milestones.map((milestone, i) => {
            const cfg = statusConfig[milestone.status] || { color: palette.text, icon: 'ellipse', label: 'Unknown' };
            const ps = paperStatus[milestone.status] ?? paperStatus.PENDING;
            const isExpanded = expandedId === milestone.id;
            const isLast = i === milestones.length - 1;

            return (
              <View key={milestone.id} style={s.timelineItem}>
                {/* Line */}
                <View style={s.timelineLeft}>
                  {/* The rail stays on ink — it is the thread between sheets,
                      not part of any one of them — so it keeps the ink palette
                      the rest of the screen chrome uses. */}
                  <View style={[s.timelineDot, { backgroundColor: alpha(cfg.color, 0.2), borderColor: cfg.color }]}>
                    <Ionicons name={cfg.icon as any} size={14} color={cfg.color} />
                  </View>
                  {!isLast && <View style={[s.timelineLine, { backgroundColor: DONE.includes(milestone.status) ? palette.mint : palette.border }]} />}
                </View>

                {/* Card */}
                <Sheet
                  style={s.sheetGap}
                  lifted={milestone.status === 'IN_PROGRESS'}>
                {/* The one milestone in progress is the sheet being read, so it
                    lifts. That is what `lifted` is for, and it replaces a tinted
                    border that said the same thing 40% of an orange quieter. */}
                <PressableScale scale={false}
                  style={s.milestoneCard}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setExpandedId(isExpanded ? null : milestone.id);
                  }}
                >
                  <View style={s.milestoneHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.milestoneTitle}>{milestone.title}</Text>
                      <Text style={s.milestoneSub}>{milestone.description}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[s.milestoneAmount, figure, { color: ps.tone }]}>{money(rupees(milestone))}</Text>
                      <Text style={s.milestoneDate}>
                        {milestone.dueDate
                          ? `Due ${shortDate(milestone.dueDate)}`
                          : 'No due date'}
                      </Text>
                    </View>
                  </View>

                  {isExpanded && (
                    <View style={s.deliverables}>
                      <Rule strong style={s.delRule} />
                      {/* Was a per-milestone `deliverables` list, which is not
                          on the model. What the endpoint does add is whether
                          the money behind this work is actually held. */}
                      <Text style={s.delTitle}>Escrow</Text>
                      <View style={s.delRow}>
                        <Ionicons
                          name={milestone.escrow?.funded ? 'lock-closed' : 'lock-open-outline'}
                          size={14}
                          color={milestone.escrow?.funded ? onPaper.primary : onPaper.faint}
                        />
                        <Text style={s.delText}>
                          {!milestone.escrow
                            ? 'The brand has not started paying for this campaign.'
                            : milestone.escrow.funded
                              ? `${money(fromMinor(Number(milestone.escrow.yours)))} held for you`
                              : 'Escrow created but not funded yet.'}
                        </Text>
                      </View>
                    </View>
                  )}

                  {SUBMITTABLE.includes(milestone.status) && (
                    <PressableScale
                      onPress={() => confirmSubmit(milestone.id)}
                      disabled={submitting === milestone.id}
                      style={s.submitBtn}>
                      {/* On paper this is the stamp: solid ink, paper-coloured
                          text. The gradient below is kept because it is the
                          identity mark this app uses on primary actions
                          everywhere, and swapping it here alone would make one
                          screen disagree with forty others — but it now sits on
                          cream, where the orange finally has something to be
                          orange against. */}
                      {/* `gradients.primary` (orange to light orange), not
                          `gradients.brand` (orange to red). Across the app the
                          red-ended gradient marks identity — the logo tile, the
                          avatar — while every primary button on login,
                          register, profile and campaigns uses the orange one.
                          This button ran to red, which on a submit action reads
                          as a warning about the thing you are about to do.

                          Roughly eighteen other buttons are still on the wrong
                          one; they are a separate pass, each rendered, not a
                          find-and-replace across forty-seven call sites where
                          most of them are correctly identity marks. */}
                      <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.submitBtnGrad}>
                        <Text style={s.submitBtnText}>
                          {submitting === milestone.id ? 'Submitting…' : 'Submit for Review'}
                        </Text>
                      </LinearGradient>
                    </PressableScale>
                  )}
                </PressableScale>
                </Sheet>
              </View>
            );
          })}
          {failed && <LoadFailed what="your milestones" onRetry={reload} />}
          {!failed && milestones.length === 0 && (
            <EmptyState
              icon="flag-outline"
              title="No Milestones"
              subtitle="Milestones will appear here once campaigns are set up."
            />
          )}
        </View>
      </ScrollView>

      <SealWatch heldMinor={heldMinor} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  campaignCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, padding: spacing.xl, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.xl },
  campaignName: { fontSize: 18, fontWeight: '800', color: palette.text },
  campaignNote: { color: palette.textFaint, fontSize: 12, marginTop: 2 },
  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg },
  progressBar: { flex: 1, height: 8, backgroundColor: palette.surfaceHigh, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: palette.mint },
  progressText: { fontSize: 13, fontWeight: '700', color: palette.mint },
  campaignStats: { flexDirection: 'row', marginTop: spacing.lg },
  campaignStat: { flex: 1, alignItems: 'center' },
  campaignStatValue: { fontSize: 16, fontWeight: '800' },
  campaignStatLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  timeline: { paddingHorizontal: spacing.lg },
  timelineItem: { flexDirection: 'row', gap: spacing.md },
  timelineLeft: { alignItems: 'center', width: 30 },
  timelineDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  timelineLine: { width: 2, flex: 1, marginVertical: spacing.xs },
  sheetGap: { flex: 1, marginBottom: spacing.md },
  milestoneCard: { padding: spacing.lg },

  milestoneHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  milestoneTitle: { fontSize: 14.5, fontWeight: '700', color: onPaper.primary },
  milestoneSub: { fontSize: 11.5, color: onPaper.secondary, marginTop: 4, maxWidth: '86%', lineHeight: 16 },
  milestoneAmount: { fontSize: 14.5, fontWeight: '800' },
  milestoneDate: { fontSize: 10.5, color: onPaper.faint, marginTop: 3 },
  deliverables: { marginTop: spacing.md },
  delRule: { marginBottom: spacing.md },
  delTitle: { fontSize: 9, fontWeight: '800', color: onPaper.faint, letterSpacing: 1.3, marginBottom: spacing.sm },
  delRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  delText: { fontSize: 12, color: onPaper.secondary, flex: 1, lineHeight: 17 },
  delTextDone: { textDecorationLine: 'line-through', color: onPaper.faint },
  submitBtn: { marginTop: spacing.md, borderRadius: radius.lg, overflow: 'hidden' },
  submitBtnGrad: { paddingVertical: 10, alignItems: 'center', borderRadius: radius.lg },
  submitBtnText: { fontSize: 13, fontWeight: '700', color: palette.onPrimary },
});

export default function MilestonesScreen() {
  return (
          <MilestonesScreenContent />
  );
}
