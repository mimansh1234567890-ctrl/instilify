import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { moneyShort } from '../lib/money';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type Milestone = {
  id: string;
  title: string;
  description: string;
  status: 'completed' | 'active' | 'upcoming' | 'overdue';
  dueDate: string;
  amount: string;
  deliverables: string[];
};

const MILESTONES: Milestone[] = [
  {
    id: '1', title: 'Campaign Brief', description: 'Review and approve campaign brief and content guidelines',
    status: 'completed', dueDate: '2026-07-25', amount: '₹0',
    deliverables: ['Brief document approved', 'Content guidelines shared', 'Brand assets received'],
  },
  {
    id: '2', title: 'Content Creation', description: 'Create first draft of all content deliverables',
    status: 'completed', dueDate: '2026-08-01', amount: '₹15,000',
    deliverables: ['2x Instagram Reels shot', '1x YouTube Short edited', 'Captions drafted'],
  },
  {
    id: '3', title: 'Brand Review', description: 'Submit content for brand approval and feedback',
    status: 'active', dueDate: '2026-08-08', amount: '₹10,000',
    deliverables: ['Content submitted for review', 'Revision notes addressed', 'Final cut approved'],
  },
  {
    id: '4', title: 'Content Publishing', description: 'Publish approved content across platforms',
    status: 'upcoming', dueDate: '2026-08-15', amount: '₹15,000',
    deliverables: ['Reels published on Instagram', 'Short published on YouTube', 'Stories posted'],
  },
  {
    id: '5', title: 'Performance Report', description: 'Submit analytics and campaign performance report',
    status: 'upcoming', dueDate: '2026-08-22', amount: '₹10,000',
    deliverables: ['7-day analytics compiled', 'Engagement report generated', 'ROI calculated'],
  },
];

const statusConfig: Record<string, { color: string; icon: string; label: string }> = {
  completed: { color: palette.mint, icon: 'checkmark-circle', label: 'Completed' },
  active: { color: palette.primary, icon: 'radio-button-on', label: 'In Progress' },
  upcoming: { color: palette.textDim, icon: 'ellipse-outline', label: 'Upcoming' },
  overdue: { color: palette.danger, icon: 'alert-circle', label: 'Overdue' },
};

function MilestonesScreenContent() {
  const router = useRouter();
  const { campaign } = useLocalSearchParams<{ campaign: string }>();
  const [expandedId, setExpandedId] = useState<string | null>('3');

  const totalAmount = MILESTONES.reduce((sum, m) => sum + parseInt(m.amount.replace(/[^0-9]/g, '') || '0'), 0);
  const completedAmount = MILESTONES.filter(m => m.status === 'completed').reduce((sum, m) => sum + parseInt(m.amount.replace(/[^0-9]/g, '') || '0'), 0);
  const progress = (MILESTONES.filter(m => m.status === 'completed').length / MILESTONES.length) * 100;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Milestones</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Campaign Header */}
        <View style={s.campaignCard}>
          <Text style={s.campaignName}>{campaign || 'Summer Fashion Campaign'}</Text>
          <View style={s.progressWrap}>
            <View style={s.progressBar}>
              <View style={[s.progressFill, { width: `${progress}%` }]} />
            </View>
            <Text style={s.progressText}>{Math.round(progress)}%</Text>
          </View>
          <View style={s.campaignStats}>
            <View style={s.campaignStat}>
              <Text style={[s.campaignStatValue, { color: palette.mint }]}>{moneyShort(completedAmount)}</Text>
              <Text style={s.campaignStatLabel}>Released</Text>
            </View>
            <View style={s.campaignStat}>
              <Text style={[s.campaignStatValue, { color: palette.amber }]}>{moneyShort(totalAmount)}</Text>
              <Text style={s.campaignStatLabel}>Total</Text>
            </View>
            <View style={s.campaignStat}>
              <Text style={[s.campaignStatValue, { color: palette.primary }]}>{MILESTONES.length}</Text>
              <Text style={s.campaignStatLabel}>Milestones</Text>
            </View>
          </View>
        </View>

        {/* Timeline */}
        <View style={s.timeline}>
          {MILESTONES.map((milestone, i) => {
            const cfg = statusConfig[milestone.status];
            const isExpanded = expandedId === milestone.id;
            const isLast = i === MILESTONES.length - 1;

            return (
              <View key={milestone.id} style={s.timelineItem}>
                {/* Line */}
                <View style={s.timelineLeft}>
                  <View style={[s.timelineDot, { backgroundColor: alpha(cfg.color, 0.2), borderColor: cfg.color }]}>
                    <Ionicons name={cfg.icon as any} size={14} color={cfg.color} />
                  </View>
                  {!isLast && <View style={[s.timelineLine, { backgroundColor: milestone.status === 'completed' ? palette.mint : palette.border }]} />}
                </View>

                {/* Card */}
                <TouchableOpacity
                  style={[s.milestoneCard, milestone.status === 'active' && s.milestoneCardActive]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setExpandedId(isExpanded ? null : milestone.id);
                  }}
                  activeOpacity={0.7}
                >
                  <View style={s.milestoneHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.milestoneTitle}>{milestone.title}</Text>
                      <Text style={s.milestoneSub}>{milestone.description}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[s.milestoneAmount, { color: cfg.color }]}>{milestone.amount}</Text>
                      <Text style={s.milestoneDate}>Due {milestone.dueDate}</Text>
                    </View>
                  </View>

                  {isExpanded && (
                    <View style={s.deliverables}>
                      <Text style={s.delTitle}>Deliverables</Text>
                      {milestone.deliverables.map((d, j) => (
                        <View key={j} style={s.delRow}>
                          <Ionicons
                            name={milestone.status === 'completed' ? 'checkmark-circle' : 'ellipse-outline'}
                            size={14}
                            color={milestone.status === 'completed' ? palette.mint : palette.textGhost}
                          />
                          <Text style={[s.delText, milestone.status === 'completed' && s.delTextDone]}>{d}</Text>
                        </View>
                      ))}
                      {milestone.status === 'active' && (
                        <TouchableOpacity onPress={() => notReady('Submit for Review')} style={s.submitBtn}>
                          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.submitBtnGrad}>
                            <Text style={s.submitBtnText}>Submit for Review</Text>
                          </LinearGradient>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  campaignCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, padding: spacing.xl, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.xl },
  campaignName: { fontSize: 18, fontWeight: '800', color: palette.text },
  progressWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg },
  progressBar: { flex: 1, height: 8, backgroundColor: palette.surfaceHigh, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: palette.mint },
  progressText: { fontSize: 13, fontWeight: '700', color: palette.mint },
  campaignStats: { flexDirection: 'row', marginTop: spacing.lg },
  campaignStat: { flex: 1, alignItems: 'center' },
  campaignStatValue: { fontSize: 16, fontWeight: '800' },
  campaignStatLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  timeline: { paddingHorizontal: spacing.lg },
  timelineItem: { flexDirection: 'row', gap: spacing.md },
  timelineLeft: { alignItems: 'center', width: 30 },
  timelineDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  timelineLine: { width: 2, flex: 1, marginVertical: 4 },
  milestoneCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.md, borderWidth: 1, borderColor: palette.border },
  milestoneCardActive: { borderColor: alpha(palette.primary, 0.4) },
  milestoneHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  milestoneTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  milestoneSub: { fontSize: 11, color: palette.textDim, marginTop: 3, maxWidth: '80%' },
  milestoneAmount: { fontSize: 14, fontWeight: '800' },
  milestoneDate: { fontSize: 10, color: palette.textGhost, marginTop: 2 },
  deliverables: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  delTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing.sm },
  delRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  delText: { fontSize: 12, color: palette.textMuted },
  delTextDone: { textDecorationLine: 'line-through', color: palette.textGhost },
  submitBtn: { marginTop: spacing.md, borderRadius: radius.lg, overflow: 'hidden' },
  submitBtnGrad: { paddingVertical: 10, alignItems: 'center', borderRadius: radius.lg },
  submitBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },
});

/**
 * Gated: this screen renders invented figures. See `lib/features.ts`.
 */
export default function MilestonesScreen() {
  return (
    <FeatureGate feature="mockMilestones">
      <MilestonesScreenContent />
    </FeatureGate>
  );
}
