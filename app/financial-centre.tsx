import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Children, useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Share } from 'react-native';

import { Rule, Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { showToast } from '@/components/Toast';
import { figure, identity, onPaper, palette, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { money, fromMinor } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';
import { SealWatch } from '@/components/SealWatch';
import { Loading } from '@/components/Loading';

/**
 * One place where the money is.
 *
 * Wallet, payouts, escrow and "financial" were four screens, each computing
 * its own version of what a user is owed. Four answers to one question is how
 * a support conversation becomes unwinnable. This reads a single server
 * endpoint that derives everything from the ledger, so what is shown here and
 * what a payout will actually allow cannot disagree.
 *
 * Available and in-escrow are shown apart on purpose. Adding them together is
 * how a creator comes to believe they can withdraw money that is still held
 * against unapproved work.
 */

/** Server sends BigInt paise as a string. Coerce before formatting. */
const rupees = (v: unknown) => fromMinor(Number(v ?? 0));

export default function FinancialCentreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.getFinancialOverview());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your finances.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <View style={[s.container, s.centre]}>
        <ScreenTitle hidden>Financial centre</ScreenTitle>
        <Loading color={palette.primary} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={[s.container, s.centre, { padding: 32 }]}>
        <ScreenTitle hidden>Financial centre</ScreenTitle>
        <Ionicons name="cloud-offline-outline" size={30} color={palette.amber} />
        <Text style={s.errorText}>{error}</Text>
        <PressableScale onPress={load} style={s.ghostBtn}>
          <Text style={s.ghostBtnText}>Try again</Text>
        </PressableScale>
      </View>
    );
  }

  const isBrand = data?.role === 'BRAND';
  /**
   * A brand's held money is what it funded; a creator's is what is held FOR
   * them. Two different numbers with the same name, which is exactly why the
   * mark derives it here rather than each view deciding.
   */
  const heldMinor = Number((isBrand ? data?.inEscrow : data?.heldInEscrow) ?? 0);

  return (
    <View style={s.container}>
    <ScrollView
      style={s.container}
      contentContainerStyle={{ padding: spacing.lg, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32 }}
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
      <ScreenTitle hidden>Financial centre</ScreenTitle>
      {/* Every route runs under `headerShown: false`, so each screen draws its
          own back control. This one drew none, and on web there is no
          swipe-back gesture. */}
      <PressableScale
        onPress={() => router.back()}
        style={s.backBtn}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Back">
        <Ionicons name="arrow-back" size={22} color={palette.text} />
      </PressableScale>
      <Text style={s.title}>Financial centre</Text>

      {isBrand ? <BrandView data={data} /> : <CreatorView data={data} router={router} />}

      <Text style={s.footnote}>
        Every figure here is derived from the ledger. Nothing on this screen is stored separately,
        so it cannot drift from where the money actually is.
      </Text>
    </ScrollView>

    <SealWatch heldMinor={heldMinor} />
    </View>
  );
}

function CreatorView({ data, router }: { data: any; router: ReturnType<typeof useRouter> }) {
  return (
    <>
      <View style={s.hero}>
        <Text style={s.heroLabel}>Available to withdraw</Text>
        <Text style={s.heroAmount}>{money(rupees(data.available))}</Text>
        {/*
          Turmeric below, and the reason the colour exists.

          The design reserves it for "the one thing on a screen that costs money
          if missed", and until now nothing in the app used it at all — a token
          defined and never spent. This is that thing: a creator with money
          sitting in `available` and no payout account cannot actually be paid,
          and the line saying so was in `palette.amber`, the same
          general-purpose warning colour as seventy-nine other files.
        */}
        {!data.payoutReady && (
          <PressableScale style={s.warnRow} onPress={() => router.push('/payout-account')}>
            <Ionicons name="alert-circle-outline" size={16} color={identity.turmeric} />
            <Text style={s.warnText}>Add a payout account before you can withdraw</Text>
          </PressableScale>
        )}
      </View>

      <View style={s.statRow}>
        <Stat label="Held in escrow" value={money(rupees(data.inEscrow))} hint="Not yours yet" />
        <Stat label="Processing" value={money(rupees(data.processing))} hint="On its way out" />
      </View>
      <View style={s.statRow}>
        <Stat label="Lifetime earned" value={money(rupees(data.lifetimeEarnings))} />
      </View>

      <Section title="Money being held for you">
        {(data.escrows ?? []).length === 0 ? (
          <Empty text="No campaign is holding money for you right now." />
        ) : (
          data.escrows.map((e: any) => (
            <Row
              key={e.escrowId}
              left={e.campaign?.title ?? 'Campaign'}
              sub={e.status === 'DISPUTED' ? 'Disputed — frozen until resolved' : 'Released as work is approved'}
              right={money(rupees(e.outstanding))}
            />
          ))
        )}
      </Section>

      <Section title="Withdrawals">
        {(data.withdrawals ?? []).length === 0 ? (
          <Empty text="You have not withdrawn anything yet." />
        ) : (
          data.withdrawals.map((w: any) => (
            <Row
              key={w.id}
              left={money(rupees(w.amount))}
              sub={w.failedReason || w.status}
              right={shortDate(w.requestedAt)}
              danger={w.status === 'FAILED'}
            />
          ))
        )}
      </Section>

      <Transactions items={data.transactions} />
    </>
  );
}

function BrandView({ data }: { data: any }) {
  return (
    <>
      <View style={s.hero}>
        <Text style={s.heroLabel}>Held in escrow</Text>
        <Text style={s.heroAmount}>{money(rupees(data.heldInEscrow))}</Text>
      </View>

      <View style={s.statRow}>
        <Stat
          label="Owed on approved work"
          value={money(rupees(data.upcomingObligations))}
          hint="Approved, not yet released"
        />
        <Stat label="Total spent" value={money(rupees(data.totalSpent))} />
      </View>
      <View style={s.statRow}>
        <Stat label="Platform fees" value={money(rupees(data.platformFees))} />
      </View>

      <Section title="Live escrows">
        {(data.escrows ?? []).length === 0 ? (
          <Empty text="No campaign is holding your money right now." />
        ) : (
          data.escrows.map((e: any) => (
            <Row
              key={e.escrowId}
              left={e.campaign?.title ?? 'Campaign'}
              sub={`${e.creator?.name ?? 'Creator'} · ${e.status}`}
              right={money(rupees(e.outstanding))}
            />
          ))
        )}
      </Section>

      <Section title="Invoices">
        {(data.invoices ?? []).length === 0 ? (
          <Empty text="No invoices yet." />
        ) : (
          data.invoices.map((i: any) => (
            <Row key={i.id} left={i.number} sub={i.status} right={money(rupees(i.total))} />
          ))
        )}
      </Section>

      <Transactions items={data.transactions} />
    </>
  );
}

/**
 * Shares the receipt for a settled escrow.
 *
 * Both sides need this and for different reasons — the brand's accounts team
 * needs proof of what was paid, the creator needs proof of what they earned —
 * so it is offered on the same row to whoever is looking at it.
 */
async function shareReceipt(escrowId: string) {
  try {
    const { url } = await api.getReceiptLink(escrowId);
    await Share.share({ message: url, url });
  } catch (err) {
    showToast('error', 'No receipt yet', err instanceof Error ? err.message : undefined);
  }
}

function Transactions({ items }: { items: any[] }) {
  return (
    <Section title="Recent transactions">
      {(items ?? []).length === 0 ? (
        <Empty text="Nothing has moved yet." />
      ) : (
        items.map((t) => (
          <Row
            key={t.id}
            left={t.description || t.type}
            sub={`${t.status} · ${shortDate(t.createdAt)}`}
            right={money(rupees(t.amount))}
          />
        ))
      )}
    </Section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={s.stat}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={s.statValue}>{value}</Text>
      {!!hint && <Text style={s.statHint}>{hint}</Text>}
    </View>
  );
}

/**
 * A section is a statement, so it prints.
 *
 * The heading stays on ink above the paper — it is the app naming the
 * document, not part of it — and everything under it moves onto the sheet.
 * That is the same split as the wallet: chrome talks, paper records.
 */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  /*
    Rules go BETWEEN rows, never on them.

    A border-bottom per row leaves a rule hanging under the last one with
    nothing beneath it to separate — on a dark card that reads as a divider you
    stop noticing, but on paper it is plainly a line drawn to nowhere. Ruling
    between the children costs one toArray and makes the last row end where the
    paper does.
  */
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={{ marginTop: 26 }}>
      <Text style={s.sectionTitle}>{title.toUpperCase()}</Text>
      <Sheet style={s.sheet}>
        {rows.map((row, i) => (
          <View key={i}>
            {i > 0 && <Rule />}
            {row}
          </View>
        ))}
      </Sheet>
    </View>
  );
}

function Row({
  left,
  sub,
  right,
  danger,
}: {
  left: string;
  sub?: string;
  right: string;
  danger?: boolean;
}) {
  return (
    <View style={s.row}>
      <View style={{ flex: 1 }}>
        <Text style={s.rowLeft} numberOfLines={1}>
          {left}
        </Text>
        {!!sub && (
          /* Frozen, disputed, stuck — the seal, and only here. `palette.danger`
             was a signal red picked to burn against #12100F; on cream it is
             merely pink. */
          <Text style={[s.rowSub, danger && { color: identity.seal }]} numberOfLines={1}>
            {sub}
          </Text>
        )}
      </View>
      <Text style={[s.rowRight, figure]}>{right}</Text>
    </View>
  );
}

function Empty({ text }: { text: string }) {
  return <Text style={s.empty}>{text}</Text>;
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  backBtn: { width: 40, height: 40, marginLeft: -8, alignItems: 'flex-start', justifyContent: 'center' },
  title: { color: palette.text, fontSize: 28, fontWeight: '800', marginBottom: 18 },
  errorText: { color: palette.textMuted, fontSize: 15, textAlign: 'center', marginTop: spacing.md },
  ghostBtn: { marginTop: spacing.lg, paddingVertical: 10, paddingHorizontal: 18 },
  ghostBtnText: { color: palette.primary, fontSize: 15, fontWeight: '600' },

  hero: {
    padding: spacing.xl,
    borderRadius: 18,
    backgroundColor: palette.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.borderStrong,
  },
  heroLabel: { color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  heroAmount: { color: palette.text, fontSize: 38, fontWeight: '800', marginTop: spacing.xs },
  warnRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  warnText: { color: identity.turmeric, fontSize: 13, flex: 1 },

  statRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  stat: { flex: 1, padding: 14, borderRadius: 14, backgroundColor: palette.surface },
  statLabel: { color: palette.textDim, fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  statValue: { color: palette.text, fontSize: 19, fontWeight: '800', marginTop: spacing.xs },
  statHint: { color: palette.textGhost, fontSize: 11, marginTop: 2 },

  // Named on the ink above the paper, the way a document is titled on the
  // folder rather than on the page.
  sectionTitle: {
    color: palette.textFaint,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.3,
    marginBottom: spacing.sm,
  },
  sheet: { paddingHorizontal: spacing.lg, paddingVertical: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 13,
  },
  rowLeft: { color: onPaper.primary, fontSize: 14.5, fontWeight: '600' },
  rowSub: { color: onPaper.secondary, fontSize: 12, marginTop: 3 },
  rowRight: { color: onPaper.primary, fontSize: 14.5, fontWeight: '700' },
  empty: { color: onPaper.faint, fontSize: 13, paddingVertical: 16 },

  footnote: {
    color: palette.textGhost,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 32,
    textAlign: 'center',
  },
});
