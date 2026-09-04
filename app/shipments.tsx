import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { showToast } from '@/components/Toast';
import { openExternal } from '@/lib/openExternal';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { confirm as confirmDialog } from '@/lib/confirm';
import { ReasonPrompt } from '@/components/ReasonPrompt';
import { shortDate } from '@/lib/dates';
import { useRole } from '@/lib/useRole';

/**
 * Parcels: what is coming, what has gone, and what is still waiting on
 * somebody.
 *
 * Ordered by who has to act next rather than by date. A shipment waiting on
 * this person's address is the only thing on this screen they can do
 * anything about, so it goes first.
 *
 * The address itself is never in this list. It is decrypted one shipment at
 * a time, by somebody who opened it — the list only ever needs to say where
 * a parcel is up to.
 */

type Shipment = {
  id: string;
  productName: string;
  quantity: number;
  status: string;
  carrier: string;
  trackingNumber: string;
  trackingUrl: string;
  requestedAt: string;
  shippedAt: string | null;
  confirmedAt: string | null;
  campaign: { id: string; title: string } | null;
};

type Address = { id: string; name: string; line1: string; city: string; isDefault: boolean };

const STATUS: Record<string, { label: string; colour: string; icon: string }> = {
  REQUESTED: { label: 'Waiting on your address', colour: palette.amber, icon: 'help-circle' },
  ADDRESS_PROVIDED: { label: 'Waiting to be sent', colour: palette.blue, icon: 'time' },
  SHIPPED: { label: 'On its way', colour: palette.cyan, icon: 'airplane' },
  DELIVERED: { label: 'Delivered', colour: palette.mint, icon: 'checkmark-circle' },
  CONFIRMED: { label: 'You confirmed it arrived', colour: palette.mint, icon: 'checkmark-done' },
  RETURNED: { label: 'Returned', colour: palette.textDim, icon: 'return-up-back' },
  LOST: { label: 'Lost', colour: palette.danger, icon: 'alert-circle' },
};

/** Who has to do something next. Lower sorts first. */
const URGENCY: Record<string, number> = {
  REQUESTED: 0, SHIPPED: 1, DELIVERED: 1, ADDRESS_PROVIDED: 2,
  LOST: 3, RETURNED: 4, CONFIRMED: 5,
};

export default function ShipmentsScreen() {
  const { canRunCampaigns } = useRole();
  const as = canRunCampaigns ? 'brand' : 'creator';

  const [rows, setRows] = useState<Shipment[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [busy, setBusy] = useState<string | null>(null);
  const [tracking, setTracking] = useState<Record<string, { carrier: string; number: string }>>({});

  const load = useCallback(async () => {
    setState('loading');
    try {
      const [s, a] = await Promise.all([
        api.getShipments(as) as Promise<Shipment[]>,
        as === 'creator' ? (api.getShippingAddresses() as Promise<Address[]>) : Promise.resolve([]),
      ]);
      setRows([...s].sort((x, y) => (URGENCY[x.status] ?? 9) - (URGENCY[y.status] ?? 9)));
      setAddresses(a);
      setState('ok');
    } catch {
      setRows([]);
      setState('failed');
    }
  }, [as]);

  useEffect(() => { load(); }, [load]);

  const give = async (shipmentId: string, addressId: string) => {
    setBusy(shipmentId);
    try {
      await api.provideShippingAddress(shipmentId, addressId);
      showToast('success', 'Address sent', 'The brand can post it now.');
      load();
    } catch (e) {
      showToast('error', 'Not sent', e instanceof Error ? e.message : 'The server refused.');
    } finally { setBusy(null); }
  };

  const ship = async (shipmentId: string) => {
    const t = tracking[shipmentId];
    if (!t?.carrier?.trim() || !t?.number?.trim()) return;
    setBusy(shipmentId);
    try {
      await api.markShipped(shipmentId, t.carrier.trim(), t.number.trim());
      showToast('success', 'Marked as sent', 'The creator can follow it now.');
      load();
    } catch (e) {
      showToast('error', 'Not marked', e instanceof Error ? e.message : 'The server refused.');
    } finally { setBusy(null); }
  };

  const confirm = async (shipmentId: string) => {
    setBusy(shipmentId);
    try {
      await api.confirmShipmentReceived(shipmentId);
      showToast('success', 'Thanks', 'Recorded that it reached you.');
      load();
    } catch (e) {
      showToast('error', 'Not confirmed', e instanceof Error ? e.message : 'The server refused.');
    } finally { setBusy(null); }
  };

  /**
   * "It never arrived", from either side.
   *
   * `ShipmentStatus.LOST` existed in the schema and nothing could reach it, so
   * a parcel that went astray stayed "On its way" forever and a creator was
   * expected to produce work for a product they never got.
   *
   * A reason is required because the server requires one, and because it is
   * the only thing the other party has to go on: "lost" with no sentence is a
   * status change somebody has to ring up about.
   */
  const [reporting, setReporting] = useState<string | null>(null);

  const reportLost = async (reason: string) => {
    const shipmentId = reporting;
    if (!shipmentId) return;
    setBusy(shipmentId);
    try {
      const res = await api.reportShipmentLost(shipmentId, reason);
      setReporting(null);
      // The server's sentence, because it is the one that says no money moved
      // and where money is decided.
      showToast('info', 'Reported', res.notice);
      load();
    } catch (e) {
      showToast('error', 'Not reported', e instanceof Error ? e.message : 'The server refused.');
    } finally { setBusy(null); }
  };

  /** "It came back" — the brand only, because only they can know it. */
  const markReturned = async (shipmentId: string) => {
    const ok = await confirmDialog({
      title: 'Mark this as returned?',
      message: 'This records that the product is back with you. It changes nothing about the deal or the money held against it.',
      confirmLabel: 'It came back',
    });
    if (!ok) return;

    setBusy(shipmentId);
    try {
      const res = await api.markShipmentReturned(shipmentId);
      showToast('info', 'Recorded', res.notice);
      load();
    } catch (e) {
      showToast('error', 'Not recorded', e instanceof Error ? e.message : 'The server refused.');
    } finally { setBusy(null); }
  };

  if (state === 'loading') {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title="Parcels" />
        <Loading label="Loading your parcels" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Parcels" />
      <ScrollView
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={palette.textDim} />}>

        {state === 'failed' ? (
          <View style={s.card}>
            <Text style={s.cardBody}>
              Your parcels did not load. An empty screen here would not mean there are none.
            </Text>
          </View>
        ) : rows.length === 0 ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Nothing to send or receive</Text>
            <Text style={s.cardBody}>
              {as === 'creator'
                ? 'When a brand wants to send you something, it asks for an address here.'
                : 'Ask a creator for an address from a product seeding campaign.'}
            </Text>
          </View>
        ) : (
          rows.map((r) => {
            const st = STATUS[r.status] ?? { label: r.status, colour: palette.textDim, icon: 'cube' };
            const working = busy === r.id;
            return (
              <View key={r.id} style={s.row}>
                <View style={s.rowTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.product} numberOfLines={1}>
                      {r.productName}{r.quantity > 1 ? ` × ${r.quantity}` : ''}
                    </Text>
                    <Text style={s.campaign} numberOfLines={1}>
                      {r.campaign?.title ?? 'Campaign'} · asked {shortDate(r.requestedAt)}
                    </Text>
                  </View>
                  <View style={[s.badge, { backgroundColor: alpha(st.colour, 0.15) }]}>
                    <Ionicons name={st.icon as never} size={12} color={st.colour} />
                    <Text style={[s.badgeText, { color: st.colour }]}>{st.label}</Text>
                  </View>
                </View>

                {r.trackingNumber ? (
                  <View style={s.trackRow}>
                    <Text style={s.track}>{r.carrier} · {r.trackingNumber}</Text>
                    {r.trackingUrl ? (
                      <PressableScale
                        style={s.link}
                        accessibilityRole="button"
                        accessibilityLabel={`Track this parcel with ${r.carrier}`}
                        onPress={() => openExternal(r.trackingUrl)}>
                        <Text style={s.linkText}>Track</Text>
                      </PressableScale>
                    ) : null}
                  </View>
                ) : null}

                {/* The creator's move: give an address. */}
                {as === 'creator' && r.status === 'REQUESTED' ? (
                  addresses.length === 0 ? (
                    <Text style={s.needAddress}>
                      Add an address first — this is the only thing holding the parcel up.
                    </Text>
                  ) : (
                    <View style={s.actions}>
                      {addresses.slice(0, 3).map((a) => (
                        <PressableScale
                          key={a.id}
                          style={[s.action, working && s.actionOff]}
                          disabled={working}
                          accessibilityRole="button"
                          accessibilityLabel={`Send ${a.line1}, ${a.city} to the brand for this parcel`}
                          onPress={() => give(r.id, a.id)}>
                          <Text style={s.actionText} numberOfLines={1}>
                            {a.isDefault ? 'Default · ' : ''}{a.line1}, {a.city}
                          </Text>
                        </PressableScale>
                      ))}
                    </View>
                  )
                ) : null}

                {/* The brand's move: post it and say how. */}
                {as === 'brand' && r.status === 'ADDRESS_PROVIDED' ? (
                  <View style={s.shipForm}>
                    <TextInput
                      style={s.input}
                      value={tracking[r.id]?.carrier ?? ''}
                      onChangeText={(v) =>
                        setTracking((t) => ({ ...t, [r.id]: { carrier: v, number: t[r.id]?.number ?? '' } }))
                      }
                      placeholder="Carrier"
                      placeholderTextColor={palette.textGhost}
                      accessibilityLabel="Carrier name"
                    />
                    <TextInput
                      style={s.input}
                      value={tracking[r.id]?.number ?? ''}
                      onChangeText={(v) =>
                        setTracking((t) => ({ ...t, [r.id]: { carrier: t[r.id]?.carrier ?? '', number: v } }))
                      }
                      placeholder="Tracking number"
                      placeholderTextColor={palette.textGhost}
                      accessibilityLabel="Tracking number"
                    />
                    <PressableScale
                      style={[s.primary, working && s.actionOff]}
                      disabled={working}
                      accessibilityRole="button"
                      accessibilityLabel="Mark this parcel as sent"
                      onPress={() => ship(r.id)}>
                      <Text style={s.primaryText}>{working ? 'Saving…' : 'Mark as sent'}</Text>
                    </PressableScale>
                  </View>
                ) : null}

                {/* The creator's second move: say it arrived. Kept separate
                    from a carrier saying so, because they disagree. */}
                {as === 'creator' && (r.status === 'SHIPPED' || r.status === 'DELIVERED') ? (
                  <PressableScale
                    style={[s.primary, working && s.actionOff]}
                    disabled={working}
                    accessibilityRole="button"
                    accessibilityLabel="Confirm that this parcel reached you"
                    onPress={() => confirm(r.id)}>
                    <Text style={s.primaryText}>{working ? 'Saving…' : 'It arrived'}</Text>
                  </PressableScale>
                ) : null}

                {/* Either party may say a parcel never arrived: the creator
                    knows nothing came, the brand knows what the courier said.
                    Not offered once the creator has confirmed receipt — the
                    server refuses that and points at disputes instead. */}
                {(r.status === 'SHIPPED' || r.status === 'DELIVERED') ? (
                  <PressableScale
                    style={[s.secondary, working && s.actionOff]}
                    disabled={working}
                    accessibilityRole="button"
                    accessibilityLabel="Report that this parcel never arrived"
                    onPress={() => setReporting(r.id)}>
                    <Text style={s.secondaryText}>It never arrived</Text>
                  </PressableScale>
                ) : null}

                {/* The brand only: it means the product is physically back
                    with them, which nobody else can confirm. */}
                {as === 'brand' &&
                (r.status === 'SHIPPED' || r.status === 'DELIVERED' || r.status === 'CONFIRMED') ? (
                  <PressableScale
                    style={[s.secondary, working && s.actionOff]}
                    disabled={working}
                    accessibilityRole="button"
                    accessibilityLabel="Mark this product as back with you"
                    onPress={() => markReturned(r.id)}>
                    <Text style={s.secondaryText}>It came back</Text>
                  </PressableScale>
                ) : null}

                {as === 'brand' && r.status === 'REQUESTED' ? (
                  <Text style={s.waiting}>Waiting on the creator for an address.</Text>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>
      <ReasonPrompt
        visible={reporting !== null}
        title="What happened?"
        description="The other party reads this. Nothing is charged or refunded by reporting it — if the deal cannot go ahead without the product, raise a dispute."
        placeholder="Tracking stopped in transit, nothing was delivered…"
        confirmLabel="Report it lost"
        destructive
        minLength={3}
        maxLength={500}
        submitting={busy === reporting}
        onSubmit={reportLost}
        onCancel={() => setReporting(null)}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  row: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, gap: spacing.sm },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  product: { color: palette.text, fontSize: 15.5, fontWeight: '700' },
  campaign: { color: palette.textMuted, fontSize: 12.5, marginTop: 2 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm,
           paddingVertical: 5, borderRadius: radius.pill, maxWidth: 170 },
  badgeText: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
  trackRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  track: { color: palette.textMuted, fontSize: 13, flex: 1 },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  linkText: { color: palette.primary, fontSize: 13.5, fontWeight: '700' },
  actions: { gap: spacing.xs },
  action: { minHeight: 48, borderRadius: radius.md, justifyContent: 'center',
            paddingHorizontal: spacing.md, backgroundColor: alpha(palette.primary, 0.12) },
  actionOff: { opacity: 0.5 },
  actionText: { color: palette.primary, fontSize: 13.5, fontWeight: '700' },
  needAddress: { color: palette.amber, fontSize: 13, lineHeight: 19 },
  waiting: { color: palette.textMuted, fontSize: 13 },
  shipForm: { gap: spacing.xs },
  input: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md,
           paddingHorizontal: spacing.md, minHeight: 48, color: palette.text, fontSize: 15 },
  primary: { minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
             backgroundColor: palette.primary },
  secondary: {
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  secondaryText: { color: palette.text, fontSize: 14, fontWeight: '600' },
  primaryText: { color: palette.onPrimary, fontWeight: '700', fontSize: 14.5 },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '700' },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
});
