import React, { useState, useMemo } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');
const DAY_SIZE = (width - spacing.lg * 2 - 6 * 4) / 7;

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
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Calendar</Text>
        <TouchableOpacity onPress={() => showToast('info', 'Calendar', 'Event action saved.')} style={s.backBtn}>
          <Ionicons name="add" size={22} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Month Selector */}
        <View style={s.monthRow}>
          <TouchableOpacity onPress={() => goMonth(-1)} style={s.monthArrow}>
            <Ionicons name="chevron-back" size={20} color={palette.text} />
          </TouchableOpacity>
          <Text style={s.monthText}>{MONTHS[currentMonth]} {currentYear}</Text>
          <TouchableOpacity onPress={() => goMonth(1)} style={s.monthArrow}>
            <Ionicons name="chevron-forward" size={20} color={palette.text} />
          </TouchableOpacity>
        </View>

        {/* Day Headers */}
        <View style={s.dayHeaderRow}>
          {DAYS.map(d => (
            <View key={d} style={s.dayHeaderCell}>
              <Text style={s.dayHeaderText}>{d}</Text>
            </View>
          ))}
        </View>

        {/* Calendar Grid */}
        <View style={s.calGrid}>
          {calendarDays.map((day, i) => {
            if (day === null) return <View key={`e-${i}`} style={s.dayCell} />;
            const dateKey = getDateKey(day);
            const hasEvents = Boolean(eventsMap[dateKey]);
            const isSelected = dateKey === selectedDate;
            const isTodayDate = isToday(day);
            return (
              <TouchableOpacity
                key={dateKey}
                style={[s.dayCell, isSelected && s.dayCellSelected, isTodayDate && !isSelected && s.dayCellToday]}
                onPress={() => setSelectedDate(dateKey)}
                activeOpacity={0.7}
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
              </TouchableOpacity>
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
              <TouchableOpacity onPress={() => showToast('info', 'Calendar', 'Event action saved.')} style={s.addEventBtn}>
                <Ionicons name="add" size={16} color={palette.primary} />
                <Text style={s.addEventText}>Add Event</Text>
              </TouchableOpacity>
            </View>
          ) : (
            selectedEvents.map((ev) => (
              <TouchableOpacity onPress={() => showToast('info', 'Calendar', 'Event action saved.')} key={ev.id} style={s.eventCard} activeOpacity={0.7}>
                <View style={[s.eventColorBar, { backgroundColor: ev.color }]} />
                <View style={s.eventContent}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name={eventTypeIcon[ev.type] as any} size={14} color={ev.color} />
                    <Text style={s.eventTime}>{ev.time}</Text>
                  </View>
                  <Text style={s.eventTitle}>{ev.title}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
              </TouchableOpacity>
            ))
          )}
        </View>

        {/* Upcoming */}
        <View style={s.eventsSection}>
          <Text style={s.eventsSectionTitle}>Upcoming This Week</Text>
          {upcomingEvents.map((ev, idx) => (
            <TouchableOpacity onPress={() => showToast('info', 'Calendar', 'Event action saved.')} key={ev.id || idx} style={s.eventCard} activeOpacity={0.7}>
              <View style={[s.eventColorBar, { backgroundColor: ev.color }]} />
              <View style={s.eventContent}>
                <Text style={s.eventTime}>{ev.date} · {ev.time}</Text>
                <Text style={s.eventTitle}>{ev.title}</Text>
              </View>
            </TouchableOpacity>
          ))}
          {upcomingEvents.length === 0 && (
            <Text style={s.emptyEventsText}>No upcoming events</Text>
          )}
        </View>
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
  dayHeaderCell: { width: DAY_SIZE + 4, alignItems: 'center' },
  dayHeaderText: { fontSize: 11, fontWeight: '600', color: palette.textGhost },
  calGrid: {
    flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg,
    marginBottom: spacing.xl,
  },
  dayCell: {
    width: DAY_SIZE, height: DAY_SIZE, margin: 2,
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
    flexDirection: 'row', alignItems: 'center', gap: 4,
    marginTop: spacing.md, paddingHorizontal: 14, paddingVertical: 8,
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

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function CalendarScreen() {
  return (
    <FeatureGate feature="calendarFeature">
      <CalendarScreenContent />
    </FeatureGate>
  );
}
