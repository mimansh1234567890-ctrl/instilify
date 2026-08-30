import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { overdueLabel } from '@/lib/dates';
import { ScreenTitle } from '@/components/ScreenTitle';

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
          /* The server returns { overdueTasks, staleContacts }. This read
             `res.followUps`, a key that has never existed in the response, so
             the queue rendered empty no matter how much was overdue. */
          setFollowUps(res.overdueTasks || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load follow ups', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const [completing, setCompleting] = useState<string | null>(null);

  /*
   * Completing a follow-up was a local array and a toast reading "Follow-up
   * Sent — Sent via WhatsApp". Nothing was sent and nothing was stored: the
   * row came back on the next visit and the queue never got shorter.
   *
   * `PATCH /crm/activities/:id/complete` has been there the whole time, scoped
   * to the owner, writing `completed` and `completedAt`. Completing is one-way
   * on the server, so a second tap no longer silently un-completes a row that
   * stays completed in the database.
   */
  const handleComplete = async (id: string) => {
    if (completed.includes(id) || completing) return;
    setCompleting(id);
    try {
      await api.request(`/crm/activities/${id}/complete`, { method: 'PATCH' });
      setCompleted((prev) => [...prev, id]);
      showToast('success', 'Marked done', 'This follow-up is closed.');
    } catch (err) {
      showToast('error', 'Could not mark it done',
        err instanceof Error ? err.message : 'It is still open. Try again.');
    } finally {
      setCompleting(null);
    }
  };

  /*
   * "All Done" set every id locally and claimed they were complete. There is
   * no bulk route, so this walks them and reports the number the server
   * actually accepted — a partial failure reads as a partial result.
   */
  const completeAll = async () => {
    const pending = followUps.map((f) => f.id).filter((id) => !completed.includes(id));
    if (!pending.length || completing) return;
    setCompleting('all');
    const done: string[] = [];
    for (const id of pending) {
      try {
        await api.request(`/crm/activities/${id}/complete`, { method: 'PATCH' });
        done.push(id);
      } catch {
        // Counted by omission in the message below.
      }
    }
    setCompleted((prev) => [...prev, ...done]);
    setCompleting(null);
    if (done.length === pending.length) {
      showToast('success', 'All done', `${done.length} follow-up${done.length === 1 ? '' : 's'} closed.`);
    } else {
      showToast('error', 'Some are still open',
        `${done.length} of ${pending.length} closed. Try the rest again.`);
    }
  };

  /*
   * These two opened nothing. They called the completion handler with a label
   * and the toast announced "Sent via Email" — a claim of delivery through a
   * channel the app had never touched. They now open the channel with the
   * contact's own address, and completing the task stays the separate act it
   * is. A contact with nothing to reach them on says so.
   */
  const openChannel = async (task: any, channel: 'email' | 'whatsapp') => {
    const contact = task?.contact;
    const target = channel === 'email' ? contact?.email : contact?.phone;
    if (!target) {
      showToast('info', `No ${channel === 'email' ? 'email address' : 'phone number'} on file`,
        `${contact?.name || 'This contact'} has none saved, so there is nothing to open.`);
      return;
    }
    const url = channel === 'email'
      ? `mailto:${target}?subject=${encodeURIComponent(task.title || 'Following up')}`
      : `https://wa.me/${String(target).replace(/\D/g, '')}`;
    const ok = await Linking.canOpenURL(url).catch(() => false);
    if (!ok) {
      showToast('error', 'Nothing here can open that',
        channel === 'email' ? 'No mail app is set up on this device.' : 'WhatsApp is not available here.');
      return;
    }
    await Linking.openURL(url);
  };

  /*
   * Snoozing has no server behind it — the CRM exposes contacts, deals,
   * activities, tags, follow-ups and templates, and nothing that defers one.
   * It hides the row while you are on this screen, and now says so.
   */
  const handleSnooze = (id: string) => {
    setSnoozed([...snoozed, id]);
    showToast('info', 'Hidden for now', 'It comes back next time you open this queue.');
  };

  /*
   * Urgency read off the due date rather than a `priority` field that does
   * not exist on the record. The words carry the actual number of days, so
   * the colour is a reading aid and never the claim.
   */
  const lateness = (task: any) => {
    const label = overdueLabel(task.dueDate);
    const m = /^(\d+) days? late$/.exec(label);
    const n = m ? Number(m[1]) : 0;
    if (n >= 7) return { label, colour: palette.danger };
    if (n >= 1) return { label, colour: palette.amber };
    return { label, colour: palette.textDim };
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Follow-up Queue</ScreenTitle>
        <PressableScale
          onPress={completeAll}
          style={s.backBtn}
         accessibilityLabel="Complete every follow-up">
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
                <PressableScale onPress={() => handleComplete(task.id)} style={[s.checkbox, isDone && s.checkboxDone]} accessibilityLabel="Complete this follow-up">
                  {isDone && <Ionicons name="checkmark" size={14} color="#fff" />}
                </PressableScale>
                <View style={{ flex: 1, opacity: isDone ? 0.5 : 1 }}>
                  {/*
                    * This card was written against a shape the API has never sent:
                    * `task.brand`, `task.priority`, `task.due` and `task.context` are not
                    * fields on a CrmActivity, and `task.contact` is an object. Rendering it
                    * crashed the screen with "Objects are not valid as a React child" —
                    * invisible until now only because the list was always empty.
                    */}
                  <View style={s.taskHeader}>
                    <Text style={s.brandName} numberOfLines={1}>
                      {task.title}
                      {!!task.contact?.name && <Text style={s.contactName}> · {task.contact.name}</Text>}
                    </Text>
                    <View style={[s.priorityBadge, { backgroundColor: alpha(lateness(task).colour, 0.1) }]}>
                      <Text style={[s.priorityText, { color: lateness(task).colour }]}>{lateness(task).label}</Text>
                    </View>
                  </View>
                  <Text style={s.contextText}>
                    {task.description || task.deal?.title || `${task.type} follow-up`}
                  </Text>
                  
                  {!isDone && (
                    <View style={s.actionRow}>
                      <PressableScale onPress={() => openChannel(task, 'email')} style={s.actionBtn}>
                        <Ionicons name="mail" size={12} color={palette.primary} />
                        <Text style={s.actionText}>Email Template</Text>
                      </PressableScale>
                      <PressableScale onPress={() => openChannel(task, 'whatsapp')} style={s.actionBtn}>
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
