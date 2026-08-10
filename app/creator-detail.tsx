import React from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { fromMinor } from '@/lib/money';
import { showToast } from '@/components/Toast';

/** 1_200_000 -> "1.2M". Follower counts read badly with digit grouping. */
function compactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { moneyShort } from '../lib/money';

const { width } = Dimensions.get('window');

export default function CreatorDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();

  /**
   * The creator this screen was asked for.
   *
   * It ignored the route id and rendered Priya Sharma to everyone — the same
   * shape of bug campaign detail had. Counts that the API cannot answer yet
   * (campaigns run, completion rate, response time, rating) are left out
   * rather than invented, so nothing here is a number nobody measured.
   */
  const { data: remote } = useServerData(
    () => api.getUser(String(id)) as Promise<any>,
    null as any,
  );
  const p = remote?.creatorProfile;

  const creator = {
    id: remote?.id ?? '',
    name: remote?.name ?? '',
    handle: remote?.handle ? `@${remote.handle}` : '',
    bio: remote?.bio ?? '',
    verified: Boolean(remote?.verified),
    totalFollowers: p?.totalFollowers ? compactCount(p.totalFollowers) : '—',
    avgEngagement: p?.avgEngagement != null ? `${p.avgEngagement}%` : '—',
    ratePerPost: p?.ratePerPost != null ? fromMinor(Number(p.ratePerPost)) : 0,
    location: [p?.locationCity, p?.locationCountry].filter(Boolean).join(', ') || '—',
    platforms: [
      p?.instagramHandle && { name: 'Instagram', followers: p.instagramHandle, icon: 'logo-instagram' },
      p?.youtubeHandle && { name: 'YouTube', followers: p.youtubeHandle, icon: 'logo-youtube' },
      p?.tiktokHandle && { name: 'TikTok', followers: p.tiktokHandle, icon: 'logo-tiktok' },
    ].filter(Boolean) as { name: string; followers: string; icon: string }[],
    categories: [p?.niche, p?.category].filter(Boolean) as string[],
  };

  /** Opens a real conversation with this creator. */
  const message = async () => {
    if (!creator.id) return;
    try {
      const convo: any = await api.createConversation(creator.id);
      router.push({ pathname: '/conversation', params: { id: convo.id, name: creator.name } });
    } catch (err) {
      showToast('error', 'Could not open chat', err instanceof Error ? err.message : 'Try again.');
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => notReady('Save')} style={s.backBtn}>
          <Ionicons name="bookmark-outline" size={20} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Profile Header */}
        <View style={s.profileHeader}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatarGrad}>
            <Text style={s.avatarText}>{creator.name[0]}</Text>
          </LinearGradient>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: spacing.md }}>
            <Text style={s.profileName}>{creator.name}</Text>
            {creator.verified && <Ionicons name="checkmark-circle" size={18} color={palette.mint} />}
          </View>
          <Text style={s.profileHandle}>{creator.handle}</Text>
          <Text style={s.profileBio}>{creator.bio}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
            <Ionicons name="location-outline" size={14} color={palette.textDim} />
            <Text style={s.profileLocation}>{creator.location}</Text>
          </View>
        </View>

        {/* Stats */}
        <View style={s.statsRow}>
          {[
            { value: creator.totalFollowers, label: 'Followers', color: palette.primary },
            { value: creator.avgEngagement, label: 'Engagement', color: palette.mint },
            { value: moneyShort(creator.ratePerPost), label: 'Per Post', color: palette.amber },
          ].map((stat, i) => (
            <View key={i} style={s.statCard}>
              <Text style={[s.statValue, { color: stat.color }]}>{stat.value}</Text>
              <Text style={s.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>

        {/* Action Buttons */}
        <View style={s.actionRow}>
          <TouchableOpacity onPress={() => notReady('Send')} style={{ flex: 1 }}>
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.primaryBtn}>
              <Ionicons name="send" size={16} color="#fff" />
              <Text style={s.primaryBtnText}>Send Proposal</Text>
            </LinearGradient>
          </TouchableOpacity>
          <TouchableOpacity onPress={message} style={s.secondaryBtn}>
            <Ionicons name="chatbubble-outline" size={18} color={palette.primary} />
          </TouchableOpacity>
        </View>

        {/* Platforms */}
        <Text style={s.sectionTitle}>Platforms</Text>
        <View style={s.platformRow}>
          {creator.platforms.map((p, i) => (
            <View key={i} style={s.platformCard}>
              <Ionicons name={p.icon as any} size={22} color={palette.primary} />
              <Text style={s.platformName}>{p.name}</Text>
              <Text style={s.platformFollowers}>{p.followers}</Text>
            </View>
          ))}
        </View>

        {/* Categories */}
        <Text style={s.sectionTitle}>Categories</Text>
        <View style={s.tagRow}>
          {creator.categories.map(cat => (
            <View key={cat} style={s.tag}>
              <Text style={s.tagText}>{cat}</Text>
            </View>
          ))}
        </View>

        {/* Performance and "Brands Worked With" used to sit here as four
            invented figures — 24 campaigns, 98% completion, 2h response, 4.9
            rating — and five brand chips. Nothing measures any of them, so
            they are gone rather than fabricated per creator. They come back
            when campaign history and reviews have an API. */}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  profileHeader: { alignItems: 'center', paddingHorizontal: spacing.lg },
  avatarGrad: {
    width: 80, height: 80, borderRadius: 40,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 32, fontWeight: '800', color: '#fff' },
  profileName: { fontSize: 22, fontWeight: '800', color: palette.text },
  profileHandle: { fontSize: 14, color: palette.textDim, marginTop: 2 },
  profileBio: { fontSize: 13, color: palette.textMuted, textAlign: 'center', lineHeight: 20, marginTop: spacing.sm, paddingHorizontal: spacing.xl },
  profileLocation: { fontSize: 12, color: palette.textDim },
  statsRow: {
    flexDirection: 'row', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginTop: spacing.xl,
  },
  statCard: {
    flex: 1, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.md, alignItems: 'center',
    borderWidth: 1, borderColor: palette.border,
  },
  statValue: { fontSize: 16, fontWeight: '800' },
  statLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  actionRow: {
    flexDirection: 'row', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginTop: spacing.lg,
  },
  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 14, borderRadius: radius.lg,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
  secondaryBtn: {
    width: 48, height: 48, borderRadius: radius.lg,
    backgroundColor: alpha(palette.primary, 0.12),
    alignItems: 'center', justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md,
  },
  platformRow: {
    flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg,
  },
  platformCard: {
    flex: 1, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.md, alignItems: 'center',
    borderWidth: 1, borderColor: palette.border,
  },
  platformName: { fontSize: 11, color: palette.textDim, marginTop: 6 },
  platformFollowers: { fontSize: 14, fontWeight: '700', color: palette.text, marginTop: 2 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  tag: {
    paddingHorizontal: 12, paddingVertical: 6,
    backgroundColor: alpha(palette.primary, 0.1), borderRadius: radius.pill,
  },
  tagText: { fontSize: 12, fontWeight: '600', color: palette.primaryLight },
  perfGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  perfItem: {
    width: (width - spacing.lg * 2 - spacing.sm) / 2 - 1,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, alignItems: 'center', borderWidth: 1, borderColor: palette.border,
  },
  perfValue: { fontSize: 18, fontWeight: '800', color: palette.text, marginTop: spacing.sm },
  perfLabel: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  brandChip: {
    paddingHorizontal: 14, paddingVertical: 8,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.pill,
    borderWidth: 1, borderColor: palette.border,
  },
  brandChipText: { fontSize: 12, fontWeight: '600', color: palette.textMuted },
});
