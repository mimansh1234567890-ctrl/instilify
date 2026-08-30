import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { api } from '@/lib/api';
import { fromMinor, money } from '@/lib/money';
import { proposalPayload, validateProposal } from '@/lib/proposal';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * A brand approaches a creator.
 *
 * Until now every deal started with the creator: a brand could search, find
 * someone, read their verified record — and then had no way to say so. The
 * only button was a toast.
 *
 * This is deliberately not a new kind of object. It creates an ordinary
 * application with the first offer attached, so from the creator's side it
 * arrives as a negotiation like any other and the whole existing lifecycle —
 * counter, accept, contract, escrow — continues unchanged.
 *
 * A composer rather than a one-tap send, because the thing being sent is a
 * priced commercial offer. Tapping a button on a profile and finding money on
 * the table is not a flow anyone should ship.
 */
export default function SendProposalScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { creatorId, creatorName } = useLocalSearchParams<{ creatorId?: string; creatorName?: string }>();

  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      /**
       * The brand's own campaigns, not the marketplace.
       *
       * This called `getCampaigns({ status: 'ACTIVE' })`, which is the public
       * list — so the picker offered **other brands'** campaigns, and choosing
       * one produced a 403 from an endpoint that only the owner may invite on.
       * A brand with a perfectly good campaign of their own could also be told
       * "No open campaign" simply because page one of the marketplace had none
       * of theirs on it.
       */
      const res: any = await api.getMyCampaigns();
      const all: any[] = res?.campaigns ?? res ?? [];
      // Only the states that can actually take an invitation; the server
      // refuses the rest, and offering them is offering a 400.
      const open = all.filter((c) => c.status === 'ACTIVE' || c.status === 'REVIEW');
      setCampaigns(open);
      if (open.length === 1) setCampaignId(open[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your campaigns.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Reloaded on focus, not only on mount: the brand may have just published a
  // campaign from the empty state and come straight back.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const submit = async () => {
    const draft = { campaignId, amount, message };
    const invalid = validateProposal(draft);
    if (invalid) return setError(invalid);

    setError(null);
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await api.inviteCreator(campaignId!, proposalPayload(draft, String(creatorId)));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Offer sent', `${creatorName ?? 'They'} will see it and can accept or decline.`);
      router.back();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      // The server's answer is the useful one — "you have already approached
      // this creator" tells the brand something a generic failure does not.
      setError(err instanceof Error ? err.message : 'Could not send it. Try again.');
    } finally {
      setBusy(false);
    }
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
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle} numberOfLines={1}>
          Propose to {creatorName ?? 'creator'}
        </ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 32 }}>
        {campaigns.length === 0 ? (
          <View style={s.emptyCard}>
            <Ionicons name="megaphone-outline" size={28} color={palette.textDim} />
            <Text style={s.emptyTitle}>No open campaign</Text>
            <Text style={s.emptyBody}>
              An offer belongs to a campaign — that is what carries the brief, the budget and the
              escrow. Publish one first.
            </Text>
            {/* `replace` dropped this screen and with it the creator we came
                here to approach, so publishing a campaign left the brand back
                at square one with no way to return to them. Pushed instead, so
                going back lands here with `creatorId` intact. */}
            <PressableScale style={s.emptyBtn} onPress={() => router.push('/campaign-new')}>
              <Text style={s.emptyBtnText}>Create a campaign</Text>
            </PressableScale>
          </View>
        ) : (
          <>
            <Text style={s.label}>Which campaign?</Text>
            {campaigns.map((c) => {
              const picked = campaignId === c.id;
              return (
                <PressableScale
                  key={c.id}
                  style={[s.option, picked && s.optionPicked]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setCampaignId(c.id);
                    setError(null);
                  }}>
                  <Ionicons
                    name={picked ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={picked ? palette.primary : palette.textDim}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={s.optionLabel} numberOfLines={1}>
                      {c.title}
                    </Text>
                    <Text style={s.optionHint}>
                      Budget {money(fromMinor(Number(c.budgetTotal ?? 0)))}
                    </Text>
                  </View>
                </PressableScale>
              );
            })}

            <Text style={s.label}>What are you offering?</Text>
            <View style={s.amountRow}>
              <Text style={s.currency}>₹</Text>
              <TextInput
                value={amount}
                onChangeText={(v) => {
                  setAmount(v);
                  setError(null);
                }}
                placeholder="0"
                placeholderTextColor={palette.textGhost}
                keyboardType="decimal-pad"
                style={s.amountInput}
                accessibilityLabel="Offer amount in rupees"
              />
            </View>
            <Text style={s.hint}>
              An opening offer, not a final price — they can counter, and nothing is funded until
              you both agree.
            </Text>

            <Text style={s.label}>What would you like them to make?</Text>
            <TextInput
              value={message}
              onChangeText={(v) => {
                setMessage(v);
                setError(null);
              }}
              placeholder="One 30s reel for our launch, posted on your profile."
              placeholderTextColor={palette.textGhost}
              multiline
              style={s.messageInput}
              accessibilityLabel="What you are proposing"
            />

            {!!error && (
              <View style={s.errorRow}>
                <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                <Text style={s.errorText}>{error}</Text>
              </View>
            )}

            <PressableScale style={[s.btn, busy && s.btnDisabled]} disabled={busy} onPress={submit}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Send offer</Text>}
            </PressableScale>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },

  emptyCard: { alignItems: 'center', padding: 28, borderRadius: 18, backgroundColor: palette.surface, gap: spacing.sm },
  emptyTitle: { color: palette.text, fontSize: 17, fontWeight: '700' },
  emptyBody: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 20 },
  emptyBtn: { marginTop: spacing.md, paddingVertical: spacing.md, paddingHorizontal: 22, borderRadius: radius.md, backgroundColor: palette.primary },
  emptyBtnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },

  label: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4, marginTop: 22, marginBottom: spacing.sm },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.md, backgroundColor: palette.surface, marginBottom: spacing.sm },
  optionPicked: { backgroundColor: alpha(palette.primary, 0.1) },
  optionLabel: { color: palette.text, fontSize: 15, fontWeight: '600' },
  optionHint: { color: palette.textDim, fontSize: 12, marginTop: 1 },
  amountRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: palette.surface },
  currency: { color: palette.textDim, fontSize: 20, fontWeight: '700' },
  amountInput: { flex: 1, color: palette.text, fontSize: 24, fontWeight: '700', paddingVertical: spacing.md },
  hint: { color: palette.textGhost, fontSize: 12, lineHeight: 18, marginTop: 6 },
  messageInput: {
    padding: 14, minHeight: 110, borderRadius: radius.md, backgroundColor: palette.surface,
    color: palette.text, fontSize: 14, textAlignVertical: 'top',
  },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  errorText: { flex: 1, color: palette.danger, fontSize: 13, lineHeight: 19 },
  btn: { marginTop: 22, paddingVertical: 15, borderRadius: radius.md, backgroundColor: palette.primary, alignItems: 'center' },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
});
