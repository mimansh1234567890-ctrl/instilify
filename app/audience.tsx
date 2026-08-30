import React, { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { EmptyState } from '@/components/EmptyState';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

type SocialAccount = {
  id: string;
  platform: string;
  username: string;
  followers: number;
  engagementRate: number | null;
  lastSyncedAt: string | null;
  status: string;
};

const PLATFORM_META: Record<string, { icon: string; color: string }> = {
  INSTAGRAM: { icon: 'logo-instagram', color: '#E4405F' },
  YOUTUBE: { icon: 'logo-youtube', color: '#FF0000' },
  TIKTOK: { icon: 'musical-notes', color: '#000000' },
  TWITTER: { icon: 'logo-twitter', color: '#1DA1F2' },
  FACEBOOK: { icon: 'logo-facebook', color: '#1877F2' },
  LINKEDIN: { icon: 'logo-linkedin', color: '#0A66C2' },
};

function formatFollowers(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function AudienceScreenContent() {
  const router = useRouter();
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setLoading(true);
      api.getSocialAccounts()
        .then((data: SocialAccount[]) => { if (!cancelled) setAccounts(data); })
        .catch((err: any) => { if (!cancelled) setError(err.message); })
        .finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }, []),
  );

  const totalFollowers = accounts.reduce((s, a) => s + (a.followers ?? 0), 0);
  const connected = accounts.filter(a => a.status === 'CONNECTED');

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Audience</ScreenTitle>
        <PressableScale onPress={() => router.push('/connect-socials')} style={s.backBtn} accessibilityLabel="Connect a social account">
          <Ionicons name="add" size={22} color={palette.text} />
        </PressableScale>
      </View>

      {loading ? (
        <Loading size="large" color={palette.primary} style={{ marginTop: 60 }} />
      ) : error ? (
        <View style={{ alignItems: 'center', padding: 40 }}>
          <Ionicons name="alert-circle-outline" size={40} color={palette.danger} />
          <Text style={{ color: palette.textDim, marginTop: spacing.md }}>{error}</Text>
        </View>
      ) : accounts.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title="No social accounts connected"
          subtitle="Connect your platforms to see audience data"
          actionLabel="Connect"
          onAction={() => router.push('/connect-socials')}
        />
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          {/* Summary card */}
          <View style={s.summaryCard}>
            <Text style={s.summaryLabel}>Total Reach</Text>
            <Text style={s.summaryValue}>{formatFollowers(totalFollowers)}</Text>
            <Text style={s.summaryNote}>
              across {connected.length} connected platform{connected.length !== 1 ? 's' : ''}
            </Text>
          </View>

          {/* Per-platform cards */}
          <Text style={s.sectionTitle}>Connected Platforms</Text>
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
            {accounts.map(a => {
              const meta = PLATFORM_META[a.platform] ?? { icon: 'globe-outline', color: palette.textDim };
              return (
                <View key={a.id} style={s.platformCard}>
                  <View style={[s.platformIcon, { backgroundColor: alpha(meta.color, 0.1) }]}>
                    <Ionicons name={meta.icon as any} size={22} color={meta.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.platformName}>{a.platform}</Text>
                    <Text style={s.platformHandle}>@{a.username}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={s.platformFollowers}>{formatFollowers(a.followers)}</Text>
                    {a.engagementRate != null && (
                      <Text style={s.platformEr}>{a.engagementRate.toFixed(1)}% ER</Text>
                    )}
                  </View>
                  <View style={[s.statusDot, { backgroundColor: a.status === 'CONNECTED' ? palette.mint : palette.amber }]} />
                </View>
              );
            })}
          </View>

          {/* Sync info */}
          {connected.length > 0 && (
            <View style={s.syncInfo}>
              <Ionicons name="time-outline" size={14} color={palette.textGhost} />
              <Text style={s.syncText}>
                Last synced: {connected[0]?.lastSyncedAt
                  ? shortDate(connected[0].lastSyncedAt)
                  : 'Never'}
              </Text>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  summaryCard: { marginHorizontal: spacing.lg, padding: spacing.xl, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border, alignItems: 'center', marginBottom: spacing.lg },
  summaryLabel: { fontSize: 12, fontWeight: '600', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8 },
  summaryValue: { fontSize: 36, fontWeight: '800', color: palette.text, marginTop: spacing.xs },
  summaryNote: { fontSize: 12, color: palette.textGhost, marginTop: spacing.xs },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  platformCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  platformIcon: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  platformName: { fontSize: 13, fontWeight: '700', color: palette.text },
  platformHandle: { fontSize: 11, color: palette.textDim },
  platformFollowers: { fontSize: 15, fontWeight: '700', color: palette.mint },
  platformEr: { fontSize: 11, color: palette.textDim },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  syncInfo: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', marginTop: spacing.lg },
  syncText: { fontSize: 11, color: palette.textGhost },
});

export default function AudienceScreen() {
  return <AudienceScreenContent />;
}
