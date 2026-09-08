import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rule, Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';
import { alpha, figure, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { api, DeliverableVersion, Milestone, MilestoneStatus } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { useAuth } from '@/lib/auth';
import { money, fromMinor } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * The middle of the deal, which had no screen at all.
 *
 * Negotiation, escrow, payment, review and reputation all had a way in from
 * the app. The step between them — a creator actually delivering the work and
 * a brand actually accepting it — did not: `submitMilestone`, `approveMilestone`
 * and `requestRevision` existed on the client and nothing called any of them.
 * So a deal could be agreed and funded, and then stopped dead.
 *
 * Both parties use this screen. Which actions appear comes from the milestone's
 * status and who is looking, mirroring the server's state machine rather than
 * guessing at it — the server refuses an illegal transition regardless, and
 * showing a button that always fails is its own kind of lie.
 */

const STATUS: Record<MilestoneStatus, { label: string; colour: string; icon: any }> = {
  PENDING: { label: 'Not started', colour: palette.textDim, icon: 'ellipse-outline' },
  IN_PROGRESS: { label: 'In progress', colour: palette.blue, icon: 'construct-outline' },
  SUBMITTED: { label: 'Awaiting review', colour: palette.amber, icon: 'time-outline' },
  REVISION_REQUESTED: { label: 'Changes requested', colour: palette.amber, icon: 'arrow-undo' },
  APPROVED: { label: 'Approved', colour: palette.mint, icon: 'checkmark-circle' },
  PAID: { label: 'Paid', colour: palette.mint, icon: 'cash-outline' },
};


/*
  The same states on paper — matching app/milestones.tsx exactly, because a
  creator moves between the list and this screen and a state must not change
  its weight on the way. Revision takes the seal: it is the only one that means
  something came back.
*/
const paperStatus: Record<string, { tone: string; heavy: boolean }> = {
  PENDING: { tone: onPaper.faint, heavy: false },
  IN_PROGRESS: { tone: onPaper.primary, heavy: true },
  SUBMITTED: { tone: onPaper.secondary, heavy: false },
  REVISION_REQUESTED: { tone: identity.seal, heavy: true },
  APPROVED: { tone: onPaper.secondary, heavy: false },
  PAID: { tone: onPaper.secondary, heavy: false },
};

export default function MilestoneScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { milestoneId, campaignId } = useLocalSearchParams<{
    milestoneId?: string;
    campaignId?: string;
  }>();

  const [milestone, setMilestone] = useState<Milestone | null>(null);
  const [versions, setVersions] = useState<DeliverableVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [showNotes, setShowNotes] = useState(false);

  const load = useCallback(async () => {
    if (!milestoneId || !campaignId) {
      setError('This milestone is missing an id — open it again from the campaign.');
      setLoading(false);
      return;
    }
    try {
      // There is no single-milestone endpoint; the campaign's list is already
      // scoped to what the caller may see, so the row comes from there.
      const [all, history] = await Promise.all([
        api.getCampaignMilestones(campaignId),
        api.getDeliverables(milestoneId).catch(() => [] as DeliverableVersion[]),
      ]);
      const found = all.find((m) => m.id === milestoneId) ?? null;
      if (!found) {
        setError('That milestone is not on this campaign, or is not yours to see.');
      } else {
        setError(null);
      }
      setMilestone(found);
      setVersions(history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this milestone.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [milestoneId, campaignId]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await fn();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', success);
      setNotes('');
      setShowNotes(false);
      await load();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'That did not go through', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  /**
   * Uploads the work, then submits it.
   *
   * Two steps on purpose: the file goes to storage first and the milestone is
   * only submitted once there is something to point at. Submitting a URL that
   * failed to upload would move the milestone into review with nothing to
   * review.
   */
  const submitWork = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.9,
    });
    if (picked.canceled || !picked.assets?.[0]) return;

    const asset = picked.assets[0];
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const uploaded = await api.uploadFile(asset.uri, asset.mimeType ?? 'image/jpeg');
      await api.submitMilestone(milestoneId!, uploaded.url);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(
        'success',
        versions.length > 0 ? `Version ${versions.length + 1} submitted` : 'Work submitted',
        'The brand has been notified.',
      );
      await load();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'Could not submit', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={[s.container, s.centre]}>
        <ScreenTitle hidden>Milestone</ScreenTitle>
        <Loading color={palette.primary} />
      </View>
    );
  }

  if (error || !milestone) {
    return (
      <View style={[s.container, s.centre, { padding: 32 }]}>
        <ScreenTitle hidden>Milestone</ScreenTitle>
        <Ionicons name="alert-circle-outline" size={30} color={palette.amber} />
        <Text style={s.errorText}>{error}</Text>
        <PressableScale onPress={() => router.back()} style={s.ghostBtn}>
          <Text style={s.ghostBtnText}>Go back</Text>
        </PressableScale>
      </View>
    );
  }

  const status = STATUS[milestone.status] ?? STATUS.PENDING;
  const ps = paperStatus[milestone.status] ?? paperStatus.PENDING;
  const isCreator = milestone.creatorId === user?.id;
  // Anyone on this campaign who is not the assigned creator is the brand side;
  // the server decides for real, this only decides what to show.
  const isBrand = !isCreator;

  const canStart = isCreator && milestone.status === 'PENDING';
  const canSubmit =
    isCreator && ['IN_PROGRESS', 'REVISION_REQUESTED', 'PENDING'].includes(milestone.status);
  const canReview = isBrand && milestone.status === 'SUBMITTED';

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenTitle hidden>Milestone</ScreenTitle>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle} numberOfLines={1}>
          Milestone
        </ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={palette.textDim}
          />
        }>
        {/*
          The milestone itself prints; the buttons under it do not.

          This is the wallet's split on a detail screen: what the milestone IS
          and where it stands is a record, and Start / Submit are the app
          asking you to do something. Putting the actions on the paper would
          make the document argue with you.
        */}
        <Sheet lifted style={s.doc}>
        <View style={s.badge}>
          <Ionicons name={status.icon} size={14} color={ps.tone} />
          <Text style={[s.badgeText, { color: ps.tone, fontWeight: ps.heavy ? '800' : '600' }]}>
            {status.label.toUpperCase()}
          </Text>
        </View>

        <Text style={s.title}>{milestone.title}</Text>
        <Text style={[s.amount, figure]}>{money(fromMinor(Number(milestone.amount)))}</Text>
        {!!milestone.description && <Text style={s.description}>{milestone.description}</Text>}

        <View style={s.metaRow}>
          {!!milestone.dueDate && (
            <Meta icon="calendar-outline" text={`Due ${shortDate(milestone.dueDate)}`} />
          )}
          {milestone.revisionCount > 0 && (
            <Meta icon="repeat" text={`${milestone.revisionCount} revision${milestone.revisionCount === 1 ? '' : 's'}`} />
          )}
          {versions.length > 0 && (
            <Meta icon="layers-outline" text={`${versions.length} version${versions.length === 1 ? '' : 's'}`} />
          )}
        </View>

        {milestone.status === 'REVISION_REQUESTED' && !!milestone.revisionNotes && (
          <View style={s.callout}>
            <Text style={s.calloutLabel}>CHANGES REQUESTED</Text>
            <Text style={s.calloutText}>{milestone.revisionNotes}</Text>
          </View>
        )}

        {milestone.status === 'APPROVED' && (
          <View style={s.callout}>
            {/* Approved is good news, but on paper it is still just the state
                the document is in — so it takes secondary ink, and the seal
                stays with the one callout that means something came back. */}
            <Text style={[s.calloutLabel, { color: onPaper.secondary }]}>APPROVED</Text>
            <Text style={s.calloutText}>
              {isCreator
                ? 'Payment is released against approved work. It will appear in your balance once the brand releases it.'
                : 'Release the payment for this milestone from the campaign screen.'}
            </Text>
          </View>
        )}
        </Sheet>

        {/* ── Actions ────────────────────────────────────────────────── */}
        {canStart && (
          <PressableScale
            style={[s.btn, s.btnGhost]}
            disabled={busy}
            onPress={() => act(() => api.startMilestone(milestone.id), 'Marked as in progress')}>
            <Text style={s.btnGhostText}>Start working on this</Text>
          </PressableScale>
        )}

        {canSubmit && (
          <PressableScale style={[s.btn, s.btnPrimary]} disabled={busy} onPress={submitWork}>
            {busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={s.btnPrimaryText}>
                {milestone.status === 'REVISION_REQUESTED' ? 'Submit a new version' : 'Submit your work'}
              </Text>
            )}
          </PressableScale>
        )}

        {canReview && !showNotes && (
          <>
            <PressableScale
              style={[s.btn, s.btnPrimary]}
              disabled={busy}
              onPress={() => act(() => api.approveMilestone(milestone.id), 'Work approved')}>
              <Text style={s.btnPrimaryText}>Approve this work</Text>
            </PressableScale>
            <PressableScale style={[s.btn, s.btnGhost]} disabled={busy} onPress={() => setShowNotes(true)}>
              <Text style={s.btnGhostText}>Request changes</Text>
            </PressableScale>
          </>
        )}

        {canReview && showNotes && (
          <View style={s.notesBox}>
            <Text style={s.notesLabel}>What needs changing?</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Be specific — this is what the creator works from."
              placeholderTextColor={palette.textGhost}
              multiline
              style={s.notesInput}
              accessibilityLabel="Revision notes"
            />
            <Text style={s.notesHint}>
              Saved against this version, so it is still readable after the next one arrives.
            </Text>
            <View style={s.notesActions}>
              <PressableScale
                style={[s.btn, s.btnPrimary, { flex: 1 }]}
                disabled={busy || notes.trim().length < 3}
                onPress={() => act(() => api.requestRevision(milestone.id, notes.trim()), 'Sent back for changes')}>
                <Text style={s.btnPrimaryText}>Send</Text>
              </PressableScale>
              <PressableScale style={[s.btn, s.btnGhost, { flex: 1 }]} onPress={() => setShowNotes(false)}>
                <Text style={s.btnGhostText}>Cancel</Text>
              </PressableScale>
            </View>
          </View>
        )}

        {!canStart && !canSubmit && !canReview && (
          <Text style={s.waiting}>
            {milestone.status === 'SUBMITTED' && isCreator
              ? 'Submitted. Waiting for the brand to review it.'
              : milestone.status === 'PAID'
                ? 'This milestone is finished and paid.'
                : 'Nothing to do here right now.'}
          </Text>
        )}

        {versions.length > 0 && (
          <PressableScale
            style={s.historyLink}
            onPress={() =>
              router.push({
                pathname: '/deliverable-history',
                params: { milestoneId: milestone.id, title: milestone.title },
              })
            }>
            <Ionicons name="layers-outline" size={16} color={palette.primary} />
            <Text style={s.historyText}>
              See all {versions.length} submission{versions.length === 1 ? '' : 's'}
            </Text>
          </PressableScale>
        )}

        {/* Notes against a moment in the latest draft. `reviewComments` is one
            string for a whole version, which cannot say "the logo is cut off
            at 0:14 and the price is wrong at 0:31" — two problems in two
            places that a creator would otherwise find by scrubbing. */}
        {versions.length > 0 && (
          <PressableScale
            style={s.historyLink}
            accessibilityRole="button"
            accessibilityLabel="Notes on the latest draft"
            onPress={() =>
              router.push({
                pathname: '/draft-notes',
                params: { deliverableId: versions[0].id },
              })
            }>
            <Ionicons name="chatbox-ellipses-outline" size={16} color={palette.primary} />
            <Text style={s.historyText}>Notes on the latest draft</Text>
          </PressableScale>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Meta({ icon, text }: { icon: any; text: string }) {
  return (
    <View style={s.meta}>
      <Ionicons name={icon} size={13} color={palette.textDim} />
      <Text style={s.metaText}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  errorText: { color: palette.textMuted, fontSize: 15, textAlign: 'center', marginTop: spacing.md },
  ghostBtn: { marginTop: spacing.lg, paddingVertical: 10, paddingHorizontal: 18 },
  ghostBtnText: { color: palette.primary, fontSize: 15, fontWeight: '600' },

  doc: { padding: spacing.xl, marginBottom: spacing.lg },
  // No pill. On paper a state is stamped in ink at the weight it deserves.
  badge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeText: { fontSize: 9.5, letterSpacing: 1.1 },
  title: { color: onPaper.primary, fontSize: 24, fontWeight: '800', marginTop: spacing.md, lineHeight: 30 },
  amount: { color: onPaper.primary, fontSize: 30, fontWeight: '800', marginTop: 6 },
  description: { color: onPaper.secondary, fontSize: 14, lineHeight: 21, marginTop: 12 },

  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 14 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { color: onPaper.secondary, fontSize: 12 },

  // Not a tinted box on the paper. A rule opens it, the way a document opens
  // a section — and the label carries the state's own tone.
  callout: { marginTop: spacing.xl, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: onPaper.rule },
  calloutLabel: { color: identity.seal, fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
  calloutText: { color: onPaper.secondary, fontSize: 14, lineHeight: 21, marginTop: 7 },

  btn: { paddingVertical: 15, borderRadius: radius.md, alignItems: 'center', marginTop: 14 },
  btnPrimary: { backgroundColor: palette.primary },
  btnPrimaryText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
  btnGhost: { backgroundColor: palette.fill },
  btnGhostText: { color: palette.textMuted, fontSize: 15, fontWeight: '600' },

  notesBox: { marginTop: 18 },
  notesLabel: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  notesInput: {
    marginTop: spacing.sm,
    padding: 14,
    minHeight: 100,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
    color: palette.text,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  notesHint: { color: palette.textGhost, fontSize: 12, marginTop: 6 },
  notesActions: { flexDirection: 'row', gap: 10 },

  waiting: { color: palette.textDim, fontSize: 14, textAlign: 'center', marginTop: 26, lineHeight: 21 },
  historyLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 26 },
  historyText: { color: palette.primary, fontSize: 14, fontWeight: '600' },
});
