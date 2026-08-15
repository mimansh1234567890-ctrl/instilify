import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { BarChart } from '@/components/Charts';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

function BrandDetailScreenContent() {
  const router = useRouter();
  const { name } = useLocalSearchParams<{ name: string }>();
  const [activeTab, setActiveTab] = useState<'overview' | 'campaigns' | 'creators'>('overview');

  const brand = {
    name: name || 'Nike India',
    industry: 'Fashion & Sportswear',
    website: 'nike.com',
    location: 'Mumbai, India',
    totalSpend: '₹12.5L',
    activeCampaigns: 3,
    totalCampaigns: 18,
    avgROI: '340%',
    creatorsWorked: 45,
    rating: 4.8,
    contactName: 'Rohit Mehta',
    contactEmail: 'rohit@nike.com',
    contactRole: 'Marketing Head',
    monthlySpend: [15, 22, 18, 30, 25, 42, 38, 55, 48, 62, 58, 72],
    campaigns: [
      { name: 'Summer Fashion', status: 'active', budget: '₹5L', creators: 8, roi: '420%' },
      { name: 'Air Max Launch', status: 'active', budget: '₹3L', creators: 5, roi: '310%' },
      { name: 'Festival Collection', status: 'completed', budget: '₹2L', creators: 12, roi: '280%' },
      { name: 'Winter Gear', status: 'draft', budget: '₹4L', creators: 0, roi: '-' },
    ],
    topCreators: [
      { name: 'Priya Sharma', handle: '@priya_creates', campaigns: 6, earned: '₹3.2L', rating: 5.0 },
      { name: 'Rahul Tech', handle: '@tech_rahul', campaigns: 4, earned: '₹2.1L', rating: 4.8 },
      { name: 'Aisha Beauty', handle: '@beauty_aisha', campaigns: 3, earned: '₹1.5L', rating: 4.9 },
    ],
  };

  const statusColor: Record<string, string> = { active: palette.mint, completed: palette.blue, draft: palette.textDim };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Brand</Text>
        <TouchableOpacity onPress={() => notReady('More options')} style={s.backBtn}>
          <Ionicons name="ellipsis-horizontal" size={20} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Brand Hero */}
        <View style={s.heroCard}>
          <LinearGradient colors={['#1a1a3e', '#2d1b69']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.heroGrad}>
            <View style={s.heroAvatar}>
              <Text style={s.heroAvatarText}>{brand.name[0]}</Text>
            </View>
            <Text style={s.heroName}>{brand.name}</Text>
            <Text style={s.heroIndustry}>{brand.industry}</Text>
            <View style={s.heroStats}>
              {[
                { value: brand.totalSpend, label: 'Total Spend' },
                { value: brand.avgROI, label: 'Avg ROI' },
                { value: brand.creatorsWorked.toString(), label: 'Creators' },
              ].map((stat, i) => (
                <View key={i} style={s.heroStat}>
                  <Text style={s.heroStatValue}>{stat.value}</Text>
                  <Text style={s.heroStatLabel}>{stat.label}</Text>
                </View>
              ))}
            </View>
            <View style={s.heroBtns}>
              <TouchableOpacity onPress={() => notReady('Message')} style={s.heroBtn}>
                <Ionicons name="chatbubble" size={16} color="#fff" />
                <Text style={s.heroBtnText}>Message</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => notReady('Call')} style={[s.heroBtn, { backgroundColor: 'rgba(255,255,255,0.15)' }]}>
                <Ionicons name="call" size={16} color="#fff" />
                <Text style={s.heroBtnText}>Call</Text>
              </TouchableOpacity>
            </View>
          </LinearGradient>
        </View>

        {/* Tabs */}
        <View style={s.tabRow}>
          {(['overview', 'campaigns', 'creators'] as const).map(tab => (
            <TouchableOpacity key={tab} onPress={() => setActiveTab(tab)} style={[s.tab, activeTab === tab && s.tabActive]}>
              <Text style={[s.tabText, activeTab === tab && s.tabTextActive]}>{tab[0].toUpperCase() + tab.slice(1)}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {activeTab === 'overview' && (
          <View style={s.tabContent}>
            {/* Contact */}
            <Text style={s.sectionTitle}>Primary Contact</Text>
            <View style={s.contactCard}>
              <View style={s.contactAvatar}>
                <Text style={s.contactAvatarText}>{brand.contactName[0]}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.contactName}>{brand.contactName}</Text>
                <Text style={s.contactRole}>{brand.contactRole}</Text>
                <Text style={s.contactEmail}>{brand.contactEmail}</Text>
              </View>
              <TouchableOpacity onPress={() => notReady('Email')} style={s.contactBtn}>
                <Ionicons name="mail" size={16} color={palette.primary} />
              </TouchableOpacity>
            </View>

            {/* Spend Chart */}
            <Text style={s.sectionTitle}>Monthly Spend Trend</Text>
            <View style={s.chartCard}>
              <BarChart data={brand.monthlySpend} labels={['J','F','M','A','M','J','J','A','S','O','N','D']} color={palette.mint} height={100} showValues />
            </View>

            {/* Details */}
            <Text style={s.sectionTitle}>Details</Text>
            <View style={s.detailCard}>
              {[
                { icon: 'globe-outline', label: 'Website', value: brand.website },
                { icon: 'location-outline', label: 'Location', value: brand.location },
                { icon: 'star', label: 'Rating', value: `${brand.rating}/5.0` },
                { icon: 'rocket-outline', label: 'Total Campaigns', value: brand.totalCampaigns.toString() },
              ].map((item, i) => (
                <View key={i} style={s.detailRow}>
                  <Ionicons name={item.icon as any} size={16} color={palette.textDim} />
                  <Text style={s.detailLabel}>{item.label}</Text>
                  <Text style={s.detailValue}>{item.value}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {activeTab === 'campaigns' && (
          <View style={s.tabContent}>
            {brand.campaigns.map((camp, i) => (
              <TouchableOpacity onPress={() => notReady('Campaign details')} key={i} style={s.campCard} activeOpacity={0.7}>
                <View style={{ flex: 1 }}>
                  <Text style={s.campName}>{camp.name}</Text>
                  <Text style={s.campBudget}>{camp.budget} · {camp.creators} creators</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <View style={[s.campStatus, { backgroundColor: alpha(statusColor[camp.status], 0.12) }]}>
                    <Text style={[s.campStatusText, { color: statusColor[camp.status] }]}>{camp.status}</Text>
                  </View>
                  <Text style={[s.campROI, { color: camp.roi === '-' ? palette.textDim : palette.mint }]}>ROI: {camp.roi}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {activeTab === 'creators' && (
          <View style={s.tabContent}>
            {brand.topCreators.map((creator, i) => (
              <TouchableOpacity onPress={() => notReady('Creator profile')} key={i} style={s.creatorCard} activeOpacity={0.7}>
                <View style={s.creatorAvatar}>
                  <Text style={s.creatorAvatarText}>{creator.name[0]}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.creatorName}>{creator.name}</Text>
                  <Text style={s.creatorHandle}>{creator.handle}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.creatorEarned}>{creator.earned}</Text>
                  <Text style={s.creatorCamps}>{creator.campaigns} campaigns</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  heroCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  heroGrad: { padding: spacing.xl, alignItems: 'center' },
  heroAvatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  heroAvatarText: { fontSize: 26, fontWeight: '800', color: '#fff' },
  heroName: { fontSize: 22, fontWeight: '800', color: '#fff' },
  heroIndustry: { fontSize: 13, color: 'rgba(255,255,255,0.6)', marginTop: 4 },
  heroStats: { flexDirection: 'row', gap: spacing.xl, marginTop: spacing.xl },
  heroStat: { alignItems: 'center' },
  heroStatValue: { fontSize: 18, fontWeight: '800', color: '#fff' },
  heroStatLabel: { fontSize: 10, color: 'rgba(255,255,255,0.5)', marginTop: 2 },
  heroBtns: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl },
  heroBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: palette.primary, paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.pill },
  heroBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  tabRow: { flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: 3, borderWidth: 1, borderColor: palette.border },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: radius.md },
  tabActive: { backgroundColor: alpha(palette.primary, 0.15) },
  tabText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  tabTextActive: { color: palette.primary },
  tabContent: { paddingHorizontal: spacing.lg },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: spacing.lg, marginBottom: spacing.md },
  contactCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  contactAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: alpha(palette.primary, 0.15), alignItems: 'center', justifyContent: 'center' },
  contactAvatarText: { fontSize: 18, fontWeight: '700', color: palette.primary },
  contactName: { fontSize: 14, fontWeight: '700', color: palette.text },
  contactRole: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  contactEmail: { fontSize: 11, color: palette.primary, marginTop: 2 },
  contactBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: alpha(palette.primary, 0.1), alignItems: 'center', justifyContent: 'center' },
  chartCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  detailCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border, gap: spacing.md },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  detailLabel: { fontSize: 12, color: palette.textDim, width: 100 },
  detailValue: { fontSize: 13, fontWeight: '600', color: palette.text },
  campCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.sm, borderWidth: 1, borderColor: palette.border },
  campName: { fontSize: 14, fontWeight: '700', color: palette.text },
  campBudget: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  campStatus: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  campStatusText: { fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
  campROI: { fontSize: 12, fontWeight: '700', marginTop: 4 },
  creatorCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.sm, borderWidth: 1, borderColor: palette.border },
  creatorAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: alpha(palette.pink, 0.15), alignItems: 'center', justifyContent: 'center' },
  creatorAvatarText: { fontSize: 16, fontWeight: '700', color: palette.pink },
  creatorName: { fontSize: 14, fontWeight: '700', color: palette.text },
  creatorHandle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  creatorEarned: { fontSize: 14, fontWeight: '700', color: palette.mint },
  creatorCamps: { fontSize: 10, color: palette.textDim, marginTop: 2 },
});

/**
 * Gated: this screen renders invented figures. See `lib/features.ts`.
 */
export default function BrandDetailScreen() {
  return (
    <FeatureGate feature="brandDirectory">
      <BrandDetailScreenContent />
    </FeatureGate>
  );
}
