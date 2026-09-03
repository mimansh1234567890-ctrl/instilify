import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Loading } from '@/components/Loading';
import { ScreenHeader } from '@/components/ScreenHeader';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api, type MetricRate, type ProductMetrics } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';

/**
 * Whether the marketplace is working.
 *
 * The Prometheus metrics answer whether the server is alive, which is a
 * different question. These three are the ones a two-sided marketplace is run
 * on, and until now none of them could be answered at all.
 *
 * Nothing here draws a chart. With no completed campaigns there is no series
 * to plot, and a sparkline over two points is decoration pretending to be a
 * trend. When there is a number it is shown large with its denominator; when
 * there is not, the reason is shown instead of a zero.
 */

/** A rate, or the reason there is not one yet. */
function RateCard({
  label,
  hint,
  rate,
  asPercent = true,
  good,
}: {
  label: string;
  hint: string;
  rate: MetricRate;
  asPercent?: boolean;
  /** The direction that means healthy, for colouring only. */
  good?: 'high';
}) {
  const has = rate.value !== null;
  const pct = has ? Math.round(rate.value! * 100) : null;

  /**
   * Colour only once there is enough behind the number to mean something.
   *
   * A red badge over three campaigns tells somebody the product is failing
   * when what it actually says is that three campaigns ran.
   */
  const colour =
    !has || !good || rate.of < 10
      ? palette.textDim
      : pct! >= 70
        ? palette.mint
        : pct! >= 40
          ? palette.amber
          : palette.danger;

  return (
    <View style={s.card}>
      <Text style={s.label}>{label}</Text>
      {has ? (
        <>
          <Text style={[s.value, { color: colour }]}>
            {asPercent ? `${pct}%` : String(rate.value)}
          </Text>
          <Text style={s.denominator}>
            of {rate.of.toLocaleString('en-IN')}
            {rate.of < 10 ? ' — too few to be a rate' : ''}
          </Text>
        </>
      ) : (
        // Not "0%". Null means there is nothing to divide, and the difference
        // between "nobody has used this" and "everybody failed" is the whole
        // point of the screen.
        <Text style={s.absent}>{rate.reason}</Text>
      )}
      <Text style={s.hint}>{hint}</Text>
    </View>
  );
}

export default function AdminHealthScreen() {
  const { data, loaded, reload } = useServerData(
    () => api.opsProductMetrics(),
    null as ProductMetrics | null,
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Marketplace health" />

      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={
          <RefreshControl refreshing={!loaded} onRefresh={reload} tintColor={palette.textDim} />
        }
      >
        {!loaded && !data ? (
          <Loading color={palette.textDim} style={{ marginVertical: spacing.xl }} />
        ) : !data ? null : (
          <>
            <Text style={s.intro}>
              Computed from rows, not from a tracking script — every event these need is already
              in the database. A figure is blank when there is nothing to divide, never zero.
            </Text>

            <RateCard
              label="Campaign fill rate"
              hint="Slots filled over slots asked for, across campaigns that have closed. Weighted by campaign size: one that wanted twenty and got two counts more than one that wanted one and got none."
              rate={data.fillRate}
              good="high"
            />

            <RateCard
              label="Campaigns that filled completely"
              hint="Got every creator they asked for."
              rate={data.fullyFilled}
              good="high"
            />

            <View style={s.card}>
              <Text style={s.label}>Time to first match</Text>
              {data.timeToFirstMatch.medianHours !== null ? (
                <>
                  <Text style={[s.value, { color: palette.textDim }]}>
                    {data.timeToFirstMatch.medianHours < 24
                      ? `${data.timeToFirstMatch.medianHours}h`
                      : `${Math.round((data.timeToFirstMatch.medianHours / 24) * 10) / 10}d`}
                  </Text>
                  <Text style={s.denominator}>
                    median of {data.timeToFirstMatch.samples} campaigns
                  </Text>
                </>
              ) : (
                <Text style={s.absent}>{data.timeToFirstMatch.reason}</Text>
              )}
              <Text style={s.hint}>
                From publishing to the first creator actually accepted. The number that decides
                whether a brand comes back.
              </Text>
            </View>

            <RateCard
              label="Brand activation"
              hint="Brands that funded an escrow, over brands that signed up. Funding, not drafting — that is the moment money was committed."
              rate={data.brandActivation}
              good="high"
            />

            <RateCard
              label="Creator activation"
              hint="Creators accepted onto a campaign, over creators that signed up. Accepted, not applied — applying is effort with no outcome."
              rate={data.creatorActivation}
              good="high"
            />

            {data.caveats.length > 0 ? (
              <View style={s.caveats}>
                <Ionicons name="information-circle-outline" size={16} color={palette.amber} />
                <View style={{ flex: 1, gap: 6 }}>
                  {data.caveats.map((c) => (
                    <Text key={c} style={s.caveat}>
                      {c}
                    </Text>
                  ))}
                </View>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  intro: { color: palette.textDim, fontSize: 13, lineHeight: 19 },
  card: {
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 2,
  },
  label: { color: palette.text, fontSize: 14, fontWeight: '700' },
  value: { fontSize: 34, fontWeight: '800', letterSpacing: -1, marginTop: 4 },
  denominator: { color: palette.textMuted, fontSize: 12 },
  absent: { color: palette.textDim, fontSize: 14, lineHeight: 20, marginTop: 6 },
  hint: { color: palette.textDim, fontSize: 12, lineHeight: 17, marginTop: 8 },
  caveats: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: alpha(palette.amber, 0.08),
    borderWidth: 1,
    borderColor: alpha(palette.amber, 0.2),
  },
  caveat: { color: palette.textDim, fontSize: 13, lineHeight: 19 },
});
