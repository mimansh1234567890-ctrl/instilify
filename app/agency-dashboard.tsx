import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { StatCard } from '@/components/Charts';
import { api, ApiError, type AgencyDashboard } from '@/lib/api';
import { fromMinor, moneyShort } from '@/lib/money';
import { useFocusEffect } from 'expo-router';
import Toast from 'react-native-toast-message';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

const { width } = Dimensions.get('window');

/**
 * The agency's own numbers.
 *
 * Everything on this screen used to be invented by the server: ₹14,50,000 of
 * spend, a "+12%" that was a literal in this file, a revenue chart of six made
 * up months, and recent activity naming brands and creators who do not exist.
 * All of it is gone. What is left is counted from rows, and where there are no
 * rows it says zero.
 */
function AgencyDashboardContent() {
  const router = useRouter();
  const [data, setData] = useState<AgencyDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  /** Distinct from an error: they simply have no organisation yet. */
  const [noOrg, setNoOrg] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          setNoOrg(false);
          setData(await api.getAgencyDashboard());
        } catch (e: any) {
          if (e instanceof ApiError && e.status === 400) {
            setNoOrg(true);
          } else {
            Toast.show({ type: 'error', text1: 'Failed to load agency dashboard', text2: e.message });
          }
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const overview = data?.overview;

  if (noOrg) {
    return (
      <SafeAreaView style={s.container} edges={['top']}>
        {/* Every route runs under `headerShown: false`, so each screen draws
            its own back control; this one drew none in either state, and on
            web there is no swipe-back gesture to fall back on. */}
        <View style={s.header}>
          <View style={s.headerTitleRow}>
            <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8}
              accessibilityRole="button" accessibilityLabel="Back">
              <Ionicons name="arrow-back" size={22} color={palette.text} />
            </PressableScale>
            <ScreenTitle style={s.headerTitle}>Agency HQ</ScreenTitle>
          </View>
        </View>
        <View style={s.emptyWrap}>
          <Ionicons name="business-outline" size={44} color={palette.textDim} />
          <Text style={s.emptyTitle}>You are not in an organisation yet</Text>
          <Text style={s.emptyBody}>
            Agency views cover the campaigns, roster and billing of a team. Create one and you
            become its owner.
          </Text>
          <PressableScale
            style={s.primaryBtn}
            onPress={() => router.push('/organization-create' as any)}
            accessibilityRole="button"
          >
            <Text style={s.primaryBtnText}>Create an organisation</Text>
          </PressableScale>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <View style={s.headerTitleRow}>
          <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8}
            accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={palette.text} />
          </PressableScale>
          <ScreenTitle style={s.headerTitle}>Agency HQ</ScreenTitle>
        </View>
        <PressableScale hitSlop={2}
          style={s.iconBtn}
          onPress={() => router.push('/organization' as any)}
          accessibilityRole="button"
          accessibilityLabel="Organisation settings"
        >
          <Ionicons name="settings-outline" size={20} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Quick Actions */}
        <View style={s.actionRow}>
          {[
            { icon: 'business', label: 'Clients', route: '/agency-clients', color: palette.primary },
            { icon: 'people', label: 'Roster', route: '/agency-roster', color: palette.mint },
            { icon: 'receipt', label: 'Billing', route: '/agency-billing', color: palette.amber },
            { icon: 'person-add', label: 'Team', route: '/team', color: palette.indigo },
          ].map((action, i) => (
            <PressableScale key={i} style={s.actionBtn} onPress={() => router.push(action.route as any)}>
              <LinearGradient colors={gradients.card} style={s.actionGradient} />
              <View style={[s.actionIcon, { backgroundColor: alpha(action.color, 0.1) }]}>
                <Ionicons name={action.icon as any} size={20} color={action.color} />
              </View>
              <Text style={s.actionLabel}>{action.label}</Text>
            </PressableScale>
          ))}
        </View>

        <Text style={s.sectionTitle}>Portfolio</Text>
        {loading && !overview ? (
          <Loading color={palette.textDim} style={{ marginVertical: spacing.xl }} />
        ) : overview ? (
          <>
            <View style={s.statsGrid}>
              {/* No `change` on any of these: the old screen showed a hardcoded
                  "+12%" to everyone. Nothing here records a previous period, so
                  there is no comparison to make. */}
              {/* The two budget cards are left out rather than shown empty when
                  the role does not include financials. `Number(null)` is 0, so
                  rendering them regardless would have put "₹0" where the
                  organisation's real spend belongs — a number that reads as
                  fact and is not one. The note below says where they went. */}
              {overview.budgetCommitted !== null ? (
                <StatCard label="Budget Committed" value={moneyShort(fromMinor(Number(overview.budgetCommitted)))} />
              ) : null}
              {overview.budgetSpent !== null ? (
                <StatCard label="Budget Spent" value={moneyShort(fromMinor(Number(overview.budgetSpent)))} />
              ) : null}
              <StatCard label="Campaigns Live" value={String(overview.campaignsLive)} />
              <StatCard label="Campaigns Total" value={String(overview.campaignsTotal)} />
              <StatCard label="Creators Represented" value={String(overview.rosterSize)} />
              <StatCard label="Awaiting Review" value={String(overview.deliverablesAwaitingReview)} />
            </View>

            {data && !data.financialsVisible ? (
              <Text style={s.scopeNote}>
                Budget figures are shown to owners and admins. Ask an owner if you need them.
              </Text>
            ) : null}

            {/* The server says what these numbers cover, and the screen repeats
                it rather than letting the labels imply something wider. */}
            {data?.scope ? <Text style={s.scopeNote}>{data.scope}</Text> : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headerTitle: { fontSize: 24, fontWeight: '700', color: palette.text, letterSpacing: -0.5 },
  proBadge: { backgroundColor: alpha(palette.primary, 0.2), paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  proText: { color: palette.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.surface, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg, gap: spacing.md, marginTop: spacing.md, marginBottom: spacing.xl },
  actionBtn: { width: (width - spacing.lg * 2 - spacing.md) / 4, alignItems: 'center', gap: spacing.sm, overflow: 'hidden', borderRadius: radius.md },
  actionGradient: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  actionIcon: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
  actionLabel: { fontSize: 11, color: palette.text, fontWeight: '500' },
  
  sectionTitle: { fontSize: 18, fontWeight: '600', color: palette.text, marginLeft: spacing.lg, marginBottom: spacing.md, letterSpacing: -0.3 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg, gap: spacing.md, marginBottom: spacing.xl },
  
  chartSection: { marginHorizontal: spacing.lg, padding: spacing.lg, backgroundColor: palette.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.xl },
  chartTitle: { fontSize: 14, color: palette.textDim, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1, marginBottom: spacing.md },
  
  activityList: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  activityCard: { flexDirection: 'row', backgroundColor: palette.surface, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border, alignItems: 'center', gap: spacing.md, padding: spacing.md },
  actIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: alpha(palette.mint, 0.1), justifyContent: 'center', alignItems: 'center' },
  actContent: { flex: 1 },
  actText: { fontSize: 13, color: palette.text, lineHeight: 18 },
  bold: { fontWeight: '600', color: '#fff' },
  actTime: { fontSize: 11, color: palette.textDim, marginTop: spacing.xs },
  emptyText: { color: palette.textDim, fontStyle: 'italic' },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  emptyTitle: { color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  emptyBody: { color: palette.textDim, fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 300 },
  primaryBtn: { backgroundColor: palette.primary, borderRadius: radius.md, paddingHorizontal: spacing.xl, paddingVertical: 14, marginTop: spacing.sm },
  primaryBtnText: { color: palette.onPrimary, fontWeight: '600', fontSize: 15 },
  scopeNote: { color: palette.textDim, fontSize: 12, lineHeight: 17, paddingHorizontal: spacing.lg, marginBottom: spacing.xl },
});

export default function AgencyDashboardScreen() {
  return <AgencyDashboardContent />;
}
