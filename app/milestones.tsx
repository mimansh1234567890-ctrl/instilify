import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { moneyShort } from '../lib/money';
import { EmptyState } from '@/components/EmptyState';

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
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getMilestones();
          setMilestones(res.milestones || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load milestones', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  /**
   * Submitting a milestone now submits it.
   *
   * The button confirmed with an Alert and then showed "Submitted · Milestone
   * submitted for review." without calling anything. `POST
   * /milestones/:id/submit` exists, has existed, and `api.submitMilestone`
   * was already written for it — the screen simply never called it.
   *
   * On an escrow product this is the step that starts the brand's review and,
   * after approval, the release. A creator who pressed it and was told it was
   * submitted would have been waiting on a review that had not been asked for,
   * and on money that could not move.
   */
  const [submitting, setSubmitting] = useState<string | null>(null);

  const reload = React.useCallback(async () => {
    try {
      const res = await api.getMilestones();
      setMilestones(res.milestones || []);
    } catch { /* the list stays as it was; the toast below already reported */ }
  }, []);

  const submitMilestone = async (id: string) => {
    setSubmitting(id);
    try {
      await api.submitMilestone(id);
      Toast.show({ type: 'success', text1: 'Submitted', text2: 'The brand has been asked to review it.' });
      await reload();
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Could not submit', text2: e.message });
    } finally {
      setSubmitting(null);
    }
  };

  const confirmSubmit = (id: string) =>
    Alert.alert('Submit for review', 'Send this milestone to the brand for review?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Submit', style: 'default', onPress: () => submitMilestone(id) },
    ]);

  const totalAmount = milestones.reduce((sum, m) => sum + parseInt(m.amount.replace(/[^0-9]/g, '') || '0'), 0);
  const completedAmount = milestones.filter(m => m.status === 'completed').reduce((sum, m) => sum + parseInt(m.amount.replace(/[^0-9]/g, '') || '0'), 0);
  const progress = milestones.length ? (milestones.filter(m => m.status === 'completed').length / milestones.length) * 100 : 0;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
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
              <Text style={[s.campaignStatValue, { color: palette.primary }]}>{milestones.length}</Text>
              <Text style={s.campaignStatLabel}>Milestones</Text>
            </View>
          </View>
        </View>

        {/* Timeline */}
        <View style={s.timeline}>
          {milestones.map((milestone, i) => {
            const cfg = statusConfig[milestone.status] || { color: palette.text, icon: 'ellipse', label: 'Unknown' };
            const isExpanded = expandedId === milestone.id;
            const isLast = i === milestones.length - 1;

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
                <PressableScale scale={false}
                  style={[s.milestoneCard, milestone.status === 'active' && s.milestoneCardActive]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setExpandedId(isExpanded ? null : milestone.id);
                  }}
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
                        <PressableScale
                          onPress={() => confirmSubmit(milestone.id)}
                          disabled={submitting === milestone.id}
                          style={s.submitBtn}>
                          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.submitBtnGrad}>
                            <Text style={s.submitBtnText}>
                              {submitting === milestone.id ? 'Submitting…' : 'Submit for Review'}
                            </Text>
                          </LinearGradient>
                        </PressableScale>
                      )}
                    </View>
                  )}
                </PressableScale>
              </View>
            );
          })}
          {milestones.length === 0 && (
            <EmptyState
              icon="flag-outline"
              title="No Milestones"
              subtitle="Milestones will appear here once campaigns are set up."
            />
          )}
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
  timelineLine: { width: 2, flex: 1, marginVertical: spacing.xs },
  milestoneCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.md, borderWidth: 1, borderColor: palette.border },
  milestoneCardActive: { borderColor: alpha(palette.primary, 0.4) },
  milestoneHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  milestoneTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  milestoneSub: { fontSize: 11, color: palette.textDim, marginTop: 3, maxWidth: '80%' },
  milestoneAmount: { fontSize: 14, fontWeight: '800' },
  milestoneDate: { fontSize: 10, color: palette.textGhost, marginTop: 2 },
  deliverables: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  delTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing.sm },
  delRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  delText: { fontSize: 12, color: palette.textMuted },
  delTextDone: { textDecorationLine: 'line-through', color: palette.textGhost },
  submitBtn: { marginTop: spacing.md, borderRadius: radius.lg, overflow: 'hidden' },
  submitBtnGrad: { paddingVertical: 10, alignItems: 'center', borderRadius: radius.lg },
  submitBtnText: { fontSize: 13, fontWeight: '700', color: palette.onPrimary },
});

export default function MilestonesScreen() {
  return (
          <MilestonesScreenContent />
  );
}
