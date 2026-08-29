import React, { useState, useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

function ContentSchedulerScreenContent() {
  const router = useRouter();
  const [schedule, setSchedule] = useState<any[]>([]);
  const [days, setDays] = useState<any[]>([
    { date: '10', day: 'Mon', active: false },
    { date: '11', day: 'Tue', active: false },
    { date: '12', day: 'Wed', active: true },
    { date: '13', day: 'Thu', active: false },
    { date: '14', day: 'Fri', active: false },
    { date: '15', day: 'Sat', active: false },
    { date: '16', day: 'Sun', active: false },
  ]);
  const [loading, setLoading] = useState(true);

  // Scheduling Form State
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ title: '', platform: 'instagram', type: 'Reel', time: '10:00 AM', brand: '' });

  const activeDate = days.find(d => d.active)?.date || '12';
  const activeDayName = days.find(d => d.active)?.day || 'Wed';

  const handleSave = () => {
    if (!form.title) return showToast('error', 'Error', 'Title required');
    const newItem = {
      ...form,
      status: 'scheduled',
      dateStr: activeDate // bind it to the currently active date in the strip
    };
    setSchedule([newItem, ...schedule]);
    setShowModal(false);
    setForm({ title: '', platform: 'instagram', type: 'Reel', time: '10:00 AM', brand: '' });
    showToast('success', 'Scheduled', 'Post added to calendar');
  };

  const selectDay = (index: number) => {
    setDays(days.map((d, i) => ({ ...d, active: i === index })));
  };

  const filteredSchedule = schedule.filter(s => s.dateStr === activeDate || (!s.dateStr && activeDate === '12'));

  useFocusEffect(
    useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getContentSchedule();
          if (schedule.length === 0) {
            setSchedule(res.scheduled ?? res.schedule ?? []);
          }
          if (res.days) {
            setDays(res.days);
          }
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load schedule', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Scheduler</Text>
        <PressableScale onPress={() => setShowModal(true)} style={s.backBtn}><Ionicons name="add" size={22} color={palette.text} /></PressableScale>
      </View>

      {/* Calendar Strip */}
      <View style={s.calendarStrip}>
        {days.map((d, i) => (
          <PressableScale onPress={() => selectDay(i)} key={i} style={[s.dayBox, d.active && s.dayBoxActive]}>
            <Text style={[s.dayName, d.active && s.dayTextActive]}>{d.day}</Text>
            <Text style={[s.dayDate, d.active && s.dayTextActive]}>{d.date}</Text>
          </PressableScale>
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <Text style={s.dateHeading}>{activeDayName}, August {activeDate}</Text>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
        {!loading && filteredSchedule.length === 0 && (
          <View style={s.notConnected}>
            <Ionicons name="calendar-outline" size={36} color={palette.textGhost} />
            <Text style={s.notConnectedTitle}>No posts scheduled</Text>
            <Text style={s.notConnectedText}>Tap the + button to schedule a post for this day.</Text>
          </View>
        )}
          {filteredSchedule.map((item: any, i: number) => (
            <View key={i} style={s.scheduleCard}>
              <View style={s.timeCol}>
                <Text style={s.timeText}>{item.time.split(' ')[0]}</Text>
                <Text style={s.amPm}>{item.time.split(' ')[1]}</Text>
              </View>
              <View style={s.cardDivider} />
              <View style={s.contentCol}>
                <View style={s.contentHeader}>
                  <Ionicons name={`logo-${item.platform}` as any} size={14} color={palette.text} />
                  <Text style={s.contentType}>{item.type.toUpperCase()}</Text>
                  <View style={[s.statusBadge, { backgroundColor: item.status === 'scheduled' ? alpha(palette.mint, 0.1) : alpha(palette.amber, 0.1) }]}>
                    <Text style={[s.statusText, { color: item.status === 'scheduled' ? palette.mint : palette.amber }]}>{item.status}</Text>
                  </View>
                </View>
                <Text style={s.contentTitle}>{item.title}</Text>
                {!!item.brand && (
                  <View style={s.brandTag}>
                    <Ionicons name="briefcase-outline" size={10} color={palette.textDim} />
                    <Text style={s.brandText}>{item.brand}</Text>
                  </View>
                )}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Scheduler Modal */}
      <Modal visible={showModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Schedule Post</Text>
              <PressableScale onPress={() => setShowModal(false)}><Ionicons name="close" size={24} color={palette.text} /></PressableScale>
            </View>
            <View style={{ gap: spacing.md }}>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Post Title/Description</Text>
                <TextInput style={s.input} value={form.title} onChangeText={t => setForm({...form, title: t})} placeholder="e.g. Q4 Launch Reel" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Platform</Text>
                <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                  {['instagram', 'youtube', 'tiktok'].map(plat => (
                    <PressableScale key={plat} onPress={() => setForm({...form, platform: plat})} style={[s.filterChip, form.platform === plat && s.filterChipActive]}>
                      <Ionicons name={`logo-${plat}` as any} size={14} color={form.platform === plat ? palette.primary : palette.textDim} />
                      <Text style={[s.filterText, form.platform === plat && s.filterTextActive]}>{plat}</Text>
                    </PressableScale>
                  ))}
                </View>
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Time</Text>
                <TextInput style={s.input} value={form.time} onChangeText={t => setForm({...form, time: t})} placeholder="10:00 AM" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Brand (Optional)</Text>
                <TextInput style={s.input} value={form.brand} onChangeText={t => setForm({...form, brand: t})} placeholder="e.g. Nike" placeholderTextColor={palette.textGhost} />
              </View>
            </View>
            <View style={s.modalFooter}>
              <PressableScale style={s.saveBtn} onPress={handleSave}>
                <Text style={s.saveBtnText}>Schedule for Aug {activeDate}</Text>
              </PressableScale>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  notConnected: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl },
  notConnectedTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  notConnectedText: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 19 },

  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  calendarStrip: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  dayBox: { alignItems: 'center', paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.lg },
  dayBoxActive: { backgroundColor: palette.primary },
  dayName: { fontSize: 11, color: palette.textDim, marginBottom: spacing.xs },
  dayDate: { fontSize: 16, fontWeight: '700', color: palette.text },
  dayTextActive: { color: '#fff' },
  dateHeading: { fontSize: 16, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginVertical: spacing.lg },
  scheduleCard: { flexDirection: 'row', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  timeCol: { width: 50, alignItems: 'center', justifyContent: 'center' },
  timeText: { fontSize: 16, fontWeight: '800', color: palette.text },
  amPm: { fontSize: 10, color: palette.textDim, marginTop: 2, fontWeight: '700' },
  cardDivider: { width: 1, backgroundColor: palette.border, marginHorizontal: spacing.md },
  contentCol: { flex: 1 },
  contentHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  contentType: { fontSize: 10, color: palette.textGhost, marginLeft: 6, fontWeight: '700', flex: 1 },
  statusBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.sm },
  statusText: { fontSize: 9, fontWeight: '800', textTransform: 'uppercase' },
  contentTitle: { fontSize: 15, fontWeight: '700', color: palette.text, marginBottom: spacing.sm },
  brandTag: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', backgroundColor: palette.surfaceHigh, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm },
  brandText: { fontSize: 10, color: palette.textDim, fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: palette.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  modalTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  inputGroup: { gap: spacing.xs },
  inputLabel: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase' },
  input: { backgroundColor: palette.surfaceRaised, borderRadius: radius.md, padding: spacing.md, color: palette.text, borderWidth: 1, borderColor: palette.border },
  modalFooter: { marginTop: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  saveBtn: { backgroundColor: palette.primary, padding: spacing.md, borderRadius: radius.md, alignItems: 'center' },
  saveBtnText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
  filterChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim, textTransform: 'capitalize' },
  filterTextActive: { color: palette.primary },
});

export default function ContentSchedulerScreen() {
  return (
          <ContentSchedulerScreenContent />
  );
}
