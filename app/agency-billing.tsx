import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { Sheet } from '@/components/Sheet';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { alpha, figure, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
import { StatCard } from '@/components/Charts';
import { api, ApiError, type AgencyBilling } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { fromMinor, money } from '@/lib/money';
import { useFocusEffect } from 'expo-router';
import Toast from 'react-native-toast-message';
import { ScreenTitle } from '@/components/ScreenTitle';

function AgencyBillingContent() {
  const router = useRouter();
  const [data, setData] = useState<AgencyBilling | null>(null);
  const [loading, setLoading] = useState(true);
  const [noOrg, setNoOrg] = useState(false);
  /**
   * The organisation's billing is owners and admins only.
   *
   * Without its own state a 403 shows an error toast over a blank screen, and
   * the screen a moment later looks exactly like an organisation that has never
   * invoiced anybody. "You cannot see this" and "there is nothing here" are
   * different answers and only one of them is true.
   */
  const [notPermitted, setNotPermitted] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getAgencyBilling();
          setData(res);
        } catch (e: any) {
          if (e instanceof ApiError && e.status === 400) { setNoOrg(true); return; }
          if (e instanceof ApiError && e.status === 403) { setNotPermitted(true); return; }
          Toast.show({ type: 'error', text1: 'Failed to load billing', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const invoices = data?.invoices ?? [];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Client Billing</ScreenTitle>
        {/* The download button had no handler and nothing to export. */}
        <View style={s.addBtn} />
      </View>

      <ScrollView contentContainerStyle={s.content}>
        {noOrg ? (
          <View style={s.empty}>
            <Ionicons name="receipt-outline" size={40} color={palette.textDim} />
            <Text style={s.emptyTitle}>You are not in an organisation</Text>
            <Text style={s.emptyBody}>Create one to see your team's billing together.</Text>
          </View>
        ) : null}

        {notPermitted ? (
          <View style={s.empty}>
            <Ionicons name="lock-closed-outline" size={40} color={palette.textDim} />
            <Text style={s.emptyTitle}>Billing is limited to owners and admins</Text>
            <Text style={s.emptyBody}>
              Your role on this team does not include the organisation's invoices. An owner can
              change it from the team settings.
            </Text>
          </View>
        ) : null}

        {data ? (
          <>
            <View style={s.statsRow}>
              {/* "Receivable", not "outstanding": this counts only what the
                  organisation is owed. Netting that against what it owes would
                  be a debt cancelling an asset. And not "YTD" — the server does
                  not filter by year, and the old label said it did. */}
              <StatCard
                label="Owed to you"
                value={money(fromMinor(Number(data.outstandingReceivable)))}
              />
              <StatCard label="Total Billed" value={money(fromMinor(Number(data.totalBilled)))} />
            </View>
            {data.scope ? <Text style={s.scopeNote}>{data.scope}</Text> : null}
          </>
        ) : null}

        {!!data && invoices.length === 0 ? (
          <View style={s.empty}>
            <Ionicons name="receipt-outline" size={40} color={palette.textDim} />
            <Text style={s.emptyTitle}>No invoices yet</Text>
            <Text style={s.emptyBody}>
              Invoices raised or received by anyone on your team appear here.
            </Text>
          </View>
        ) : null}

        {invoices.length > 0 ? <Text style={s.sectionTitle}>Recent Invoices</Text> : null}
        <View style={s.invoiceList}>
          {invoices.map((inv) => {
            const status = (inv.status ?? '').toUpperCase();
            const paid = status === 'PAID';
            const overdue =
              !paid && inv.dueDate != null && new Date(inv.dueDate).getTime() < Date.now();
            // The counterparty is whichever end of the invoice is not us.
            const other = inv.direction === 'outgoing' ? inv.toUser : inv.fromUser;

            return (
            <Sheet key={inv.id} style={s.invoiceCard}>
              <View style={s.invLeft}>
                {/* Direction as a plain ink glyph. The 40px tinted puck gave a
                    routine incoming invoice the same visual weight as an
                    overdue one, which is the opposite of what the eye needs
                    from a billing list. */}
                <Ionicons
                  name={inv.direction === 'outgoing' ? 'arrow-up-circle' : 'arrow-down-circle'}
                  size={18}
                  color={onPaper.secondary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={s.invClient}>{other?.name ?? 'Unknown'}</Text>
                  <Text style={[s.invId, figure]}>
                    {inv.number} · {shortDate(inv.createdAt)}
                  </Text>
                </View>
              </View>
              <View style={s.invRight}>
                <Text style={[s.invAmount, figure]}>{money(fromMinor(Number(inv.total)))}</Text>
                {/* Stamped, not tinted: overdue takes the seal, paid recedes
                    because settled is the quiet outcome, pending sits at full
                    ink because it is the one still waiting on somebody. */}
                <Text
                  style={[
                    s.badgeText,
                    paid ? s.badgeTextPaid : overdue ? s.badgeTextOverdue : s.badgeTextPending,
                  ]}>
                  {overdue ? 'OVERDUE' : String(status).toUpperCase()}
                </Text>
              </View>
            </Sheet>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  headerTitle: { fontSize: 18, fontWeight: '600', color: palette.text },
  backBtn: { padding: spacing.sm, marginLeft: -spacing.sm },
  addBtn: { padding: spacing.sm, marginRight: -spacing.sm, width: 40 },
  empty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptyBody: { color: palette.textDim, fontSize: 13, lineHeight: 19, textAlign: 'center', maxWidth: 280 },
  scopeNote: { color: palette.textDim, fontSize: 12, lineHeight: 17, marginBottom: spacing.lg },
  content: { padding: spacing.lg, paddingBottom: spacing.xl },
  
  statsRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.xl },
  sectionTitle: { fontSize: 16, fontWeight: '600', color: palette.text, marginBottom: spacing.md },
  
  invoiceList: { gap: spacing.md },
  invoiceCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.lg, gap: spacing.md, marginBottom: spacing.md },
  invLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },

  invClient: { fontSize: 15, fontWeight: '700', color: onPaper.primary, marginBottom: 3 },
  invId: { fontSize: 11, color: onPaper.secondary },
  
  invRight: { alignItems: 'flex-end', gap: 6 },
  invAmount: { fontSize: 15, fontWeight: '800', color: onPaper.primary },
  
  badge: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.md },



  badgeText: { fontSize: 9, letterSpacing: 1 },
  badgeTextPaid: { color: onPaper.faint, fontWeight: '600' },
  badgeTextOverdue: { color: identity.seal, fontWeight: '800' },
  badgeTextPending: { color: onPaper.primary, fontWeight: '800' },
});

export default function AgencyBillingScreen() {
  return <AgencyBillingContent />;
}
