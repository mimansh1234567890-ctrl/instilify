import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

function FollowUpQueueScreenContent() {
  const router = useRouter();
  const [completed, setCompleted] = useState<string[]>([]);
  const [snoozed, setSnoozed] = useState<string[]>([]);
  const [followUps, setFollowUps] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getFollowUps();
          setFollowUps(res.followUps || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load follow ups', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const handleComplete = (id: string, action?: string) => {
    if (completed.includes(id)) {
      setCompleted(completed.filter(i => i !== id));
    } else {
      setCompleted([...completed, id]);
      if (action) {
        showToast('success', 'Follow-up Sent', `Sent via ${action}`);
      }
    }
  };

  const handleSnooze = (id: string) => {
    setSnoozed([...snoozed, id]);
    showToast('info', 'Snoozed', 'Follow-up snoozed for later');
  };

  const priorityColors = { high: palette.danger, medium: palette.amber, low: palette.mint };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Follow-up Queue</Text>
        <PressableScale
          onPress={() => {
            const allIds = followUps.map(f => f.id);
            if (completed.length === allIds.length) {
              setCompleted([]);
              showToast('info', 'Reset', 'All follow-ups reset.');
            } else {
              setCompleted(allIds);
              showToast('success', 'All Done', 'All follow-ups marked as complete.');
            }
          }}
          style={s.backBtn}
        >
          <Ionicons name="checkmark-done" size={20} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Header Stats */}
        <View style={s.statsHeader}>
          <Text style={s.statsText}>You have <Text style={{ color: palette.primary, fontWeight: '800' }}>{followUps.length - completed.length}</Text> pending follow-ups</Text>
          <View style={s.progressBarBg}>
            <View style={[s.progressBarFill, { width: `${(completed.length / Math.max(1, followUps.length)) * 100}%` }]} />
          </View>
        </View>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {followUps.filter(t => !snoozed.includes(t.id)).map(task => {
            const isDone = completed.includes(task.id);
            return (
              <View key={task.id} style={[s.taskCard, isDone && s.taskCardDone]}>
                <PressableScale onPress={() => handleComplete(task.id)} style={[s.checkbox, isDone && s.checkboxDone]}>
                  {isDone && <Ionicons name="checkmark" size={14} color="#fff" />}
                </PressableScale>
                <View style={{ flex: 1, opacity: isDone ? 0.5 : 1 }}>
                  <View style={s.taskHeader}>
                    <Text style={s.brandName}>{task.brand} <Text style={s.contactName}>({task.contact})</Text></Text>
                    <View style={[s.priorityBadge, { backgroundColor: alpha(priorityColors[task.priority as keyof typeof priorityColors] || palette.textDim, 0.1) }]}>
                      <Text style={[s.priorityText, { color: priorityColors[task.priority as keyof typeof priorityColors] || palette.textDim }]}>{task.due}</Text>
                    </View>
                  </View>
                  <Text style={s.contextText}>{task.context}</Text>
                  
                  {!isDone && (
                    <View style={s.actionRow}>
                      <PressableScale onPress={() => handleComplete(task.id, 'Email')} style={s.actionBtn}>
                        <Ionicons name="mail" size={12} color={palette.primary} />
                        <Text style={s.actionText}>Email Template</Text>
                      </PressableScale>
                      <PressableScale onPress={() => handleComplete(task.id, 'WhatsApp')} style={s.actionBtn}>
                        <Ionicons name="logo-whatsapp" size={12} color={palette.mint} />
                        <Text style={[s.actionText, { color: palette.mint }]}>WhatsApp</Text>
                      </PressableScale>
                      <PressableScale onPress={() => handleSnooze(task.id)} style={s.actionBtn}>
                        <Ionicons name="time" size={12} color={palette.textDim} />
                        <Text style={[s.actionText, { color: palette.textDim }]}>Snooze</Text>
                      </PressableScale>
                    </View>
                  )}
                </View>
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
  statsHeader: { paddingHorizontal: spacing.lg, marginBottom: spacing.xl },
  statsText: { fontSize: 16, fontWeight: '600', color: palette.text, marginBottom: spacing.sm },
  progressBarBg: { height: 6, backgroundColor: palette.surfaceRaised, borderRadius: 3, overflow: 'hidden' },
  progressBarFill: { height: '100%', backgroundColor: palette.primary, borderRadius: 3 },
  taskCard: { flexDirection: 'row', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  taskCardDone: { backgroundColor: palette.bg, borderColor: 'transparent' },
  checkbox: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: palette.textDim, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  checkboxDone: { backgroundColor: palette.primary, borderColor: palette.primary },
  taskHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: spacing.xs },
  brandName: { fontSize: 14, fontWeight: '700', color: palette.text },
  contactName: { fontSize: 12, fontWeight: '400', color: palette.textDim },
  priorityBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.sm },
  priorityText: { fontSize: 9, fontWeight: '700' },
  contextText: { fontSize: 12, color: palette.textDim, lineHeight: 18 },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: palette.surfaceHigh, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.sm },
  actionText: { fontSize: 10, fontWeight: '600', color: palette.primary },
});

export default function FollowUpQueueScreen() {
  return (
          <FollowUpQueueScreenContent />
  );
}
