import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

type Activity = { id: string; type: string; action: string; detail: string; time: string; icon: string; color: string; };

const ACTIVITIES: Activity[] = [
  { id: '1', type: 'campaign', action: 'Campaign milestone completed', detail: 'Summer Fitness Challenge — Draft Content Submission approved by Nike India', time: '10 min ago', icon: 'checkmark-circle', color: palette.mint },
  { id: '2', type: 'payment', action: 'Payment received', detail: '₹35,400 from Nike India for milestone #2 · Deposited to HDFC Bank ****4523', time: '25 min ago', icon: 'cash', color: palette.mint },
  { id: '3', type: 'message', action: 'New message', detail: "L'Oréal India sent a campaign brief for Monsoon Skincare Routine", time: '1h ago', icon: 'chatbubble', color: palette.primary },
  { id: '4', type: 'content', action: 'Content submitted for review', detail: 'Instagram Reel for Summer Fitness Challenge — awaiting brand approval', time: '2h ago', icon: 'cloud-upload', color: palette.blue },
  { id: '5', type: 'contract', action: 'Contract signed', detail: 'Both parties signed CTR-2026-0024 for Monsoon Skincare campaign', time: '3h ago', icon: 'document-text', color: palette.amber },
  { id: '6', type: 'analytics', action: 'Follower milestone', detail: 'You crossed 1.24M followers on Instagram 🎉', time: '5h ago', icon: 'people', color: palette.pink },
  { id: '7', type: 'campaign', action: 'Campaign invitation', detail: 'Samsung India invited you to "Galaxy S26 Unboxing" campaign', time: '8h ago', icon: 'mail', color: palette.primary },
  { id: '8', type: 'system', action: 'Security alert', detail: 'New login from MacBook Pro · Mumbai, India — Was this you?', time: '12h ago', icon: 'shield', color: palette.danger },
  { id: '9', type: 'payment', action: 'Invoice sent', detail: "INV-2026-0047 sent to L'Oréal India for ₹1,18,000", time: '1d ago', icon: 'receipt', color: palette.amber },
  { id: '10', type: 'referral', action: 'Referral bonus', detail: 'Earned ₹500 referral bonus — Rahul Tech joined via your link', time: '2d ago', icon: 'gift', color: palette.mint },
];

export default function ActivityTimelineScreen() {
  /**
   * Gated, because every row below is invented.
   *
   * This shipped live rendering fabricated activity — payments of ₹35,400 "from
   * Nike India", a deposit to "HDFC Bank ****4523", briefs from L'Oréal — with
   * no network request behind any of it. Fake money attributed to real
   * companies is the most damaging thing a trust platform can display.
   *
   * There is no endpoint for a cross-deal activity feed, so this cannot be made
   * real by wiring it up. `deal-timeline` already shows the same class of event
   * per deal, built from actual audit rows.
   */
  return (
    <FeatureGate feature="activityFeed">
      <ActivityTimelineBody />
    </FeatureGate>
  );
}

function ActivityTimelineBody() {
  const router = useRouter();

  const groupByDate = () => {
    const today: Activity[] = [];
    const yesterday: Activity[] = [];
    const older: Activity[] = [];
    ACTIVITIES.forEach(a => {
      if (a.time.includes('min') || a.time.includes('h ago')) today.push(a);
      else if (a.time.includes('1d')) yesterday.push(a);
      else older.push(a);
    });
    return [{ label: 'Today', items: today }, { label: 'Yesterday', items: yesterday }, { label: 'Earlier', items: older }].filter(g => g.items.length > 0);
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Activity</Text>
        <TouchableOpacity onPress={() => notReady('Filters')} style={s.backBtn}><Ionicons name="filter-outline" size={18} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {groupByDate().map(group => (
          <View key={group.label}>
            <Text style={s.dateLabel}>{group.label}</Text>
            <View style={{ paddingHorizontal: spacing.lg }}>
              {group.items.map((item, i) => (
                <View key={item.id} style={s.activityRow}>
                  <View style={s.timelineCol}>
                    <View style={[s.timelineDot, { backgroundColor: item.color }]} />
                    {i < group.items.length - 1 && <View style={s.timelineLine} />}
                  </View>
                  <View style={s.activityContent}>
                    <View style={s.activityHeader}>
                      <Ionicons name={item.icon as any} size={14} color={item.color} />
                      <Text style={s.activityAction}>{item.action}</Text>
                      <Text style={s.activityTime}>{item.time}</Text>
                    </View>
                    <Text style={s.activityDetail}>{item.detail}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  dateLabel: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  activityRow: { flexDirection: 'row', gap: spacing.md, minHeight: 60 },
  timelineCol: { alignItems: 'center', width: 16 },
  timelineDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  timelineLine: { width: 2, flex: 1, backgroundColor: palette.border, marginTop: 4 },
  activityContent: { flex: 1, paddingBottom: spacing.lg },
  activityHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  activityAction: { flex: 1, fontSize: 12, fontWeight: '700', color: palette.text },
  activityTime: { fontSize: 9, color: palette.textGhost },
  activityDetail: { fontSize: 11, color: palette.textDim, lineHeight: 17, marginTop: 4 },
});
