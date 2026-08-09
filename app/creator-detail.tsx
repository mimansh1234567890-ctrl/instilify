import React from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { moneyShort } from '../lib/money';

const { width } = Dimensions.get('window');

export default function CreatorDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();

  const creator = {
    name: 'Priya Sharma',
    handle: '@priya_creates',
    bio: 'Fashion & lifestyle creator from Mumbai. I help brands tell authentic stories through visually stunning content.',
    verified: true,
    totalFollowers: '1.2M',
    avgEngagement: '4.8%',
    ratePerPost: 5000,
    location: 'Mumbai, India',
    platforms: [
      { name: 'Instagram', followers: '820K', icon: 'logo-instagram' },
      { name: 'YouTube', followers: '350K', icon: 'logo-youtube' },
      { name: 'TikTok', followers: '180K', icon: 'logo-tiktok' },
    ],
    categories: ['Fashion', 'Lifestyle', 'Beauty'],
    pastBrands: ['Nike', 'Zara', "L'Oréal", 'Sephora', 'H&M'],
    stats: {
      campaigns: 24,
      completionRate: '98%',
      avgResponseTime: '2h',
      rating: 4.9,
    },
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
            { value: String(creator.stats.rating), label: 'Rating', color: palette.pink },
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
          <TouchableOpacity onPress={() => notReady('Message')} style={s.secondaryBtn}>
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

        {/* Performance */}
        <Text style={s.sectionTitle}>Performance</Text>
        <View style={s.perfGrid}>
          {[
            { icon: 'rocket-outline', label: 'Campaigns', value: creator.stats.campaigns },
            { icon: 'checkmark-done-outline', label: 'Completion', value: creator.stats.completionRate },
            { icon: 'time-outline', label: 'Response', value: creator.stats.avgResponseTime },
            { icon: 'star-outline', label: 'Rating', value: `${creator.stats.rating}/5` },
          ].map((p, i) => (
            <View key={i} style={s.perfItem}>
              <Ionicons name={p.icon as any} size={18} color={palette.primary} />
              <Text style={s.perfValue}>{p.value}</Text>
              <Text style={s.perfLabel}>{p.label}</Text>
            </View>
          ))}
        </View>

        {/* Past Brands */}
        <Text style={s.sectionTitle}>Brands Worked With</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {creator.pastBrands.map(brand => (
            <View key={brand} style={s.brandChip}>
              <Text style={s.brandChipText}>{brand}</Text>
            </View>
          ))}
        </ScrollView>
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
