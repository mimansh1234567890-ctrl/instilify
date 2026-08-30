import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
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

import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { api, ApiError, Offer } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { useAuth } from '@/lib/auth';
import { money, parseMoney, toMinor, fromMinor } from '@/lib/money';
import { useRole } from '@/lib/useRole';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * Where the price is actually agreed.
 *
 * This whole conversation used to happen in chat: unstructured, binding on
 * nobody, and disconnected from the escrow — so the number the two sides said
 * and the number the brand funded were unrelated. Here every offer is a row
 * with an amount and a status, only one is ever live, and the accepted one is
 * what the escrow must fund.
 *
 * Both parties use this same screen. Which buttons appear depends on who made
 * the live offer, because you cannot accept your own.
 */
export default function NegotiateScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ applicationId?: string; title?: string }>();
  const applicationId = params.applicationId ?? '';

  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const { canRunCampaigns } = useRole();
  const [refreshing, setRefreshing] = useState(false);
  const [application, setApplication] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!applicationId) {
      setError('This application is missing an id — open it again from the campaign.');
      setLoading(false);
      return;
    }
    try {
      setOffers(await api.getOffers(applicationId));
      // The campaign this negotiation belongs to, so a settled price has
      // somewhere to send both parties. Best-effort: a failure here must not
      // break the negotiation itself.
      try {
        const app: any = await api.getApplication(applicationId);
        setApplication(app);
      } catch {
        // Reading it also marks it VIEWED for the brand; neither is essential.
      }
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 404
          ? 'This negotiation is not yours to see.'
          : err instanceof Error
            ? err.message
            : 'Could not load the negotiation.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applicationId]);

  /**
   * Reloaded whenever the screen comes back into view.
   *
   * Everything loaded on mount only, so with both apps open the other side's
   * action was invisible: a creator accepted and the brand's campaign still
   * said NEGOTIATING with no Fund button until the screen was destroyed and
   * remounted. There was not a single `useFocusEffect` in the app.
   */
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // There is only ever one live offer — the server supersedes the previous one
  // in the same transaction as the new one.
  const live = offers.find((o) => o.status === 'PENDING') ?? null;
  const mine = live?.proposedById === user?.id;
  const settled = offers.find((o) => o.status === 'ACCEPTED') ?? null;
  const campaignId = application?.campaign?.id ?? application?.campaignId ?? null;

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await fn();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', success);
      setAmount('');
      setMessage('');
      await load();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'That did not go through', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const propose = () => {
    const rupees = parseMoney(amount);
    if (rupees <= 0) {
      showToast('error', 'Enter an amount', 'A counter-offer needs a number.');
      return;
    }
    // The field collects rupees; the server speaks paise. Sending the raw
    // number would quote a hundredth of the real ask.
    act(
      () =>
        api.proposeOffer(applicationId, {
          amount: toMinor(rupees),
          message: message.trim() || undefined,
        }),
      live ? 'Counter-offer sent' : 'Offer sent',
    );
  };

  if (loading) {
    return (
      <View style={[s.container, s.centre]}>
        <Loading color={palette.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle} numberOfLines={1}>
          {params.title || 'Negotiation'}
        </ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      {error ? (
        <View style={[s.centre, { flex: 1, padding: 32 }]}>
          <Ionicons name="alert-circle-outline" size={30} color={palette.amber} />
          <Text style={s.errorText}>{error}</Text>
          <PressableScale onPress={() => router.back()} style={s.ghostBtn}>
            <Text style={s.ghostBtnText}>Go back</Text>
          </PressableScale>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 24 }}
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
          {settled ? (
            <>
              <View style={s.agreed}>
                <Ionicons name="checkmark-circle" size={20} color={palette.mint} />
                <View style={{ flex: 1 }}>
                  <Text style={s.agreedLabel}>Agreed price</Text>
                  <Text style={s.agreedAmount}>{money(fromMinor(Number(settled.amount)))}</Text>
                  <Text style={s.agreedNote}>
                    The escrow is funded at exactly this amount. Nothing is released until the work
                    is approved.
                  </Text>
                </View>
              </View>

              {/**
                * Somewhere to go next.
                *
                * This screen ended here: a settled price, a sentence about
                * escrow, and no button. Both parties had to guess the next URL
                * — the brand to fund, the creator to find the work — so the
                * moment a deal was agreed was the moment the app stopped
                * helping.
                */}
              {!!campaignId && (
                <PressableScale
                  style={s.nextBtn}
                  onPress={() =>
                    router.push({ pathname: '/campaign-detail', params: { id: String(campaignId) } })
                  } accessibilityLabel="Send counter offer">
                  <Ionicons name="arrow-forward-circle" size={18} color="#fff" />
                  <Text style={s.nextBtnText}>
                    {canRunCampaigns ? 'Go to campaign to fund it' : 'Open the campaign'}
                  </Text>
                </PressableScale>
              )}
            </>
          ) : live ? (
            <View style={s.liveCard}>
              <Text style={s.liveLabel}>
                {mine ? 'Your offer — waiting on them' : 'On the table for you'}
              </Text>
              <Text style={s.liveAmount}>{money(fromMinor(Number(live.amount)))}</Text>
              {!!live.message && <Text style={s.liveMessage}>{live.message}</Text>}
              {!!live.expiresAt && (
                <Text style={s.expiry}>Expires {shortDate(live.expiresAt)}</Text>
              )}

              <View style={s.actions}>
                {mine ? (
                  <PressableScale
                    style={[s.btn, s.btnGhost]}
                    disabled={busy}
                    onPress={() => act(() => api.withdrawOffer(live.id), 'Offer withdrawn')}>
                    <Text style={s.btnGhostText}>Withdraw</Text>
                  </PressableScale>
                ) : (
                  <>
                    <PressableScale
                      style={[s.btn, s.btnPrimary]}
                      disabled={busy}
                      onPress={() => act(() => api.acceptOffer(live.id), 'Price agreed')}>
                      <Text style={s.btnPrimaryText}>Accept</Text>
                    </PressableScale>
                    <PressableScale
                      style={[s.btn, s.btnGhost]}
                      disabled={busy}
                      onPress={() => act(() => api.rejectOffer(live.id), 'Offer declined')}>
                      <Text style={s.btnGhostText}>Decline</Text>
                    </PressableScale>
                  </>
                )}
              </View>
            </View>
          ) : (
            <View style={s.emptyCard}>
              <Text style={s.emptyTitle}>No offer on the table</Text>
              <Text style={s.emptyBody}>Open one below. Either side can start.</Text>
            </View>
          )}

          {!settled && (
            <View style={s.composer}>
              <Text style={s.composerLabel}>{live ? 'Counter with' : 'Your offer'}</Text>
              <View style={s.amountRow}>
                <Text style={s.currency}>₹</Text>
                <TextInput
                  value={amount}
                  onChangeText={setAmount}
                  placeholder="0"
                  placeholderTextColor={palette.textGhost}
                  keyboardType="decimal-pad"
                  style={s.amountInput}
                  accessibilityLabel="Offer amount in rupees"
                />
              </View>
              <TextInput
                value={message}
                onChangeText={setMessage}
                placeholder="Why this number (optional)"
                placeholderTextColor={palette.textGhost}
                multiline
                style={s.messageInput}
                accessibilityLabel="Message with your offer"
              />
              <PressableScale
                style={[s.btn, s.btnPrimary, busy && s.btnDisabled]}
                disabled={busy}
                onPress={propose}>
                {busy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={s.btnPrimaryText}>{live ? 'Send counter-offer' : 'Send offer'}</Text>
                )}
              </PressableScale>
              {!!live && (
                <Text style={s.supersedeNote}>
                  Countering replaces the offer above. Only one can be live at a time.
                </Text>
              )}
            </View>
          )}

          <Text style={s.historyHeading}>History</Text>
          {offers.map((o) => (
            <View key={o.id} style={s.historyRow}>
              <View style={[s.dot, statusDot(o.status)]} />
              <View style={{ flex: 1 }}>
                <Text style={s.historyAmount}>
                  {money(fromMinor(Number(o.amount)))}
                  <Text style={s.historyWho}>
                    {'  '}
                    {o.proposedById === user?.id ? 'you' : (o.proposedBy?.name ?? 'them')}
                  </Text>
                </Text>
                {!!o.message && <Text style={s.historyMessage}>{o.message}</Text>}
                <Text style={s.historyStatus}>
                  {STATUS_LABEL[o.status]} · {shortDate(o.createdAt)}
                </Text>
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}

const STATUS_LABEL: Record<Offer['status'], string> = {
  PENDING: 'On the table',
  ACCEPTED: 'Accepted',
  REJECTED: 'Declined',
  COUNTERED: 'Superseded by a counter',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
};

function statusDot(status: Offer['status']) {
  if (status === 'ACCEPTED') return { backgroundColor: palette.mint };
  if (status === 'PENDING') return { backgroundColor: palette.primary };
  if (status === 'REJECTED') return { backgroundColor: palette.danger };
  return { backgroundColor: palette.textGhost };
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  errorText: { color: palette.textMuted, fontSize: 15, textAlign: 'center', marginTop: spacing.md },
  ghostBtn: { marginTop: spacing.lg, paddingVertical: 10, paddingHorizontal: 18 },
  ghostBtnText: { color: palette.primary, fontSize: 15, fontWeight: '600' },

  agreed: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: alpha(palette.mint, 0.08),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha(palette.mint, 0.25),
  },
  agreedLabel: { color: palette.mint, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  agreedAmount: { color: palette.text, fontSize: 28, fontWeight: '800', marginTop: 2 },
  nextBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    marginTop: 14, paddingVertical: 14, borderRadius: radius.md, backgroundColor: palette.primary,
  },
  nextBtnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
  agreedNote: { color: palette.textDim, fontSize: 12, lineHeight: 18, marginTop: 6 },

  liveCard: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.borderStrong,
  },
  liveLabel: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  liveAmount: { color: palette.text, fontSize: 32, fontWeight: '800', marginTop: spacing.xs },
  liveMessage: { color: palette.textMuted, fontSize: 14, lineHeight: 21, marginTop: spacing.sm },
  expiry: { color: palette.amber, fontSize: 12, marginTop: spacing.sm },
  actions: { flexDirection: 'row', gap: 10, marginTop: spacing.lg },

  emptyCard: {
    padding: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
    alignItems: 'center',
  },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  emptyBody: { color: palette.textDim, fontSize: 13, marginTop: spacing.xs },

  composer: { marginTop: spacing.xl },
  composerLabel: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.sm,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
  },
  currency: { color: palette.textDim, fontSize: 22, fontWeight: '700' },
  amountInput: { flex: 1, color: palette.text, fontSize: 26, fontWeight: '700', paddingVertical: 14 },
  messageInput: {
    marginTop: 10,
    padding: 14,
    minHeight: 76,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
    color: palette.text,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  supersedeNote: { color: palette.textDim, fontSize: 12, textAlign: 'center', marginTop: 10 },

  btn: { flex: 1, paddingVertical: 14, borderRadius: radius.md, alignItems: 'center', marginTop: spacing.md },
  btnPrimary: { backgroundColor: palette.primary },
  btnPrimaryText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
  btnGhost: { backgroundColor: palette.fill },
  btnGhostText: { color: palette.textMuted, fontSize: 15, fontWeight: '600' },
  btnDisabled: { opacity: 0.6 },

  historyHeading: {
    color: palette.textDim,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginTop: 28,
    marginBottom: 10,
  },
  historyRow: { flexDirection: 'row', gap: spacing.md, paddingVertical: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  historyAmount: { color: palette.text, fontSize: 15, fontWeight: '700' },
  historyWho: { color: palette.textDim, fontSize: 13, fontWeight: '500' },
  historyMessage: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: 2 },
  historyStatus: { color: palette.textGhost, fontSize: 12, marginTop: 2 },
});
