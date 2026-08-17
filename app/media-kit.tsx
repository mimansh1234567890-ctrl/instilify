import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { palette, radius, spacing } from '@/constants/theme';
import { isEnabled } from '@/lib/features';

/**
 * The media kit, and why it is not here yet.
 *
 * ── What this file used to be ───────────────────────────────────────
 *
 * A live, ungated screen that made no network request of any kind and rendered
 * a complete media kit as literals: seven-figure follower counts across three
 * platforms, engagement percentages, a monthly reach, an audience broken down
 * by gender and age band, a list of top cities, a six-line rate card in rupees,
 * and a roster of past clients naming four real companies.
 *
 * None of it was true. No social account is connected anywhere in this product
 * — `connect-socials` is itself a stub — so the platform has never seen a single
 * follower of anyone's. The client roster was worse than a wrong number: it
 * asserted commercial relationships with real companies on a creator's behalf.
 *
 * A creator could open this, screenshot it, and send it to a brand. That is the
 * single most damaging thing a trust platform can ship, and it sat one row below
 * the record that is actually real.
 *
 * The figures are described rather than repeated here on purpose: a test asserts
 * this file contains no follower count and no company name, and a comment
 * quoting the old ones would defeat it.
 *
 * ── Why it is a gate and not a rebuild ─────────────────────────────────
 *
 * A media kit's claim is reach, and reach is the one thing Instilify genuinely
 * cannot verify. Rebuilding this from settled deals would just be `Your Record`
 * wearing a different name — a second surface for the same evidence, which is
 * its own kind of dishonesty.
 *
 * So the screen says what is missing and what exists instead. When social
 * verification is built, this becomes a media kit worth the name; until then it
 * is a signpost, and the flag is what turns it back on.
 */
export default function MediaKitScreen() {
  const router = useRouter();

  // Kept as a real check rather than hardcoded off: the day social verification
  // ships, flipping the flag is what this screen is waiting for.
  const ready = isEnabled('mediaKitEditor');

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={12} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Media kit</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={s.body}>
        <View style={s.badge}>
          <Ionicons name="construct-outline" size={18} color={palette.textDim} />
          <Text style={s.badgeText}>{ready ? 'Coming together' : 'Not built yet'}</Text>
        </View>

        <Text style={s.title}>A media kit needs reach we can see</Text>
        <Text style={s.lede}>
          Follower counts, engagement rates and audience breakdowns come from the platforms
          themselves. No social account is connected to Instilify yet, so we have none of it — and
          we would rather show you nothing than show you a number we made up.
        </Text>

        {/*
          The alternative, stated plainly.

          A creator arriving here wants something to send a brand. There is one,
          and unlike a media kit every figure on it was witnessed by this
          platform while money moved.
        */}
        <TouchableOpacity
          style={s.card}
          onPress={() => router.push('/proof')}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Open your record, which you can send to a brand"
        >
          <View style={s.cardIcon}>
            <Ionicons name="shield-checkmark-outline" size={19} color={palette.primaryLight} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle}>Send your record instead</Text>
            <Text style={s.cardBody}>
              Settled earnings, completed deals and the brands you worked with — signed, and
              verifiable by anyone you send the link to.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={palette.textDim} />
        </TouchableOpacity>

        <TouchableOpacity
          style={s.secondary}
          onPress={() => router.push('/creator-score')}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={s.secondaryText}>See what moves your score</Text>
          <Ionicons name="chevron-forward" size={15} color={palette.textDim} />
        </TouchableOpacity>

        <Text style={s.footer}>
          When social verification is built, this page becomes a media kit whose numbers come from
          the platforms rather than from us.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  headerTitle: { color: palette.text, fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.xxl },

  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start',
    backgroundColor: palette.surface, borderRadius: radius.pill,
    paddingHorizontal: spacing.md, paddingVertical: 7,
    borderWidth: 1, borderColor: palette.borderStrong,
  },
  badgeText: { color: palette.textDim, fontSize: 12, fontWeight: '600' },

  title: {
    color: palette.text, fontSize: 24, fontWeight: '700',
    letterSpacing: -0.6, marginTop: spacing.lg, lineHeight: 31,
  },
  lede: { color: palette.textMuted, fontSize: 15, lineHeight: 23, marginTop: spacing.sm },

  card: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surface, borderRadius: radius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: palette.borderStrong, marginTop: spacing.xl,
  },
  cardIcon: {
    width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: palette.surfaceHigh,
  },
  cardTitle: { color: palette.text, fontSize: 15, fontWeight: '600' },
  cardBody: { color: palette.textDim, fontSize: 13, marginTop: 4, lineHeight: 19 },

  secondary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: spacing.md, paddingHorizontal: spacing.lg, marginTop: spacing.sm,
    borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border,
  },
  secondaryText: { color: palette.textMuted, fontSize: 14, fontWeight: '500' },

  footer: {
    color: palette.textGhost, fontSize: 12, lineHeight: 18,
    marginTop: spacing.xl, textAlign: 'center', paddingHorizontal: spacing.sm,
  },
});
