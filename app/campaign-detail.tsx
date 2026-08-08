import React, { useState } from 'react';
import {
  ActivityIndicator, View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { api } from '@/lib/api';
import { money } from '@/lib/money';
import { useRole } from '@/lib/useRole';
import { showToast } from '@/components/Toast';
import * as Haptics from 'expo-haptics';

const { width } = Dimensions.get('window');

type Milestone = {
  id: string;
  title: string;
  status: 'PENDING' | 'IN_PROGRESS' | 'SUBMITTED' | 'APPROVED';
  amount: number;
  dueDate: string;
};

const MOCK_MILESTONES: Milestone[] = [
  { id: '1', title: 'Content Brief Approval', status: 'APPROVED', amount: 5000, dueDate: '2026-07-10' },
  { id: '2', title: 'Draft Submission', status: 'APPROVED', amount: 3000, dueDate: '2026-07-20' },
  { id: '3', title: 'Final Content Delivery', status: 'IN_PROGRESS', amount: 4000, dueDate: '2026-08-01' },
  { id: '4', title: 'Performance Report', status: 'PENDING', amount: 3000, dueDate: '2026-08-15' },
];

const milestoneStatusConfig: Record<string, { color: string; icon: string }> = {
  PENDING: { color: palette.textDim, icon: 'time-outline' },
  IN_PROGRESS: { color: palette.amber, icon: 'hourglass-outline' },
  SUBMITTED: { color: palette.blue, icon: 'cloud-upload-outline' },
  APPROVED: { color: palette.mint, icon: 'checkmark-circle' },
};

type Creator = {
  id: string;
  name: string;
  handle: string;
  status: 'APPLIED' | 'ACCEPTED' | 'REJECTED';
  followers: string;
  engagement: string;
};

const MOCK_CREATORS: Creator[] = [
  { id: '1', name: 'Priya Sharma', handle: '@priya_creates', status: 'ACCEPTED', followers: '1.2M', engagement: '4.8%' },
  { id: '2', name: 'Rahul Tech', handle: '@tech_rahul', status: 'ACCEPTED', followers: '890K', engagement: '5.2%' },
  { id: '3', name: 'Aisha Beauty', handle: '@beauty_aisha', status: 'APPLIED', followers: '650K', engagement: '6.1%' },
];

export default function CampaignDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const [activeTab, setActiveTab] = useState<'overview' | 'milestones' | 'creators'>('overview');
  const { canRunCampaigns } = useRole();
  const [releasingId, setReleasingId] = useState<string | null>(null);

  const release = async (m: Milestone) => {
    setReleasingId(m.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      // The server verifies the caller funded this escrow and that the payee
      // matches the creator fixed at funding time.
      await api.releaseEscrow(m.id, '', m.amount);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Escrow released', `${money(m.amount)} is on its way to the creator`);
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'Could not release', err instanceof Error ? err.message : 'Try again in a moment.');
    } finally {
      setReleasingId(null);
    }
  };

  const campaign = {
    title: 'Summer Fashion Campaign',
    brand: 'Nike India',
    status: 'ACTIVE',
    budget: 15000,
    spent: 8000,
    startDate: '2026-07-01',
    endDate: '2026-08-31',
    niche: 'Fashion',
    platforms: ['Instagram', 'YouTube'],
    description: 'Seeking fashion creators to showcase our Summer 2026 collection. Looking for authentic, lifestyle-focused content that resonates with Gen Z and Millennial audiences.',
    brief: 'Create 3 Instagram Reels + 1 YouTube Short featuring Nike Summer Collection. Include product tags and campaign hashtag #NikeSummer26.',
  };

  const progress = (campaign.spent / campaign.budget) * 100;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle} numberOfLines={1}>Campaign</Text>
        <TouchableOpacity onPress={() => notReady('More options')} style={s.moreBtn}>
          <Ionicons name="ellipsis-horizontal" size={20} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Hero Card */}
        <View style={s.heroCard}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.heroGrad}>
            <View style={s.heroContent}>
              <View style={s.statusBadge}>
                <View style={s.statusDot} />
                <Text style={s.statusText}>{campaign.status}</Text>
              </View>
              <Text style={s.heroTitle}>{campaign.title}</Text>
              <Text style={s.heroBrand}>{campaign.brand}</Text>

              <View style={s.heroStats}>
                <View style={s.heroStat}>
                  <Text style={s.heroStatValue}>${(campaign.budget / 1000).toFixed(0)}K</Text>
                  <Text style={s.heroStatLabel}>Budget</Text>
                </View>
                <View style={s.heroStatDivider} />
                <View style={s.heroStat}>
                  <Text style={s.heroStatValue}>{MOCK_CREATORS.filter(c => c.status === 'ACCEPTED').length}</Text>
                  <Text style={s.heroStatLabel}>Creators</Text>
                </View>
                <View style={s.heroStatDivider} />
                <View style={s.heroStat}>
                  <Text style={s.heroStatValue}>{MOCK_MILESTONES.filter(m => m.status === 'APPROVED').length}/{MOCK_MILESTONES.length}</Text>
                  <Text style={s.heroStatLabel}>Milestones</Text>
                </View>
              </View>
            </View>
          </LinearGradient>
        </View>

        {/* Budget Progress */}
        <View style={s.budgetCard}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={s.budgetLabel}>Budget Utilized</Text>
            <Text style={s.budgetPercent}>{Math.round(progress)}%</Text>
          </View>
          <View style={s.progressBar}>
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={[s.progressFill, { width: `${progress}%` as any }]} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={s.budgetSub}>${campaign.spent.toLocaleString()} spent</Text>
            <Text style={s.budgetSub}>${campaign.budget.toLocaleString()} total</Text>
          </View>
        </View>

        {/* Tabs */}
        <View style={s.tabRow}>
          {(['overview', 'milestones', 'creators'] as const).map(tab => (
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

        {/* Tab Content */}
        {activeTab === 'overview' && (
          <View style={s.tabContent}>
            <Text style={s.sectionLabel}>Description</Text>
            <Text style={s.description}>{campaign.description}</Text>

            <Text style={s.sectionLabel}>Brief</Text>
            <View style={s.briefCard}>
              <Ionicons name="document-text" size={16} color={palette.primary} />
              <Text style={s.briefText}>{campaign.brief}</Text>
            </View>

            <Text style={s.sectionLabel}>Details</Text>
            <View style={s.detailGrid}>
              {[
                { icon: 'calendar-outline', label: 'Duration', value: `${campaign.startDate} → ${campaign.endDate}` },
                { icon: 'pricetag-outline', label: 'Niche', value: campaign.niche },
                { icon: 'logo-instagram', label: 'Platforms', value: campaign.platforms.join(', ') },
              ].map((d, i) => (
                <View key={i} style={s.detailRow}>
                  <Ionicons name={d.icon as any} size={16} color={palette.textDim} />
                  <Text style={s.detailLabel}>{d.label}</Text>
                  <Text style={s.detailValue}>{d.value}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {activeTab === 'milestones' && (
          <View style={s.tabContent}>
            {MOCK_MILESTONES.map((m, i) => {
              const mConfig = milestoneStatusConfig[m.status];
              return (
                <View key={m.id} style={s.milestoneRow}>
                  <View style={s.timelineCol}>
                    <View style={[s.timelineDot, { backgroundColor: mConfig.color }]}>
                      <Ionicons name={mConfig.icon as any} size={12} color="#fff" />
                    </View>
                    {i < MOCK_MILESTONES.length - 1 && <View style={s.timelineLine} />}
                  </View>
                  <View style={s.milestoneContent}>
                    <Text style={s.milestoneTitle}>{m.title}</Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                      <Text style={s.milestoneMeta}>Due: {m.dueDate}</Text>
                      <Text style={[s.milestoneAmount, { color: mConfig.color }]}>{money(m.amount)}</Text>
                    </View>

                    {/* Releasing escrow is the brand's decision and the step
                        that actually pays the creator. It was missing entirely. */}
                    {canRunCampaigns && m.status === 'SUBMITTED' && (
                      <TouchableOpacity
                        onPress={() => release(m)}
                        disabled={releasingId === m.id}
                        activeOpacity={0.85}
                        style={s.releaseBtn}>
                        {releasingId === m.id ? (
                          <ActivityIndicator size="small" color={palette.mint} />
                        ) : (
                          <>
                            <Ionicons name="lock-open-outline" size={14} color={palette.mint} />
                            <Text style={s.releaseText}>Approve &amp; release {money(m.amount)}</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {activeTab === 'creators' && (
          <View style={s.tabContent}>
            {MOCK_CREATORS.map(creator => (
              <TouchableOpacity onPress={() => notReady('Creator profile')} key={creator.id} activeOpacity={0.7} style={s.creatorRow}>
                <View style={s.creatorAvatar}>
                  <Text style={s.creatorAvatarText}>{creator.name[0]}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.creatorName}>{creator.name}</Text>
                  <Text style={s.creatorHandle}>{creator.handle} · {creator.followers} · {creator.engagement}</Text>
                </View>
                <View style={[s.creatorBadge, {
                  backgroundColor: creator.status === 'ACCEPTED' ? alpha(palette.mint, 0.12) :
                    creator.status === 'APPLIED' ? alpha(palette.amber, 0.12) : alpha(palette.danger, 0.12),
                }]}>
                  <Text style={[s.creatorBadgeText, {
                    color: creator.status === 'ACCEPTED' ? palette.mint :
                      creator.status === 'APPLIED' ? palette.amber : palette.danger,
                  }]}>{creator.status}</Text>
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
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  moreBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  heroCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  heroGrad: { padding: spacing.xl },
  heroContent: {},
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: radius.pill,
    paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start', marginBottom: spacing.md,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.mint },
  statusText: { fontSize: 11, fontWeight: '700', color: '#fff' },
  heroTitle: { fontSize: 22, fontWeight: '800', color: '#fff', marginBottom: 4 },
  heroBrand: { fontSize: 14, color: 'rgba(255,255,255,0.7)' },
  heroStats: { flexDirection: 'row', marginTop: spacing.xl, gap: spacing.lg },
  heroStat: { flex: 1, alignItems: 'center' },
  heroStatValue: { fontSize: 20, fontWeight: '800', color: '#fff' },
  heroStatLabel: { fontSize: 11, color: 'rgba(255,255,255,0.6)', marginTop: 2 },
  heroStatDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.15)' },
  budgetCard: {
    marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  budgetLabel: { fontSize: 13, fontWeight: '600', color: palette.textMuted },
  budgetPercent: { fontSize: 13, fontWeight: '700', color: palette.mint },
  progressBar: {
    height: 6, backgroundColor: palette.surfaceHigh,
    borderRadius: 3, marginVertical: spacing.sm, overflow: 'hidden',
  },
  progressFill: { height: 6, borderRadius: 3 },
  budgetSub: { fontSize: 11, color: palette.textDim },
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
  sectionLabel: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: spacing.sm, marginTop: spacing.lg,
  },
  description: { fontSize: 14, color: palette.textMuted, lineHeight: 22 },
  briefCard: {
    flexDirection: 'row', gap: spacing.sm, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border,
  },
  briefText: { flex: 1, fontSize: 13, color: palette.textMuted, lineHeight: 20 },
  detailGrid: {
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    borderWidth: 1, borderColor: palette.border, overflow: 'hidden',
  },
  detailRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.lg, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: palette.border,
  },
  detailLabel: { fontSize: 12, color: palette.textDim, width: 70 },
  detailValue: { flex: 1, fontSize: 13, color: palette.text, fontWeight: '500' },
  milestoneRow: { flexDirection: 'row', marginBottom: 0 },
  timelineCol: { width: 30, alignItems: 'center' },
  timelineDot: {
    width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
  },
  timelineLine: { width: 2, flex: 1, backgroundColor: palette.border, marginVertical: 4 },
  milestoneContent: {
    flex: 1, marginLeft: spacing.sm, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  milestoneTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  milestoneMeta: { fontSize: 11, color: palette.textDim },
  milestoneAmount: { fontSize: 13, fontWeight: '700' },
  releaseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: alpha(palette.mint, 0.1),
    borderWidth: 1,
    borderColor: alpha(palette.mint, 0.22),
    minHeight: 38,
  },
  releaseText: { color: palette.mint, fontSize: 12.5, fontWeight: '700' },
  creatorRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  creatorAvatar: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: alpha(palette.primary, 0.2), alignItems: 'center', justifyContent: 'center',
  },
  creatorAvatarText: { fontSize: 16, fontWeight: '700', color: palette.primary },
  creatorName: { fontSize: 14, fontWeight: '700', color: palette.text },
  creatorHandle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  creatorBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  creatorBadgeText: { fontSize: 10, fontWeight: '700' },
});
