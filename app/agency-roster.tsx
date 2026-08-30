import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Image, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api, ApiError, type AgencyRosterEntry } from '@/lib/api';
import { useFocusEffect } from 'expo-router';
import Toast from 'react-native-toast-message';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * The creators this agency represents.
 *
 * `Representation` is the only thing recording that a creator agreed to be
 * represented, and `approvedByCreator` is the part that matters: delegation is
 * the creator's to grant, never the agency's to assume. So an unapproved row is
 * shown as waiting rather than folded in with the rest.
 *
 * The previous version listed three creators who did not exist, with a "tier"
 * and a "booking rate" that were literals, and fetched avatars from
 * ui-avatars.com — which sent every creator's name to a third party.
 */
function AgencyRosterContent() {
  const router = useRouter();
  const [roster, setRoster] = useState<AgencyRosterEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [noOrg, setNoOrg] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          setNoOrg(false);
          setRoster(await api.getAgencyRoster());
        } catch (e: any) {
          if (e instanceof ApiError && e.status === 400) setNoOrg(true);
          else Toast.show({ type: 'error', text1: 'Failed to load roster', text2: e.message });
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
        <ScreenTitle style={s.headerTitle}>Talent Roster</ScreenTitle>
        {/* No add button: a creator joins a roster by approving the
            representation themselves, which cannot be done from here. */}
        <View style={s.addBtn} />
      </View>

      <ScrollView contentContainerStyle={s.content}>
        {loading && !roster ? (
          <Loading color={palette.textDim} style={{ marginTop: spacing.xl }} />
        ) : null}

        {noOrg ? (
          <View style={s.empty}>
            <Ionicons name="people-outline" size={40} color={palette.textDim} />
            <Text style={s.emptyTitle}>You are not in an organisation</Text>
            <Text style={s.emptyBody}>Create one to represent creators as a team.</Text>
          </View>
        ) : null}

        {!!roster && roster.length === 0 && !noOrg ? (
          <View style={s.empty}>
            <Ionicons name="people-outline" size={40} color={palette.textDim} />
            <Text style={s.emptyTitle}>Nobody on your roster yet</Text>
            <Text style={s.emptyBody}>
              A creator appears here once they have approved your team to represent them.
            </Text>
          </View>
        ) : null}

        {roster?.map((entry) => {
          const c = entry.creator;
          const waiting = !entry.approvedByCreator;

          return (
            <PressableScale
              key={entry.id}
              style={s.card}
              onPress={() => router.push(`/creator-detail?id=${c.id}` as any)}
              accessibilityRole="button"
            >
              <View style={s.cardLeft}>
                {c.avatarUrl ? (
                  <Image source={{ uri: c.avatarUrl }} style={s.avatar} />
                ) : (
                  // Drawn locally rather than fetched: the old placeholder sent
                  // the creator's name to an external avatar service.
                  <View style={[s.avatar, s.avatarFallback]}>
                    <Text style={s.avatarInitial}>{(c.name ?? '?').charAt(0).toUpperCase()}</Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={s.creatorName}>{c.name}</Text>
                  <Text style={s.creatorNiche}>
                    {[c.niche, c.category].filter(Boolean).join(' • ') || 'No niche set'}
                  </Text>
                  <Text style={s.managedBy}>Managed by {entry.managedBy.name}</Text>
                </View>
              </View>
              <View style={s.cardRight}>
                <View style={[s.pill, waiting ? s.pillWaiting : s.pillActive]}>
                  <Text style={[s.pillText, waiting ? s.pillTextWaiting : s.pillTextActive]}>
                    {waiting ? 'Awaiting creator' : entry.status}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={palette.border} />
              </View>
            </PressableScale>
          );
        })}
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
  avatarFallback: { backgroundColor: alpha(palette.primary, 0.15), alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { color: palette.primary, fontWeight: '700', fontSize: 16 },
  managedBy: { color: palette.textDim, fontSize: 11, marginTop: 2 },
  pill: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: spacing.xs },
  pillActive: { backgroundColor: alpha(palette.mint, 0.14) },
  pillWaiting: { backgroundColor: alpha(palette.amber, 0.14) },
  pillText: { fontSize: 10, fontWeight: '700' },
  pillTextActive: { color: palette.mint },
  pillTextWaiting: { color: palette.amber },
  empty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptyBody: { color: palette.textDim, fontSize: 13, lineHeight: 19, textAlign: 'center', maxWidth: 280 },
  content: { padding: spacing.lg, gap: spacing.md },
  
  card: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: palette.surface, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border },
  cardLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: palette.bg },
  creatorName: { fontSize: 15, fontWeight: '600', color: palette.text, marginBottom: spacing.xs },
  creatorNiche: { fontSize: 13, color: palette.textDim },
  
  cardRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  statBox: { alignItems: 'flex-end' },
  statVal: { fontSize: 14, fontWeight: '700', color: palette.mint },
  statLabel: { fontSize: 11, color: palette.textDim, marginTop: 2 },
});

export default function AgencyRosterScreen() {
  return <AgencyRosterContent />;
}
