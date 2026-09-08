import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, RefreshControl, Share, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { alpha, figure, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { EmptyState } from '@/components/EmptyState';
import { api, type EarningsProof } from '@/lib/api';
import { fromMinor } from '@/lib/money';
import { useAuth } from '@/lib/auth';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * What Instilify can say about you that no other platform can.
 *
 * ── Why this screen exists ─────────────────────────────────────────────
 *
 * The server has been able to issue a signed, publicly verifiable statement of
 * a creator's settled earnings for some time — `POST /earnings/proofs`, and a
 * public page at `/proof/:id` that anyone can open without a login. There is a
 * public creator card at `/c/:handle` too. Both are finished, both are covered
 * by live verification runs, and until now **nothing in the product linked to
 * either of them**. A creator could not see, issue, or share the one document
 * this platform is uniquely able to produce.
 *
 * Meanwhile the screen that looks like it does this job — the media kit —
 * renders a follower count and an engagement rate that come from nowhere. No
 * social account is connected, no API is called, and the numbers are literals
 * in the file. That is the exact inversion this screen corrects: the product
 * was showing reach it had never verified while hiding money it had witnessed
 * every rupee of.
 *
 * ── What it deliberately is not ────────────────────────────────────────
 *
 * Not a media kit: it claims no audience, because Instilify cannot see one.
 * Not the creator score: that is one number and its working, and it lives at
 * `creator-score`. Not a portfolio: that model was removed in Phase 0 precisely
 * because self-asserted work is not evidence.
 *
 * It is a record. Every figure on it was produced by money moving through an
 * escrow this platform held, against work a brand approved. That is the whole
 * claim, and it is the reason the claim is worth anything.
 */
export default function ProofScreen() {
  const router = useRouter();
  const { user } = useAuth();

  const [proofs, setProofs] = useState<EarningsProof[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [issuing, setIssuing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setProofs(await api.myEarningsProofs());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your record.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  /**
   * A closed period only.
   *
   * Last month, not this one: a proof covering a period still running would
   * change after it was shared, and a document that can change is not proof.
   */
  const lastMonth = () => {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    return { start, end };
  };

  const issue = async () => {
    const { start, end } = lastMonth();
    setIssuing(true);
    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const proof = await api.issueEarningsProof(start.toISOString(), end.toISOString());
      setProofs((p) => [proof, ...(p ?? []).filter((x) => x.id !== proof.id)]);
      showToast('success', 'Proof issued', `${monthLabel(start)} is now verifiable by anyone with the link.`);
    } catch (err) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'Could not issue it', err instanceof Error ? err.message : 'Try again in a moment.');
    } finally {
      setIssuing(false);
    }
  };

  const share = async (proof: EarningsProof) => {
    await Share.share({
      message: api.publicUrl(proof.sharePath),
      title: `Verified Instilify earnings — ${monthLabel(new Date(proof.periodStart))}`,
    });
  };

  const revoke = async (proof: EarningsProof) => {
    try {
      const updated = await api.revokeEarningsProof(proof.id);
      setProofs((p) => (p ?? []).map((x) => (x.id === proof.id ? updated : x)));
      showToast('info', 'Withdrawn', 'The link now says the proof was withdrawn, rather than going dead.');
    } catch (err) {
      showToast('error', 'Could not withdraw it', err instanceof Error ? err.message : 'Try again.');
    }
  };

  const live = (proofs ?? []).filter((p) => !p.revokedAt);

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} hitSlop={12} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Your record</ScreenTitle>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.primary} />}
      >
        {/*
          The claim, stated before any number.

          A reader who does not understand what makes these figures different
          from a screenshot has no reason to treat them differently, so the
          distinction is the first thing on the page rather than a footnote.
        */}
        <View style={s.claim}>
          <Text style={s.claimTitle}>Money you were actually paid</Text>
          <Text style={s.claimBody}>
            Every figure here comes from money released out of an escrow Instilify held, against work a
            brand approved. Nothing is self-reported and nothing counts until it settles.
          </Text>
          <View style={s.claimExcludes}>
            {['Follower counts', 'Reach or engagement', 'Unsettled money'].map((x) => (
              <View key={x} style={s.excludeRow}>
                <Ionicons name="remove-circle-outline" size={13} color={palette.textFaint} />
                <Text style={s.excludeText}>{x} — not included, because we cannot see it</Text>
              </View>
            ))}
          </View>
        </View>

        {/* The public card. Already live; simply never reachable until now. */}
        {user?.handle ? (
          <PressableScale
            style={s.cardRow}
            onPress={() => Share.share({ message: api.publicUrl(`/c/${user.handle}`) })}
            accessibilityRole="button"
            accessibilityLabel="Share your public creator card"
          >
            <View style={s.cardIcon}>
              <Ionicons name="id-card-outline" size={18} color={palette.primaryLight} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>Your public card</Text>
              <Text style={s.cardSub}>instilify.com/c/{user.handle} — opens without a login</Text>
            </View>
            <Ionicons name="share-outline" size={18} color={palette.textDim} />
          </PressableScale>
        ) : null}

        <View style={s.sectionHead}>
          <Text style={s.sectionTitle}>Earnings proofs</Text>
          {live.length > 0 ? <Text style={s.sectionCount}>{live.length} live</Text> : null}
        </View>

        {error ? (
          <View style={s.errorBox}>
            <Ionicons name="alert-circle-outline" size={18} color={palette.danger} />
            <Text style={s.errorText}>{error}</Text>
            <PressableScale onPress={load} accessibilityRole="button">
              <Text style={s.retry}>Retry</Text>
            </PressableScale>
          </View>
        ) : proofs === null ? (
          <View style={s.loading}>
            <Loading color={palette.primary} />
            <Text style={s.loadingText}>Reading your settled deals…</Text>
          </View>
        ) : proofs.length === 0 ? (
          <EmptyState
            icon="ribbon-outline"
            title="Nothing to prove yet"
            subtitle="Once a brand approves your work and the money settles, you can issue a proof for that month and send it to anyone — a landlord, an accountant, another brand."
          />
        ) : (
          proofs.map((p) => <ProofRow key={p.id} proof={p} onShare={share} onRevoke={revoke} />)
        )}

        {/*
          Issuing is the primary action, and it is deliberately for last month
          rather than a date picker. A period that has not closed can still
          change, and a proof that can change is not one.
        */}
        <PressableScale
          style={[s.issue, issuing && s.issueBusy]}
          onPress={issue}
          disabled={issuing}
          accessibilityRole="button"
          accessibilityLabel={`Issue a proof for ${monthLabel(lastMonth().start)}`}
        >
          {issuing ? (
            <ActivityIndicator color={palette.text} />
          ) : (
            <>
              <Ionicons name="shield-checkmark-outline" size={18} color={palette.text} />
              <Text style={s.issueText}>Issue proof for {monthLabel(lastMonth().start)}</Text>
            </>
          )}
        </PressableScale>
        <Text style={s.issueNote}>
          Covers a closed month only. Issuing the same month twice returns the document you already have.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/** One issued document, and what a reader of it would see. */
function ProofRow({
  proof, onShare, onRevoke,
}: {
  proof: EarningsProof;
  onShare: (p: EarningsProof) => void;
  onRevoke: (p: EarningsProof) => void;
}) {
  const revoked = Boolean(proof.revokedAt);
  /* Through the one conversion everything else uses, so a change to how
     minor units are handled reaches this too. */
  const gross = fromMinor(Number(proof.grossPaise));

  return (
    <Sheet style={s.proof}>
      {/*
        A withdrawn proof is a VOIDED DOCUMENT, so it is stamped rather than
        faded out.

        It used to become a dashed, transparent outline — the visual language of
        something not yet real, a placeholder, a dotted drop zone. But this
        document WAS real: it was issued, it was shared, and the link a brand is
        holding still resolves and still answers. Erasing it from the page tells
        the creator it never existed; stamping it tells them what actually
        happened, which is also what the note at the bottom says in words.
      */}
      {revoked && (
        <View style={s.stamp} pointerEvents="none">
          <Text style={s.stampText}>WITHDRAWN</Text>
        </View>
      )}

      <View style={s.proofTop}>
        <Text style={[s.proofPeriod, revoked && s.dim]}>{monthLabel(new Date(proof.periodStart))}</Text>
        {!revoked && (
          <View style={s.verifiedTag}>
            <Ionicons name="checkmark-circle" size={12} color={onPaper.secondary} />
            <Text style={s.verifiedTagText}>VERIFIABLE</Text>
          </View>
        )}
      </View>

      <Text style={[s.proofAmount, figure, revoked && s.dim]}>
        ₹{gross.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
      </Text>

      <Text style={s.proofBasis}>
        {proof.dealCount} {proof.dealCount === 1 ? 'settled deal' : 'settled deals'} · {proof.brandCount}{' '}
        {proof.brandCount === 1 ? 'brand' : 'brands'}
      </Text>

      {!revoked ? (
        <View style={s.proofActions}>
          <PressableScale style={s.action} onPress={() => onShare(proof)} accessibilityRole="button">
            <Ionicons name="share-outline" size={15} color={onPaper.primary} />
            <Text style={s.actionText}>Share link</Text>
          </PressableScale>
          <PressableScale style={s.action} onPress={() => onRevoke(proof)} accessibilityRole="button">
            <Ionicons name="close-circle-outline" size={15} color={onPaper.secondary} />
            <Text style={[s.actionText, { color: onPaper.secondary }]}>Withdraw</Text>
          </PressableScale>
        </View>
      ) : (
        <Text style={s.revokedNote}>
          The link still resolves and says this was withdrawn, so anyone holding it gets an answer.
        </Text>
      )}
    </Sheet>
  );
}

/**
 * Deliberately UTC, and deliberately not through lib/dates.
 *
 * A proof covers a period the server defined in UTC, and the page it links to
 * is public — so the month on it must read the same for the creator who issued
 * it and the brand opening the link from another timezone. Everywhere else,
 * local is right; here it would make two people disagree about which month a
 * payment belongs to.
 */
const monthLabel = (d: Date) =>
  d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  headerTitle: { color: palette.text, fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },

  claim: {
    backgroundColor: palette.surface, borderRadius: radius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: palette.borderStrong, marginBottom: spacing.md,
  },
  claimTitle: { color: palette.text, fontSize: 20, fontWeight: '700', letterSpacing: -0.4, marginBottom: spacing.sm },
  claimBody: { color: palette.textMuted, fontSize: 14, lineHeight: 21 },
  claimExcludes: { marginTop: spacing.md, gap: 6 },
  excludeRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  excludeText: { color: palette.textFaint, fontSize: 12, flex: 1 },

  cardRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: palette.surface, borderRadius: radius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: palette.border, marginBottom: spacing.lg,
  },
  cardIcon: {
    width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: palette.surfaceHigh,
  },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '600' },
  cardSub: { color: palette.textDim, fontSize: 12, marginTop: 2 },

  sectionHead: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: spacing.sm,
  },
  sectionTitle: { color: palette.text, fontSize: 15, fontWeight: '600' },
  sectionCount: { color: palette.textFaint, fontSize: 12 },

  loading: { alignItems: 'center', paddingVertical: spacing.xl, gap: 10 },
  loadingText: { color: palette.textDim, fontSize: 13 },

  errorBox: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: palette.surface, borderRadius: radius.md, padding: spacing.md,
    borderWidth: 1, borderColor: palette.borderStrong,
  },
  errorText: { color: palette.textMuted, fontSize: 13, flex: 1 },
  retry: { color: palette.primaryLight, fontSize: 13, fontWeight: '600' },

  proof: { padding: spacing.lg, marginBottom: spacing.md, overflow: 'hidden' },
  stamp: {
    position: 'absolute', right: -12, top: 34, transform: [{ rotate: '-12deg' }],
    borderWidth: 2.5, borderColor: alpha(identity.seal, 0.45), borderRadius: 4,
    paddingHorizontal: 10, paddingVertical: 4,
  },
  stampText: { fontSize: 15, fontWeight: '900', letterSpacing: 1.6, color: alpha(identity.seal, 0.52) },

  proofTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  proofPeriod: { color: onPaper.secondary, fontSize: 13, fontWeight: '600' },
  dim: { color: onPaper.secondary },
  verifiedTag: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verifiedTagText: { color: onPaper.secondary, fontSize: 9, fontWeight: '800', letterSpacing: 1 },


  // `fontVariant` was already here — the right instinct, before there was a
  // token. `figure` supplies the mono face with it now.
  proofAmount: { color: onPaper.primary, fontSize: 32, fontWeight: '800', marginTop: 10 },
  proofBasis: { color: onPaper.secondary, fontSize: 13, marginTop: 6 },

  proofActions: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actionText: { color: onPaper.primary, fontSize: 13, fontWeight: '700' },
  revokedNote: { color: onPaper.secondary, fontSize: 12, marginTop: 12, lineHeight: 17 },

  issue: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    backgroundColor: palette.primary, borderRadius: radius.lg,
    paddingVertical: 15, marginTop: spacing.lg,
  },
  issueBusy: { opacity: 0.6 },
  issueText: { color: palette.text, fontSize: 15, fontWeight: '600' },
  issueNote: {
    color: palette.textFaint, fontSize: 12, textAlign: 'center',
    marginTop: 10, lineHeight: 17, paddingHorizontal: spacing.md,
  },
});
