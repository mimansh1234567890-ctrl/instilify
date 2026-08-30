import React, { useState, useMemo } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput, Modal, Alert, useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { dayCellSize } from '@/lib/calendarGrid';
import { api } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { showToast } from '@/components/Toast';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { ScreenTitle } from '@/components/ScreenTitle';

/**
 * A week is seven cells, and each one has a margin on both sides.
 *
 * This subtracted `6 * 4` — six gaps — from the row before dividing by seven,
 * but the margins belong to the cells, not to the gaps between them: seven
 * cells at margin 2 is 28px, not 24. The row came out 4px wider than the
 * space it had at every screen width, so the seventh cell wrapped and every
 * week rendered as six days under a seven-day header. August 2026 opens on a
 * Saturday, and the six leading blanks filled the whole first row, putting the
 * 1st under "Sun" in the second one.
 *
 * Taken from `useWindowDimensions` rather than a module-scope
 * `Dimensions.get('window')`, which on web is read once when the bundle
 * evaluates and never again — so a resize, or a viewport that settles after
 * first paint, leaves the grid sized for a window that is not there.
 */


type CalendarEvent = {
  id: string;
  title: string;
  time: string;
  type: 'meeting' | 'deadline' | 'content' | 'payment';
  color: string;
};

// Hardcoded events removed, fetched dynamically

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const eventTypeIcon: Record<string, string> = {
  meeting: 'videocam-outline',
  deadline: 'flag-outline',
  content: 'camera-outline',
  payment: 'card-outline',
};

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

function getFirstDayOfMonth(year: number, month: number) {
  return new Date(year, month, 1).getDay();
}

function CalendarScreenContent() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const DAY_SIZE = dayCellSize(width, spacing.lg);
  const today = new Date();
  const [currentMonth, setCurrentMonth] = useState(today.getMonth());
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [selectedDate, setSelectedDate] = useState(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  );

  const daysInMonth = getDaysInMonth(currentYear, currentMonth);
  const firstDay = getFirstDayOfMonth(currentYear, currentMonth);

  const calendarDays = useMemo(() => {
    const days: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) days.push(null);
    for (let i = 1; i <= daysInMonth; i++) days.push(i);
    return days;
  }, [currentMonth, currentYear]);

  const [eventsMap, setEventsMap] = useState<Record<string, CalendarEvent[]>>({});
  const [upcomingEvents, setUpcomingEvents] = useState<any[]>([]);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          const firstDateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-01`;
          const lastDateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${daysInMonth}`;
          const [eventsRes, upcomingRes] = await Promise.all([
            api.getCalendarEvents(firstDateStr, lastDateStr),
            api.getUpcomingEvents()
          ]);
          setEventsMap(eventsRes.events || {});
          setUpcomingEvents(upcomingRes.upcoming || []);
        } catch (err: any) {
          Toast.show({ type: 'error', text1: 'Failed to load calendar', text2: err.message });
        }
      };
      load();
    }, [currentMonth, currentYear])
  );

  const selectedEvents = eventsMap[selectedDate] || [];

  /**
   * Creating and deleting events, which the endpoints have always supported.
   *
   * Three controls here — the header's +, the empty state's "Add Event", and
   * tapping an event — all showed "Calendar editing coming in the next
   * update." POST /calendar, PUT /calendar/:id and DELETE /calendar/:id all
   * exist, and `api.createCalendarEvent` / `updateCalendarEvent` /
   * `deleteCalendarEvent` were already written against them. The screen read
   * and never wrote.
   *
   * `startTime` is built from the day the user has selected plus the time they
   * type, so an event lands on the square they were looking at.
   */
  const [composing, setComposing] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftTime, setDraftTime] = useState('10:00');
  const [saving, setSaving] = useState(false);
  const [selectedEventAction, setSelectedEventAction] = useState<CalendarEvent | null>(null);

  const reload = React.useCallback(async () => {
    const firstDateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-01`;
    const lastDateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${daysInMonth}`;
    try {
      const [eventsRes, upcomingRes] = await Promise.all([
        api.getCalendarEvents(firstDateStr, lastDateStr),
        api.getUpcomingEvents(),
      ]);
      setEventsMap(eventsRes.events || {});
      setUpcomingEvents(upcomingRes.upcoming || []);
    } catch { /* the error toast on the initial load already reported */ }
  }, [currentMonth, currentYear, daysInMonth]);

  const openCompose = () => {
    setDraftTitle('');
    setDraftTime('10:00');
    setComposing(true);
  };

  const createEvent = async () => {
    const title = draftTitle.trim();
    if (!title) return;
    // A time the DTO cannot parse is worse than a rejected form.
    const match = /^(\d{1,2}):(\d{2})$/.exec(draftTime.trim());
    const hh = match ? Math.min(23, Number(match[1])) : 10;
    const mm = match ? Math.min(59, Number(match[2])) : 0;
    const [y, m, d] = selectedDate.split('-').map(Number);
    const startTime = new Date(y, m - 1, d, hh, mm).toISOString();

    setSaving(true);
    try {
      await api.createCalendarEvent({ title, startTime });
      setComposing(false);
      await reload();
      Toast.show({ type: 'success', text1: 'Event added' });
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Could not add event', text2: e.message });
    } finally {
      setSaving(false);
    }
  };

  const removeEvent = async (ev: CalendarEvent) => {
    if (!(await confirm({
      title: 'Delete event',
      message: `Remove "${ev.title}"?`,
      confirmLabel: 'Delete',
      destructive: true,
    }))) return;
    try {
      await api.deleteCalendarEvent(ev.id);
      await reload();
      Toast.show({ type: 'success', text1: 'Event deleted' });
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Could not delete', text2: e.message });
    }
  };

  const goMonth = (dir: number) => {
    let m = currentMonth + dir;
    let y = currentYear;
    if (m > 11) { m = 0; y++; }
    if (m < 0) { m = 11; y--; }
    setCurrentMonth(m);
    setCurrentYear(y);
  };

  const getDateKey = (day: number) =>
    `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const isToday = (day: number) =>
    day === today.getDate() && currentMonth === today.getMonth() && currentYear === today.getFullYear();

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Calendar</ScreenTitle>
        <PressableScale onPress={openCompose} style={s.backBtn} accessibilityLabel="Add event">
          <Ionicons name="add" size={22} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Month Selector */}
        <View style={s.monthRow}>
          <PressableScale onPress={() => goMonth(-1)} style={s.monthArrow} accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={20} color={palette.text} />
          </PressableScale>
          <Text style={s.monthText}>{MONTHS[currentMonth]} {currentYear}</Text>
          <PressableScale onPress={() => goMonth(1)} style={s.monthArrow} accessibilityLabel="Next month">
            <Ionicons name="chevron-forward" size={20} color={palette.text} />
          </PressableScale>
        </View>

        {/* Day Headers */}
        <View style={s.dayHeaderRow}>
          {DAYS.map(d => (
            <View key={d} style={[s.dayHeaderCell, { width: DAY_SIZE + 4 }]}>
              <Text style={s.dayHeaderText}>{d}</Text>
            </View>
          ))}
        </View>

        {/* Calendar Grid */}
        <View style={s.calGrid}>
          {calendarDays.map((day, i) => {
            if (day === null) return <View key={`e-${i}`} style={[s.dayCell, { width: DAY_SIZE, height: DAY_SIZE }]} />;
            const dateKey = getDateKey(day);
            const hasEvents = Boolean(eventsMap[dateKey]);
            const isSelected = dateKey === selectedDate;
            const isTodayDate = isToday(day);
            return (
              <PressableScale
                key={dateKey}
                style={[s.dayCell, { width: DAY_SIZE, height: DAY_SIZE }, isSelected && s.dayCellSelected, isTodayDate && !isSelected && s.dayCellToday]}
                onPress={() => setSelectedDate(dateKey)}
              >
                <Text style={[s.dayText, isSelected && s.dayTextSelected, isTodayDate && !isSelected && s.dayTextToday]}>
                  {day}
                </Text>
                {hasEvents && (
                  <View style={s.dotRow}>
                    {eventsMap[dateKey]!.slice(0, 3).map((ev, j) => (
                      <View key={j} style={[s.eventDot, { backgroundColor: isSelected ? '#fff' : ev.color }]} />
                    ))}
                  </View>
                )}
              </PressableScale>
            );
          })}
        </View>

        {/* Events for Selected Date */}
        <View style={s.eventsSection}>
          <Text style={s.eventsSectionTitle}>
            {selectedDate === `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
              ? "Today's Schedule" : `Events for ${selectedDate.split('-').reverse().join('/')}`}
          </Text>
          {selectedEvents.length === 0 ? (
            <View style={s.emptyEvents}>
              <Ionicons name="calendar-outline" size={40} color={palette.textGhost} />
              <Text style={s.emptyEventsText}>No events scheduled</Text>
              <PressableScale onPress={openCompose} style={s.addEventBtn}>
                <Ionicons name="add" size={16} color={palette.primary} />
                <Text style={s.addEventText}>Add Event</Text>
              </PressableScale>
            </View>
          ) : (
            selectedEvents.map((ev) => (
              <PressableScale onPress={() => setSelectedEventAction(ev)} onLongPress={() => removeEvent(ev)} key={ev.id} style={s.eventCard}>
                <View style={[s.eventColorBar, { backgroundColor: ev.color }]} />
                <View style={s.eventContent}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name={eventTypeIcon[ev.type] as any} size={14} color={ev.color} />
                    <Text style={s.eventTime}>{ev.time}</Text>
                  </View>
                  <Text style={s.eventTitle}>{ev.title}</Text>
                </View>
                <Ionicons name="ellipsis-horizontal" size={16} color={palette.textGhost} />
              </PressableScale>
            ))
          )}
        </View>

        {/* Upcoming */}
        <View style={s.eventsSection}>
          <Text style={s.eventsSectionTitle}>Upcoming This Week</Text>
          {upcomingEvents.map((ev, idx) => (
            <PressableScale onPress={() => ev.id && setSelectedEventAction(ev)} onLongPress={() => ev.id && removeEvent(ev)} key={ev.id || idx} style={s.eventCard}>
              <View style={[s.eventColorBar, { backgroundColor: ev.color }]} />
              <View style={s.eventContent}>
                <Text style={s.eventTime}>{ev.date} · {ev.time}</Text>
                <Text style={s.eventTitle}>{ev.title}</Text>
              </View>
              <Ionicons name="ellipsis-horizontal" size={16} color={palette.textGhost} />
            </PressableScale>
          ))}
          {upcomingEvents.length === 0 && (
            <Text style={s.emptyEventsText}>No upcoming events</Text>
          )}
        </View>
      </ScrollView>

      <Modal visible={composing} transparent animationType="fade" onRequestClose={() => setComposing(false)}>
        <View style={s.sheetBackdrop}>
          <View style={s.sheet}>
            <Text style={s.sheetTitle}>New event</Text>
            <Text style={s.sheetDate}>{selectedDate}</Text>

            <TextInput
              value={draftTitle}
              onChangeText={setDraftTitle}
              placeholder="What is it?"
              placeholderTextColor={palette.textGhost}
              style={s.sheetInput}
              autoFocus
              maxLength={200}
              returnKeyType="done"
              onSubmitEditing={createEvent}
            />
            <TextInput
              value={draftTime}
              onChangeText={setDraftTime}
              placeholder="10:00"
              placeholderTextColor={palette.textGhost}
              style={s.sheetInput}
              keyboardType="numbers-and-punctuation"
              maxLength={5}
            />

            <View style={s.sheetRow}>
              <PressableScale onPress={() => setComposing(false)} style={s.sheetCancel}>
                <Text style={s.sheetCancelText}>Cancel</Text>
              </PressableScale>
              <PressableScale onPress={createEvent} disabled={!draftTitle.trim() || saving} style={s.sheetSave}>
                <LinearGradient
                  colors={draftTitle.trim() ? gradients.brand : [palette.surfaceHigh, palette.surfaceHigh]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.sheetSaveGrad}>
                  <Text style={[s.sheetSaveText, !draftTitle.trim() && { color: palette.textGhost }]}>
                    {saving ? 'Adding…' : 'Add'}
                  </Text>
                </LinearGradient>
              </PressableScale>
            </View>

            <Text style={s.sheetHint}>Long-press an event to delete it.</Text>
          </View>
        </View>
      </Modal>

      {/* Event Actions Modal */}
      <Modal visible={!!selectedEventAction} transparent animationType="slide">
        <View style={s.sheetBackdrop}>
          <View style={s.sheet}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg }}>
              <Text style={s.sheetTitle}>Event Options</Text>
              <PressableScale onPress={() => setSelectedEventAction(null)} accessibilityLabel="Close">
                <Ionicons name="close" size={24} color={palette.text} />
              </PressableScale>
            </View>
            <View style={{ gap: spacing.md }}>
              <PressableScale 
                style={[s.sheetCancel, { backgroundColor: alpha(palette.primary, 0.1), borderWidth: 0 }]}
                onPress={() => {
                  setSelectedEventAction(null);
                  showToast('info', 'Edit Event', 'Event editing coming in next update.');
                }}>
                <Text style={[s.sheetCancelText, { color: palette.primary }]}>Edit Event</Text>
              </PressableScale>
              <PressableScale 
                style={[s.sheetCancel, { backgroundColor: alpha(palette.danger, 0.1), borderWidth: 0 }]}
                onPress={() => {
                  if (selectedEventAction) {
                    const ev = selectedEventAction;
                    setSelectedEventAction(null);
                    removeEvent(ev);
                  }
                }}>
                <Text style={[s.sheetCancelText, { color: palette.danger }]}>Delete Event</Text>
              </PressableScale>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', paddingHorizontal: spacing.xl },
  sheet: {
    backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, padding: spacing.xl,
    borderWidth: 1, borderColor: palette.border, gap: spacing.sm,
  },
  sheetTitle: { color: palette.text, fontSize: 18, fontWeight: '800' },
  sheetDate: { color: palette.textDim, fontSize: 12, marginBottom: spacing.sm },
  sheetInput: {
    backgroundColor: palette.surface, borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    color: palette.text, fontSize: 15,
    borderWidth: 1, borderColor: palette.border,
  },
  sheetRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  sheetCancel: { flex: 1, paddingVertical: spacing.md, alignItems: 'center' },
  sheetCancelText: { color: palette.textMuted, fontSize: 15, fontWeight: '600' },
  sheetSave: { flex: 1, borderRadius: radius.pill, overflow: 'hidden' },
  sheetSaveGrad: { paddingVertical: spacing.md, alignItems: 'center' },
  sheetSaveText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
  sheetHint: { color: palette.textGhost, fontSize: 11, textAlign: 'center', marginTop: spacing.xs },
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  monthRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, marginBottom: spacing.lg,
  },
  monthArrow: { width: 32, height: 32, borderRadius: 16, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  monthText: { fontSize: 18, fontWeight: '700', color: palette.text },
  dayHeaderRow: {
    flexDirection: 'row', paddingHorizontal: spacing.lg, marginBottom: spacing.sm,
  },
  dayHeaderCell: { alignItems: 'center' },
  dayHeaderText: { fontSize: 11, fontWeight: '600', color: palette.textGhost },
  calGrid: {
    flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg,
    marginBottom: spacing.xl,
  },
  dayCell: {
    margin: 2,
    borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
  },
  dayCellSelected: { backgroundColor: palette.primary },
  dayCellToday: { borderWidth: 1.5, borderColor: palette.primary },
  dayText: { fontSize: 14, fontWeight: '600', color: palette.textMuted },
  dayTextSelected: { color: '#fff', fontWeight: '700' },
  dayTextToday: { color: palette.primary },
  dotRow: { flexDirection: 'row', gap: 2, marginTop: 2, position: 'absolute', bottom: 4 },
  eventDot: { width: 4, height: 4, borderRadius: 2 },
  eventsSection: { paddingHorizontal: spacing.lg, marginBottom: spacing.xl },
  eventsSectionTitle: {
    fontSize: 14, fontWeight: '700', color: palette.text, marginBottom: spacing.md,
  },
  emptyEvents: { alignItems: 'center', paddingVertical: spacing.xl },
  emptyEventsText: { fontSize: 14, color: palette.textGhost, marginTop: spacing.md },
  addEventBtn: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    marginTop: spacing.md, paddingHorizontal: 14, paddingVertical: spacing.sm,
    backgroundColor: alpha(palette.primary, 0.1), borderRadius: radius.pill,
  },
  addEventText: { fontSize: 13, fontWeight: '600', color: palette.primary },
  eventCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border, overflow: 'hidden',
  },
  eventColorBar: { width: 3, height: 36, borderRadius: 2, position: 'absolute', left: 0 },
  eventContent: { flex: 1, paddingLeft: spacing.sm },
  eventTime: { fontSize: 11, fontWeight: '600', color: palette.textDim },
  eventTitle: { fontSize: 14, fontWeight: '700', color: palette.text, marginTop: 2 },
  upcomingDate: {
    fontSize: 11, fontWeight: '700', color: palette.textGhost,
    marginTop: spacing.md, marginBottom: spacing.sm,
  },
});

export default function CalendarScreen() {
  return (
          <CalendarScreenContent />
  );
}
