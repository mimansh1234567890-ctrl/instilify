import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions, Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { BarChart } from '@/components/Charts';
import { useAuth } from '@/lib/auth';
import { notReady } from '@/lib/actions';

const { width } = Dimensions.get('window');

export default function MediaKitScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'overview' | 'audience' | 'rates'>('overview');

  const profile = {
    name: user?.name || 'Creator',
    handle: '@' + (user?.handle || 'creator'),
    bio: 'Fashion & lifestyle creator helping brands tell authentic stories through visually stunning content.',
    location: 'Mumbai, India',
    categories: ['Fashion', 'Lifestyle', 'Beauty', 'Travel'],
    platforms: [
      { name: 'Instagram', icon: 'logo-instagram', followers: '1.2M', engagement: '4.8%', color: '#E4405F' },
      { name: 'YouTube', icon: 'logo-youtube', followers: '350K', engagement: '6.2%', color: '#FF0000' },
      { name: 'TikTok', icon: 'logo-tiktok', followers: '180K', engagement: '8.1%', color: '#000' },
    ],
    totalFollowers: '1.73M',
    avgEngagement: '5.4%',
    monthlyReach: '4.2M',
    avgViews: '125K',
    demographics: {
      gender: { female: 68, male: 29, other: 3 },
      age: [
        { label: '13-17', value: 8 },
        { label: '18-24', value: 42 },
        { label: '25-34', value: 35 },
        { label: '35-44', value: 11 },
        { label: '45+', value: 4 },
      ],
      topCities: ['Mumbai', 'Delhi', 'Bangalore', 'Pune', 'Hyderabad'],
    },
    rates: [
      { type: 'Instagram Reel', price: '₹50,000', duration: '30-60s' },
      { type: 'Instagram Story', price: '₹15,000', duration: '15s' },
      { type: 'Instagram Post', price: '₹35,000', duration: 'Static' },
      { type: 'YouTube Short', price: '₹40,000', duration: '60s' },
      { type: 'YouTube Video', price: '₹1,50,000', duration: '8-15 min' },
      { type: 'Brand Ambassador', price: '₹5,00,000+', duration: '3 months' },
    ],
    pastBrands: ['Nike', 'Zara', "L'Oréal", 'Samsung', 'Sephora', 'H&M', 'Adidas', 'Boat'],
    monthlyGrowth: [12, 18, 15, 22, 28, 35, 31, 42, 38, 45, 52, 48],
  };

  const handleShare = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await Share.share({
        message: `Check out my media kit on Instilify!\n\n${profile.name} (${profile.handle})\n${profile.totalFollowers} followers · ${profile.avgEngagement} engagement\n\nhttps://instilify.com/kit/${user?.handle || 'creator'}`,
      });
    } catch {}
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Media Kit</Text>
        <TouchableOpacity onPress={handleShare} style={s.backBtn}>
          <Ionicons name="share-outline" size={20} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Profile Card */}
        <View style={s.profileCard}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.profileGrad}>
            <View style={s.profileAvatar}>
              <Text style={s.profileAvatarText}>{profile.name[0]}</Text>
            </View>
            <Text style={s.profileName}>{profile.name}</Text>
            <Text style={s.profileHandle}>{profile.handle}</Text>
            <Text style={s.profileBio}>{profile.bio}</Text>
            <View style={s.profileStats}>
              {[
                { value: profile.totalFollowers, label: 'Followers' },
                { value: profile.avgEngagement, label: 'Engagement' },
                { value: profile.monthlyReach, label: 'Monthly Reach' },
              ].map((stat, i) => (
                <View key={i} style={s.profileStat}>
                  <Text style={s.profileStatValue}>{stat.value}</Text>
                  <Text style={s.profileStatLabel}>{stat.label}</Text>
                </View>
              ))}
            </View>
          </LinearGradient>
        </View>

        {/* Tabs */}
        <View style={s.tabRow}>
          {(['overview', 'audience', 'rates'] as const).map(tab => (
            <TouchableOpacity
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={[s.tab, activeTab === tab && s.tabActive]}
            >
              <Text style={[s.tabText, activeTab === tab && s.tabTextActive]}>
                {tab[0].toUpperCase() + tab.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {activeTab === 'overview' && (
          <View style={s.tabContent}>
            {/* Platforms */}
            <Text style={s.sectionTitle}>Platforms</Text>
            <View style={{ gap: spacing.sm }}>
              {profile.platforms.map((p, i) => (
                <View key={i} style={s.platformRow}>
                  <View style={[s.platformIcon, { backgroundColor: alpha(p.color, 0.12) }]}>
                    <Ionicons name={p.icon as any} size={20} color={p.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.platformName}>{p.name}</Text>
                    <Text style={s.platformSub}>{p.followers} followers</Text>
                  </View>
                  <View style={s.engBadge}>
                    <Text style={s.engText}>{p.engagement} eng</Text>
                  </View>
                </View>
              ))}
            </View>

            {/* Growth Chart */}
            <Text style={s.sectionTitle}>Monthly Growth</Text>
            <View style={s.chartCard}>
              <BarChart
                data={profile.monthlyGrowth}
                color={palette.primary}
                height={100}
                labels={['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']}
              />
            </View>

            {/* Categories */}
            <Text style={s.sectionTitle}>Content Categories</Text>
            <View style={s.tagRow}>
              {profile.categories.map(cat => (
                <View key={cat} style={s.tag}>
                  <Text style={s.tagText}>{cat}</Text>
                </View>
              ))}
            </View>

            {/* Past Brands */}
            <Text style={s.sectionTitle}>Brands Collaborated</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
              {profile.pastBrands.map(brand => (
                <View key={brand} style={s.brandChip}>
                  <Text style={s.brandChipText}>{brand}</Text>
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {activeTab === 'audience' && (
          <View style={s.tabContent}>
            {/* Gender */}
            <Text style={s.sectionTitle}>Gender Distribution</Text>
            <View style={s.genderRow}>
              {[
                { label: 'Female', value: profile.demographics.gender.female, color: palette.pink },
                { label: 'Male', value: profile.demographics.gender.male, color: palette.blue },
                { label: 'Other', value: profile.demographics.gender.other, color: palette.textDim },
              ].map((g, i) => (
                <View key={i} style={s.genderCard}>
                  <Text style={[s.genderValue, { color: g.color }]}>{g.value}%</Text>
                  <Text style={s.genderLabel}>{g.label}</Text>
                  <View style={[s.genderBar, { width: `${g.value}%` as any, backgroundColor: g.color }]} />
                </View>
              ))}
            </View>

            {/* Age */}
            <Text style={s.sectionTitle}>Age Distribution</Text>
            <View style={s.chartCard}>
              <BarChart
                data={profile.demographics.age.map(a => a.value)}
                labels={profile.demographics.age.map(a => a.label)}
                color={palette.mint}
                height={90}
                showValues
              />
            </View>

            {/* Top Cities */}
            <Text style={s.sectionTitle}>Top Cities</Text>
            <View style={{ gap: spacing.sm }}>
              {profile.demographics.topCities.map((city, i) => (
                <View key={city} style={s.cityRow}>
                  <Text style={s.cityRank}>#{i + 1}</Text>
                  <Text style={s.cityName}>{city}</Text>
                  <View style={s.cityBar}>
                    <View style={[s.cityBarFill, { width: `${100 - i * 18}%` as any }]} />
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        {activeTab === 'rates' && (
          <View style={s.tabContent}>
            <Text style={s.sectionTitle}>Content Rates</Text>
            {profile.rates.map((rate, i) => (
              <View key={i} style={s.rateCard}>
                <View style={{ flex: 1 }}>
                  <Text style={s.rateType}>{rate.type}</Text>
                  <Text style={s.rateDuration}>{rate.duration}</Text>
                </View>
                <Text style={s.ratePrice}>{rate.price}</Text>
              </View>
            ))}

            {/* CTA */}
            <TouchableOpacity onPress={() => notReady('Send')} style={{ marginTop: spacing.xl }}>
              <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.ctaBtn}>
                <Ionicons name="send" size={18} color="#fff" />
                <Text style={s.ctaBtnText}>Contact for Custom Package</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        )}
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
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  profileCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  profileGrad: { padding: spacing.xl, alignItems: 'center' },
  profileAvatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  profileAvatarText: { fontSize: 28, fontWeight: '800', color: '#fff' },
  profileName: { fontSize: 22, fontWeight: '800', color: '#fff' },
  profileHandle: { fontSize: 14, color: 'rgba(255,255,255,0.7)', marginTop: 2 },
  profileBio: { fontSize: 13, color: 'rgba(255,255,255,0.8)', textAlign: 'center', marginTop: spacing.md, lineHeight: 20, paddingHorizontal: spacing.lg },
  profileStats: { flexDirection: 'row', marginTop: spacing.xl, gap: spacing.lg },
  profileStat: { alignItems: 'center' },
  profileStatValue: { fontSize: 18, fontWeight: '800', color: '#fff' },
  profileStatLabel: { fontSize: 10, color: 'rgba(255,255,255,0.6)', marginTop: 2 },
  tabRow: {
    flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.lg,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: 3,
    borderWidth: 1, borderColor: palette.border,
  },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: radius.md },
  tabActive: { backgroundColor: alpha(palette.primary, 0.15) },
  tabText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  tabTextActive: { color: palette.primary },
  tabContent: { paddingHorizontal: spacing.lg },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8, marginTop: spacing.xl, marginBottom: spacing.md,
  },
  platformRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, borderWidth: 1, borderColor: palette.border,
  },
  platformIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  platformName: { fontSize: 14, fontWeight: '700', color: palette.text },
  platformSub: { fontSize: 12, color: palette.textDim, marginTop: 2 },
  engBadge: { backgroundColor: alpha(palette.mint, 0.12), paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  engText: { fontSize: 11, fontWeight: '700', color: palette.mint },
  chartCard: {
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, borderWidth: 1, borderColor: palette.border,
  },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tag: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: alpha(palette.primary, 0.1), borderRadius: radius.pill },
  tagText: { fontSize: 12, fontWeight: '600', color: palette.primaryLight },
  brandChip: {
    paddingHorizontal: 14, paddingVertical: 8,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.pill,
    borderWidth: 1, borderColor: palette.border,
  },
  brandChipText: { fontSize: 12, fontWeight: '600', color: palette.textMuted },
  genderRow: { gap: spacing.sm },
  genderCard: {
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, borderWidth: 1, borderColor: palette.border,
  },
  genderValue: { fontSize: 22, fontWeight: '800' },
  genderLabel: { fontSize: 12, color: palette.textDim, marginTop: 2 },
  genderBar: { height: 4, borderRadius: 2, marginTop: spacing.sm, maxWidth: '100%' },
  cityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cityRank: { fontSize: 12, fontWeight: '700', color: palette.textGhost, width: 24 },
  cityName: { fontSize: 14, fontWeight: '600', color: palette.text, width: 90 },
  cityBar: { flex: 1, height: 6, backgroundColor: palette.surfaceHigh, borderRadius: 3, overflow: 'hidden' },
  cityBarFill: { height: 6, backgroundColor: palette.primary, borderRadius: 3 },
  rateCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  rateType: { fontSize: 14, fontWeight: '700', color: palette.text },
  rateDuration: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  ratePrice: { fontSize: 16, fontWeight: '800', color: palette.mint },
  ctaBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 16, borderRadius: radius.lg,
  },
  ctaBtnText: { fontSize: 15, fontWeight: '700', color: '#fff' },
});
