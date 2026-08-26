import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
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
  const [schedule, setSchedule] = React.useState<any[]>([]);
  const [days, setDays] = React.useState<any[]>([
    { date: '10', day: 'Mon', active: false },
    { date: '11', day: 'Tue', active: false },
    { date: '12', day: 'Wed', active: true },
    { date: '13', day: 'Thu', active: false },
    { date: '14', day: 'Fri', active: false },
    { date: '15', day: 'Sat', active: false },
    { date: '16', day: 'Sun', active: false },
  ]);
  const [loading, setLoading] = React.useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getContentSchedule();
          /* The endpoint's key is `scheduled`. It is a stub today, so this
             changes nothing yet — but reading the wrong key would hide real
             data the moment there is any. */
          setSchedule(res.scheduled ?? res.schedule ?? []);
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
        <PressableScale onPress={() => showToast('info', 'Scheduler', 'Content scheduling coming in the next update.')} style={s.backBtn}><Ionicons name="add" size={22} color={palette.text} /></PressableScale>
      </View>

      {/* Calendar Strip */}
      <View style={s.calendarStrip}>
        {days.map((d, i) => (
          <PressableScale onPress={() => showToast('info', 'Scheduler', 'Content scheduling coming in the next update.')} key={i} style={[s.dayBox, d.active && s.dayBoxActive]}>
            <Text style={[s.dayName, d.active && s.dayTextActive]}>{d.day}</Text>
            <Text style={[s.dayDate, d.active && s.dayTextActive]}>{d.date}</Text>
          </PressableScale>
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <Text style={s.dateHeading}>Wednesday, August 12</Text>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
        {/* `/content/schedule` returns `{ scheduled: [] }` without touching the database — it
            is a stub, and this list can only ever be empty. Saying so is the
            honest state; inventing a response to fill the screen is not. */}
        {!loading && schedule.length === 0 && (
          <View style={s.notConnected}>
            <Ionicons name="calendar-outline" size={36} color={palette.textGhost} />
            <Text style={s.notConnectedTitle}>Scheduling isn't connected yet</Text>
            <Text style={s.notConnectedText}>When it is, posts you plan will appear here. Nothing is being scheduled in the background.</Text>
          </View>
        )}
          {schedule.map((item: any, i: number) => (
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
});

export default function ContentSchedulerScreen() {
  return (
          <ContentSchedulerScreenContent />
  );
}
