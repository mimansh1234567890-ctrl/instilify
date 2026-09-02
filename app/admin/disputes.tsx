import React, { useMemo, useState } from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { checkAward, toPaise } from '@/lib/disputeAward';
import { fromMinor, money } from '@/lib/money';
import { useServerData } from '@/lib/useServerData';

/**
 * Resolving a dispute: deciding who gets the money that is frozen.
 *
 * The award must dispose of exactly what is still held — the server rejects
 * anything else — and the dispute payload carried no amount, so the only way
 * to learn the figure was to submit a wrong one and read the refusal. The
 * escrow now arrives with the dispute, and this screen does the arithmetic in
 * front of the operator rather than letting them discover it in an error.
 *
 * The two amounts do different things and the copy says which: the creator's
 * share lands immediately, the brand's goes back through the provider and
 * arrives when the provider confirms it. An operator splitting money should
 * not have to know that from somewhere else.
 */

type Dispute = {
  id: string;
  status: string;
  reason: string;
  createdAt: string;
  resolution: string;
  amountBrand: number | null;
  amountCreator: number | null;
  filer: { name: string; handle: string } | null;
  target: { name: string; handle: string } | null;
  campaign: { title: string } | null;
  escrow: {
    status: string;
    amount: number;
    platformFee: number;
    creatorAmount: number;
    releasedAmount: number;
    currency: string;
  } | null;
};

const OPEN = new Set(['OPEN', 'UNDER_REVIEW', 'ESCALATED']);

export default function AdminDisputes() {
  const [openId, setOpenId] = useState<string | null>(null);
  const [brand, setBrand] = useState('');
  const [creator, setCreator] = useState('');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);

  const { data, source, loaded, reload } = useServerData(
    () => api.getDisputes() as Promise<Dispute[]>,
    [] as Dispute[],
  );

  const open = useMemo(() => data.filter((d) => OPEN.has(d.status)), [data]);
  const closed = useMemo(() => data.filter((d) => !OPEN.has(d.status)), [data]);

  const selected = data.find((d) => d.id === openId) ?? null;
  /** What the award has to add up to: funded, less anything already released. */
  const held = selected?.escrow ? selected.escrow.amount - selected.escrow.releasedAmount : null;
  /* The arithmetic lives in lib/disputeAward.ts and is tested there. Keeping a
     second copy in the screen is how the two drift, and this is the one that
     decides what a real person is sent. */
  const check = held == null ? null : checkAward({ heldMinor: held, toCreator: creator, toBrand: brand });

  const start = (d: Dispute) => {
    setOpenId(d.id);
    setBrand(''); setCreator(''); setWhy('');
  };

  const award = async () => {
    if (!selected || held == null) return;
    setBusy(true);
    try {
      await api.resolveDispute(selected.id, {
        amountBrand: toPaise(brand),
        amountCreator: toPaise(creator),
        resolution: why,
      });
      showToast('success', 'Resolved', 'The creator’s share is credited now; the brand’s is refunded through the provider.');
      setOpenId(null);
      reload();
    } catch (e) {
      showToast('error', 'Not resolved', e instanceof Error ? e.message : 'The server refused the award.');
    } finally {
      setBusy(false);
    }
  };

  if (source === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Dispute resolution" />
        <Loading label="Loading disputes" />
      </SafeAreaView>
    );
  }

  const card = (d: Dispute) => {
    const isOpen = openId === d.id;
    const dHeld = d.escrow ? d.escrow.amount - d.escrow.releasedAmount : null;
    return (
      <View key={d.id} style={s.card}>
        <View style={s.cardTop}>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{d.campaign?.title ?? 'Campaign not named'}</Text>
            <Text style={s.sub}>
              {d.filer?.name ?? 'Someone'} against {d.target?.name ?? 'someone'} · {shortDate(d.createdAt)}
            </Text>
          </View>
          <View style={[s.badge, { backgroundColor: alpha(OPEN.has(d.status) ? palette.amber : palette.mint, 0.15) }]}>
            <Text style={[s.badgeText, { color: OPEN.has(d.status) ? palette.amber : palette.mint }]}>
              {d.status.replace(/_/g, ' ').toLowerCase()}
            </Text>
          </View>
        </View>

        <Text style={s.reason}>{d.reason}</Text>

        {dHeld != null ? (
          <Text style={s.held}>
            {money(fromMinor(dHeld))} held
            {d.escrow?.releasedAmount ? ` · ${money(fromMinor(d.escrow.releasedAmount))} already released` : ''}
          </Text>
        ) : (
          <Text style={s.heldUnknown}>The escrow did not come back with this dispute, so the amount held is unknown.</Text>
        )}

        {!OPEN.has(d.status) ? (
          <Text style={s.resolved}>
            {d.resolution || 'Resolved with no note recorded.'}
            {d.amountCreator != null && d.amountBrand != null
              ? ` — ${money(fromMinor(d.amountCreator))} to the creator, ${money(fromMinor(d.amountBrand))} back to the brand.`
              : ''}
          </Text>
        ) : !isOpen ? (
          <PressableScale
            style={s.primary}
            accessibilityRole="button"
            accessibilityLabel={`Award the money held on ${d.campaign?.title ?? 'this dispute'}`}
            onPress={() => start(d)}>
            <Text style={s.primaryText}>Award the money</Text>
          </PressableScale>
        ) : (
          <View style={s.form}>
            <Text style={s.formNote}>
              The two amounts must add up to exactly {dHeld != null ? money(fromMinor(dHeld)) : 'the amount held'}.
              The creator’s share is credited immediately. The brand’s is refunded through the
              payment provider and lands when the provider confirms it.
            </Text>

            <Text style={s.label}>To the creator (₹)</Text>
            <TextInput
              style={s.input}
              value={creator}
              onChangeText={setCreator}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={palette.textGhost}
              accessibilityLabel="Amount to award the creator, in rupees"
            />

            <Text style={s.label}>Back to the brand (₹)</Text>
            <TextInput
              style={s.input}
              value={brand}
              onChangeText={setBrand}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={palette.textGhost}
              accessibilityLabel="Amount to refund the brand, in rupees"
            />

            {/* The arithmetic in front of the operator, not in a rejection. */}
            <Text
              style={[s.balance, check?.balances ? s.balanceOk : s.balanceOff]}
              accessibilityLiveRegion="polite"
              {...(Platform.OS === 'web' ? { role: 'status', 'aria-live': 'polite' } : null)}>
              {check?.message ?? 'The amount held is unknown, so this cannot be checked.'}
            </Text>

            <Text style={s.label}>Why</Text>
            <TextInput
              style={[s.input, s.multiline]}
              value={why}
              onChangeText={setWhy}
              multiline
              placeholder="What decided this?"
              placeholderTextColor={palette.textGhost}
              accessibilityLabel="The reason for this award, recorded against your account"
            />

            <View style={s.actions}>
              <PressableScale
                style={s.secondary}
                accessibilityRole="button"
                accessibilityLabel="Cancel this award"
                onPress={() => setOpenId(null)}>
                <Text style={s.secondaryText}>Cancel</Text>
              </PressableScale>
              <PressableScale
                style={[s.primary, { flex: 1 }, (!check?.balances || why.trim().length < 3 || busy) && s.primaryOff]}
                disabled={!check?.balances || why.trim().length < 3 || busy}
                accessibilityRole="button"
                accessibilityLabel={
                  !check?.balances
                    ? 'Award — the amounts do not add up to what is held yet'
                    : why.trim().length < 3
                      ? 'Award — a reason is required'
                      : 'Award this split'
                }
                onPress={award}>
                <Text style={s.primaryText}>{busy ? 'Awarding…' : 'Award'}</Text>
              </PressableScale>
            </View>
          </View>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Dispute resolution" />
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={palette.textDim} />}>

        {!loaded ? (
          <View style={s.card}>
            <Text style={s.sub}>
              {source === 'expired'
                ? 'Your session has expired. Sign in again.'
                : 'Disputes did not load. An empty list here would not mean there are none.'}
            </Text>
          </View>
        ) : (
          <>
            <Text style={s.section}>
              {open.length ? `${open.length} open — escrow frozen on each` : 'Nothing open'}
            </Text>
            {open.length === 0 ? (
              <View style={s.empty}>
                <Ionicons name="checkmark-circle" size={16} color={palette.mint} />
                <Text style={s.emptyText}>No money is frozen behind a dispute.</Text>
              </View>
            ) : open.map(card)}

            {closed.length ? (
              <>
                <Text style={s.section}>Resolved</Text>
                {closed.map(card)}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  section: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6,
             textTransform: 'uppercase', marginTop: spacing.lg, marginBottom: spacing.xs },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, gap: spacing.sm },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  title: { color: palette.text, fontSize: 15.5, fontWeight: '700' },
  sub: { color: palette.textMuted, fontSize: 12.5, marginTop: 2, lineHeight: 18 },
  badge: { paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill },
  badgeText: { fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  reason: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20 },
  held: { color: palette.text, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  heldUnknown: { color: palette.amber, fontSize: 13, lineHeight: 19 },
  resolved: { color: palette.textMuted, fontSize: 13, lineHeight: 19, paddingTop: spacing.sm,
              borderTopWidth: 1, borderTopColor: palette.border },
  form: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  formNote: { color: palette.textMuted, fontSize: 12.5, lineHeight: 19, marginBottom: spacing.xs },
  label: { color: palette.textDim, fontSize: 12, fontWeight: '700', marginTop: spacing.sm },
  input: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.md,
           minHeight: 48, color: palette.text, fontSize: 15 },
  multiline: { minHeight: 80, paddingTop: spacing.md, textAlignVertical: 'top' },
  balance: { fontSize: 13, fontWeight: '700', marginTop: spacing.sm },
  balanceOk: { color: palette.mint },
  balanceOff: { color: palette.amber },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  primary: { minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
             backgroundColor: palette.primary, paddingHorizontal: spacing.lg },
  primaryOff: { backgroundColor: palette.surfaceHigh },
  primaryText: { color: palette.onPrimary, fontWeight: '700', fontSize: 15 },
  secondary: { minHeight: 48, minWidth: 96, borderRadius: radius.md, alignItems: 'center',
               justifyContent: 'center', backgroundColor: palette.surfaceHigh, paddingHorizontal: spacing.lg },
  secondaryText: { color: palette.text, fontWeight: '600', fontSize: 15 },
  empty: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md,
           borderRadius: radius.md, backgroundColor: palette.surface },
  emptyText: { color: palette.textMuted, fontSize: 13, flex: 1 },
});
