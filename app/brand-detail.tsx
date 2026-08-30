import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, RefreshControl, ActivityIndicator, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { palette, radius, spacing } from '@/constants/theme';
import { api, type BrandTrust } from '@/lib/api';
import { openExternal } from '@/lib/openExternal';
import { showToast } from '@/components/Toast';
import {
  identityLine, paymentView, rateBasis, rateView, reviewsView, showsNewNotice,
} from '@/lib/trust';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * Should I work with this brand?
 *
 * ── Why this screen was rewritten rather than added to ─────────────────
 *
 * Trust on Instilify ran one way. A brand could read a creator's settled-deal
 * record, their on-time history and their dispute count before committing a
 * rupee. A creator deciding whether to lock up two weeks of their life had a
 * campaign title and a company name — the party being asked to work first and
 * be paid later was the party with less information.
 *
 * The server has answered this for some time at `GET /brands/:id/trust`, and
 * nothing in the app had ever asked. The file that occupied this route was
 * behind a `false` flag, made no API call at all, and rendered invented figures
 * — so the honest fix was to replace it rather than leave a fabrication in the
 * repository and put a real screen beside it.
 *
 * ── The rule this screen follows ───────────────────────────────────────
 *
 * Every figure here was produced by the platform watching money move. Nothing
 * is self-reported, nothing is entered by staff, nothing is inferred by a
 * model. Where there is not enough history for a ratio to mean anything, the
 * server says `known: false` and this says "not enough deals yet" — never zero.
 * A brand with no record is told to be new, not told to be safe, because an
 * empty profile rendering as a clean record is the failure that makes trust
 * systems worthless.
 *
 * `basis` comes back from the server naming its own thresholds, and it is shown
 * rather than hidden: a reader who can check the claim does not have to trust
 * it. `withheld` is shown for the same reason — knowing what Instilify refuses
 * to share about a brand is part of knowing what it is telling you.
 */
export default function BrandDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [trust, setTrust] = useState<BrandTrust | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!id) {
      setError('No brand was named.');
      return;
    }
    try {
      setError(null);
      setTrust(await api.brandTrust(String(id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this brand.');
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} hitSlop={12} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Brand record</ScreenTitle>
        <View style={{ width: 24 }} />
      </View>

      {error ? (
        <View style={s.centre}>
          <Ionicons name="alert-circle-outline" size={26} color={palette.danger} />
          <Text style={s.errorText}>{error}</Text>
          <PressableScale onPress={load} accessibilityRole="button" style={s.retryBtn}>
            <Text style={s.retry}>Try again</Text>
          </PressableScale>
        </View>
      ) : !trust ? (
        <View style={s.centre}>
          <Loading color={palette.primary} />
          <Text style={s.loadingText}>Reading this brand’s settled deals…</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={s.body}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.primary} />}
        >
          <Identity trust={trust} />

          {/*
            A brand with no history is told to be new, not told to be safe.
            The server decides this; the screen only renders its verdict.
          */}
          {showsNewNotice(trust) ? (
            <View style={s.newBox}>
              <Ionicons name="sparkles-outline" size={16} color={palette.textMuted} />
              <Text style={s.newText}>{trust.note}</Text>
            </View>
          ) : null}

          <Section title="How quickly they pay">
            <Payment view={paymentView(trust.payment)} />
            <Basis text={trust.basis.payment} />
          </Section>

          <Section title="What they have done here">
            <View style={s.grid}>
              <Stat value={trust.history.campaignsCompleted} label="campaigns completed" />
              <Stat value={trust.history.dealsSettled} label="deals settled" />
              <Stat value={trust.history.dealsFunded} label="deals funded" />
              <Stat value={trust.history.creatorsWorkedWith} label="creators worked with" />
            </View>
          </Section>

          <Section title="How deals end">
            <Rate
              label="Cancelled by agreement"
              rate={trust.cancellationRate}
              note="Ending a deal by agreement is a reasonable thing to do — it is counted apart from disputes."
            />
            <Rate label="Disputed" rate={trust.disputeRate} />
            <Basis text={trust.basis.rates} />
          </Section>

          <Section title="What creators said">
            <Payment view={reviewsView(trust.reviews)} />
            <Basis text={trust.basis.reviews} />
          </Section>

          {/*
            What is deliberately not shown.

            Knowing what Instilify refuses to share about a brand is part of
            knowing what it is telling you — and it is the same protection a
            creator gets on their own profile.
          */}
          <View style={s.withheld}>
            <Text style={s.withheldTitle}>Not shown, on purpose</Text>
            <Text style={s.withheldBody}>{trust.basis.withheld.join(' · ')}</Text>
          </View>

          <Text style={s.footer}>
            Every figure above came from money moving through Instilify. Nothing here is self-reported.
          </Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Identity({ trust }: { trust: BrandTrust }) {
  return (
    <View style={s.identity}>
      <View style={s.avatar}>
        <Text style={s.avatarText}>{trust.name?.[0]?.toUpperCase() ?? '?'}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={s.nameRow}>
          <Text style={s.name} numberOfLines={1}>{trust.name}</Text>
          {/* Identity checked by Instilify. Deliberately not a quality claim. */}
          {trust.verified ? (
            <Ionicons name="checkmark-circle" size={16} color={palette.primaryLight} />
          ) : null}
        </View>
        <Text style={s.meta}>{identityLine(trust)}</Text>
        {trust.website ? (
          <PressableScale
            onPress={async () => {
              const r = await openExternal(trust.website);
              if (!r.opened) showToast('info', 'Link not opened', r.reason);
            }}
            accessibilityRole="link"
            hitSlop={8}
          >
            <Text style={s.link} numberOfLines={1}>{trust.website}</Text>
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <View style={s.section}>
    <Text style={s.sectionTitle}>{title}</Text>
    {children}
  </View>
);

const Stat = ({ value, label }: { value: number; label: string }) => (
  <View style={s.stat}>
    <Text style={s.statValue}>{value}</Text>
    <Text style={s.statLabel}>{label}</Text>
  </View>
);

/**
 * A ratio, or an honest refusal to give one.
 *
 * Below the server's threshold there is no percentage at all — not a zero,
 * which would read as a clean record nobody has earned.
 */
const Rate = ({
  label, rate, note,
}: {
  label: string;
  rate: BrandTrust['cancellationRate'];
  note?: string;
}) => (
  <View style={s.rateRow}>
    <View style={{ flex: 1 }}>
      <Text style={s.rateLabel}>{label}</Text>
      {note ? <Text style={s.rateNote}>{note}</Text> : null}
    </View>
    {/*
      `rateView` is the one function that must never turn an unknown ratio into
      a zero — a brand with too little history would otherwise be handed a
      clean record on the screen someone uses to decide whether to trust them.
    */}
    <Text style={rate.known ? s.rateValue : s.rateUnknown}>
      {rateView(rate)}
      {rateBasis(rate) ? <Text style={s.rateOf}> {rateBasis(rate)}</Text> : null}
    </Text>
  </View>
);

/**
 * A known figure, or the server's reason for having none.
 *
 * One component for both because the shape of the decision is identical, and
 * because the unknown branch must look like an answer rather than a gap — an
 * empty space reads as "nothing to worry about", which is exactly what it is
 * not.
 */
const Payment = ({ view }: { view: { known: boolean; headline: string; detail?: string } }) =>
  view.known ? (
    <>
      <Text style={s.headline}>{view.headline}</Text>
      {view.detail ? <Text style={s.detail}>{view.detail}</Text> : null}
    </>
  ) : (
    <View style={s.unknown}>
      <Ionicons name="help-circle-outline" size={15} color={palette.textFaint} />
      <Text style={s.unknownText}>{view.headline}</Text>
    </View>
  );

/** The server's own words about what produced a figure. */
const Basis = ({ text }: { text: string }) => <Text style={s.basis}>{text}</Text>;

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  headerTitle: { color: palette.text, fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },

  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl },
  loadingText: { color: palette.textDim, fontSize: 13 },
  errorText: { color: palette.textMuted, fontSize: 14, textAlign: 'center' },
  retryBtn: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  retry: { color: palette.primaryLight, fontSize: 14, fontWeight: '600' },

  identity: { flexDirection: 'row', gap: spacing.md, alignItems: 'center', marginBottom: spacing.lg },
  avatar: {
    width: 52, height: 52, borderRadius: radius.lg, backgroundColor: palette.surfaceHigh,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { color: palette.primaryLight, fontSize: 21, fontWeight: '700' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: palette.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.4, flexShrink: 1 },
  meta: { color: palette.textDim, fontSize: 13, marginTop: 3 },
  link: { color: palette.primarySoft, fontSize: 13, marginTop: 3 },

  newBox: {
    flexDirection: 'row', alignItems: 'center', gap: 9,
    backgroundColor: palette.surface, borderRadius: radius.md, padding: spacing.md,
    borderWidth: 1, borderColor: palette.borderStrong, marginBottom: spacing.lg,
  },
  newText: { color: palette.textMuted, fontSize: 13, flex: 1, lineHeight: 19 },

  section: {
    backgroundColor: palette.surface, borderRadius: radius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: palette.border, marginBottom: spacing.sm,
  },
  sectionTitle: {
    color: palette.textDim, fontSize: 12, fontWeight: '600',
    textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: spacing.md,
  },
  headline: { color: palette.text, fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  detail: { color: palette.textMuted, fontSize: 13, marginTop: 6, lineHeight: 19 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  stat: { minWidth: '44%', flexGrow: 1 },
  statValue: {
    color: palette.text, fontSize: 26, fontWeight: '700',
    letterSpacing: -0.6, fontVariant: ['tabular-nums'],
  },
  statLabel: { color: palette.textDim, fontSize: 12, marginTop: 2 },

  rateRow: {
    flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between',
    gap: spacing.md, marginBottom: spacing.md,
  },
  rateLabel: { color: palette.text, fontSize: 14, fontWeight: '500' },
  rateNote: { color: palette.textFaint, fontSize: 12, marginTop: 3, lineHeight: 17 },
  rateValue: {
    color: palette.text, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'],
  },
  rateOf: { color: palette.textFaint, fontSize: 12, fontWeight: '400' },
  rateUnknown: { color: palette.textFaint, fontSize: 12 },

  unknown: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  unknownText: { color: palette.textMuted, fontSize: 14, flex: 1 },

  basis: {
    color: palette.textGhost, fontSize: 11, marginTop: spacing.md,
    lineHeight: 16, fontStyle: 'italic',
  },

  withheld: {
    borderRadius: radius.md, padding: spacing.md, marginTop: spacing.sm,
    borderWidth: 1, borderColor: palette.borderSoft, borderStyle: 'dashed',
  },
  withheldTitle: { color: palette.textDim, fontSize: 12, fontWeight: '600', marginBottom: spacing.xs },
  withheldBody: { color: palette.textFaint, fontSize: 12, lineHeight: 18 },

  footer: {
    color: palette.textGhost, fontSize: 12, textAlign: 'center',
    marginTop: spacing.lg, lineHeight: 18, paddingHorizontal: spacing.md,
  },
});
