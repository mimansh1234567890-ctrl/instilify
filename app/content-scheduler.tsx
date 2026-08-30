import React, { useState, useCallback } from 'react';
import { Platform, View, Text, ScrollView, StyleSheet, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { dayKey } from '@/lib/dates';
import { ScreenTitle } from '@/components/ScreenTitle';

/**
 * What is on the calendar, and putting something new on it.
 *
 * This screen used to be a mock wearing one real API call. The week strip was
 * six hardcoded dates in August; the row read `item.time`, `item.platform`,
 * `item.type`, `item.status` and `item.brand`; and `handleSave` pushed the form
 * into local state, closed the modal and announced "Post added to calendar"
 * without sending anything anywhere.
 *
 * `GET /content/schedule` returns `CalendarEvent` rows, which carry `startTime`
 * and `title` and none of those other five. So the screen worked only for the
 * items it had invented itself and threw on the real ones:
 *
 *   TypeError: Cannot read properties of undefined (reading 'split')
 *
 * and the router then sent the user back to the home tab. `item: any` is why
 * typecheck never saw it.
 *
 * It now reads and writes the real calendar. `POST /calendar` and the client
 * method for it both already existed.
 */
type CalendarEvent = {
  id: string;
  title: string;
  description?: string | null;
  startTime: string;
  campaignId?: string | null;
};

/** The seven days from today, which is what a week strip should be. */
function weekFromToday(): { key: string; date: string; day: string; full: Date }[] {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    d.setHours(0, 0, 0, 0);
    out.push({
      key: dayKey(d),
      date: String(d.getDate()),
      day: d.toLocaleDateString('en-IN', { weekday: 'short' }),
      full: d,
    });
  }
  return out;
}

function ContentSchedulerScreenContent() {
  const router = useRouter();
  const [schedule, setSchedule] = useState<CalendarEvent[]>([]);
  const week = React.useMemo(weekFromToday, []);
  const [activeKey, setActiveKey] = useState(week[0].key);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Scheduling Form State
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ title: '', platform: 'instagram', type: 'Reel', time: '10:00', brand: '' });

  const active = week.find((d) => d.key === activeKey) ?? week[0];
  const activeDate = active.date;
  const activeDayName = active.day;

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const start = week[0].full.toISOString();
      const end = new Date(week[6].full.getTime() + 86_400_000).toISOString();
      const res: any = await api.getCalendarEvents(start, end);
      setSchedule(res.events ?? res.scheduled ?? (Array.isArray(res) ? res : []));
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Failed to load schedule', text2: e.message });
    } finally {
      setLoading(false);
    }
  }, [week]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const filteredSchedule = schedule.filter((ev) => dayKey(new Date(ev.startTime)) === activeKey);

  /**
   * Saves, rather than announcing that it saved.
   *
   * Platform, type and brand have nowhere of their own to live on a
   * `CalendarEvent`, so they go into the description instead of being thrown
   * away — the person typed them, and `description` is what the model has for
   * free text.
   */
  const handleSave = async () => {
    if (!form.title.trim()) {
      showToast('error', 'A title is needed', 'Name the post so you recognise it later.');
      return;
    }
    const [hh, mm] = (form.time || '10:00').split(':');
    const when = new Date(active.full);
    when.setHours(Number(hh) || 10, Number(mm) || 0, 0, 0);

    setSaving(true);
    try {
      const notes = [form.type, form.platform, form.brand && `for ${form.brand}`]
        .filter(Boolean)
        .join(' · ');
      await api.createCalendarEvent({
        title: form.title.trim(),
        startTime: when.toISOString(),
        description: notes,
      });
      setShowModal(false);
      setForm({ title: '', platform: 'instagram', type: 'Reel', time: '10:00', brand: '' });
      showToast('success', 'Scheduled', `Added to ${activeDayName} ${activeDate}.`);
      await load();
    } catch (e: any) {
      showToast('error', 'Could not schedule', e.message ?? 'Try again.');
    } finally {
      setSaving(false);
    }
  };

  const selectDay = (index: number) => {
    setActiveKey(week[index].key);
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityRole="button" accessibilityLabel="Back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Scheduler</ScreenTitle>
        {/* Icon-only, so it needs a name for anyone who cannot see the glyph. */}
        <PressableScale onPress={() => setShowModal(true)} style={s.backBtn} accessibilityRole="button" accessibilityLabel="Schedule a post"><Ionicons name="add" size={22} color={palette.text} /></PressableScale>
      </View>

      {/* Calendar Strip */}
      <View style={s.calendarStrip}>
        {week.map((d, k) => {
          const on = d.key === activeKey;
          return (
            <PressableScale
              onPress={() => selectDay(k)}
              key={d.key}
              accessibilityRole="button"
              /* `accessibilityState` reaches native and stops there: react-native-web
                 emits nothing for it, so which of these was selected could only be
                 seen, never heard. Measured on the rendered page — aria-pressed,
                 aria-selected and aria-checked were all absent. `pressed` is the one
                 ARIA allows on a button. */
              accessibilityState={{ selected: on }}
              {...(Platform.OS === 'web' ? { 'aria-pressed': on } : null)}
              accessibilityLabel={d.full.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
              style={[s.dayBox, on && s.dayBoxActive]}>
              <Text style={[s.dayName, on && s.dayTextActive]}>{d.day}</Text>
              <Text style={[s.dayDate, on && s.dayTextActive]}>{d.date}</Text>
            </PressableScale>
          );
        })}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* The month was a hardcoded string; the strip is real dates now. */}
        <Text style={s.dateHeading}>
          {active.full.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
        </Text>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
        {!loading && filteredSchedule.length === 0 && (
          <View style={s.notConnected}>
            <Ionicons name="calendar-outline" size={36} color={palette.textGhost} />
            <Text style={s.notConnectedTitle}>No posts scheduled</Text>
            <Text style={s.notConnectedText}>Tap the + button to schedule a post for this day.</Text>
          </View>
        )}
          {filteredSchedule.map((item) => {
            const at = new Date(item.startTime);
            return (
              <View key={item.id} style={s.scheduleCard}>
                <View style={s.timeCol}>
                  {/* From `startTime`, which is what the row actually carries. The
                      five fields this read before — time, platform, type, status,
                      brand — exist on no CalendarEvent, which is why it threw. */}
                  <Text style={s.timeText}>
                    {at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: false })}
                  </Text>
                </View>
                <View style={s.cardDivider} />
                <View style={s.contentCol}>
                  <Text style={s.contentTitle}>{item.title}</Text>
                  {!!item.description && (
                    <View style={s.brandTag}>
                      <Ionicons name="pricetag-outline" size={10} color={palette.textDim} />
                      <Text style={s.brandText}>{item.description}</Text>
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>

      {/* Scheduler Modal */}
      <Modal visible={showModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Schedule Post</Text>
              <PressableScale onPress={() => setShowModal(false)} accessibilityLabel="Close"><Ionicons name="close" size={24} color={palette.text} /></PressableScale>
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
                <Text style={s.saveBtnText}>{saving ? 'Scheduling…' : `Schedule for ${activeDayName} ${activeDate}`}</Text>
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
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  calendarStrip: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  dayBox: { minWidth: 44,
    /* A single-digit date makes the box narrower than the two-digit ones;
       measured at 37 wide for the 4th. */ alignItems: 'center', paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.lg },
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
  saveBtn: { minHeight: 44, justifyContent: 'center', backgroundColor: palette.primary, padding: spacing.md, borderRadius: radius.md, alignItems: 'center' },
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
