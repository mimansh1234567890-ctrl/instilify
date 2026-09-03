import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api, ApiError, type AgencyClient } from '@/lib/api';
import { fromMinor, money } from '@/lib/money';
import { useFocusEffect } from 'expo-router';
import Toast from 'react-native-toast-message';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * The brands this agency runs campaigns for.
 *
 * Derived from campaigns, because there is no client list in the product — an
 * agency's relationship with a brand exists only as the work between them. The
 * previous version of this screen listed Nike India, L'Oréal Paris and Zomato,
 * none of which were real, along with a "Switch to Client Portal" button that
 * did nothing and an add button with no handler.
 */
function AgencyClientsContent() {
  const router = useRouter();
  const [clients, setClients] = useState<AgencyClient[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [noOrg, setNoOrg] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          setNoOrg(false);
          setClients(await api.getAgencyClients());
        } catch (e: any) {
          if (e instanceof ApiError && e.status === 400) setNoOrg(true);
          else Toast.show({ type: 'error', text1: 'Failed to load clients', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Brand Clients</ScreenTitle>
        {/* The add button here had no handler. A brand becomes a client by
            having a campaign run for them, so there is nothing to add from
            this screen. */}
        <View style={s.addBtn} />
      </View>

      <ScrollView contentContainerStyle={s.content}>
        {loading && !clients ? (
          <Loading color={palette.textDim} style={{ marginTop: spacing.xl }} />
        ) : null}

        {noOrg ? (
          <View style={s.empty}>
            <Ionicons name="business-outline" size={40} color={palette.textDim} />
            <Text style={s.emptyTitle}>You are not in an organisation</Text>
            <Text style={s.emptyBody}>Create one to track the brands your team works with.</Text>
          </View>
        ) : null}

        {!!clients && clients.length === 0 && !noOrg ? (
          <View style={s.empty}>
            <Ionicons name="business-outline" size={40} color={palette.textDim} />
            <Text style={s.emptyTitle}>No clients yet</Text>
            <Text style={s.emptyBody}>
              A brand appears here once your organisation runs a campaign for them.
            </Text>
          </View>
        ) : null}

        {clients?.map((client) => (
          <View key={client.id} style={s.card}>
            <View style={s.cardHeader}>
              <View style={s.cardIcon}>
                <Ionicons name="business" size={20} color={palette.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>{client.companyName ?? client.name}</Text>
                {/* Shown only when the brand filled it in — never a guess. */}
                {client.industry ? <Text style={s.cardSub}>{client.industry}</Text> : null}
              </View>
              {client.campaignsLive > 0 ? (
                <View style={[s.badge, s.badgeActive]}>
                  <Text style={[s.badgeText, s.badgeTextActive]}>
                    {client.campaignsLive} LIVE
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={s.cardMetrics}>
              <View style={s.metric}>
                <Text style={s.metricLabel}>Campaigns</Text>
                <Text style={s.metricVal}>{client.campaignsTotal}</Text>
              </View>
              {/* Dropped, not zeroed, when the role does not include
                  financials: `Number(null)` is 0 and "₹0" beside a client's
                  name is a claim about that client, not a redaction. */}
              {client.budgetCommitted !== null ? (
                <View style={s.metric}>
                  <Text style={s.metricLabel}>Budget Committed</Text>
                  <Text style={s.metricVal}>{money(fromMinor(Number(client.budgetCommitted)))}</Text>
                </View>
              ) : null}
            </View>
          </View>
        ))}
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
  content: { padding: spacing.lg, gap: spacing.md },
  
  card: { backgroundColor: palette.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, overflow: 'hidden' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  cardIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: alpha(palette.primary, 0.1), justifyContent: 'center', alignItems: 'center' },
  cardTitle: { fontSize: 16, fontWeight: '600', color: palette.text, marginBottom: 2 },
  cardSub: { fontSize: 13, color: palette.textDim },
  
  badge: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.md },
  badgeActive: { backgroundColor: alpha(palette.mint, 0.1) },
  badgePaused: { backgroundColor: alpha(palette.amber, 0.1) },
  badgeText: { fontSize: 10, fontWeight: '700' },
  badgeTextActive: { color: palette.mint },
  badgeTextPaused: { color: palette.amber },
  
  cardMetrics: { flexDirection: 'row', padding: spacing.md },
  metric: { flex: 1 },
  metricLabel: { fontSize: 12, color: palette.textDim, marginBottom: spacing.xs },
  metricVal: { fontSize: 16, fontWeight: '600', color: palette.text },
  
  cardActions: { padding: spacing.md, paddingTop: 0 },
  switchBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: alpha(palette.primary, 0.1), paddingVertical: spacing.md, borderRadius: radius.md },
  switchBtnText: { color: palette.primary, fontSize: 14, fontWeight: '600' },
});

export default function AgencyClientsScreen() {
  return <AgencyClientsContent />;
}
