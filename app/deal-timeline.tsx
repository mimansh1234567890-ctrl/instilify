import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { palette , spacing} from '@/constants/theme';
import { api, TimelineEvent } from '@/lib/api';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * One deal, as a single story.
 *
 * Every step already wrote an audit row; there was just nowhere to read them
 * together, so "what actually happened on this campaign" meant opening six
 * screens. A brand sees the whole campaign here, a creator sees their own
 * thread of it — that narrowing happens on the server, before the rows are
 * read, not by hiding them afterwards.
 */
export default function DealTimelineScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { campaignId } = useLocalSearchParams<{ campaignId?: string }>();

  const [data, setData] = useState<{ title: string; scope: string; events: TimelineEvent[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!campaignId) {
      setError('This deal is missing an id.');
      setLoading(false);
      return;
    }
    try {
      setData(await api.getTimeline(campaignId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the history.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [campaignId]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return <View style={[s.container, s.centre]}><Loading color={palette.primary} /></View>;
  }

  return (
    <View style={s.container}>
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale onPress={() => router.back()} style={s.iconBtn} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle} numberOfLines={1}>{data?.title ?? 'Deal history'}</ScreenTitle>
        <View style={s.iconBtn} />
      </View>

      {error ? (
        <View style={[s.centre, { flex: 1, padding: 32 }]}>
          <Ionicons name="alert-circle-outline" size={30} color={palette.amber} />
          <Text style={s.errorText}>{error}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: spacing.xl, paddingBottom: insets.bottom + 24 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={palette.textDim} />}>
          {data?.scope === 'your-deal' && (
            <Text style={s.scopeNote}>Showing your part of this campaign.</Text>
          )}
          {(data?.events ?? []).length === 0 ? (
            <Text style={s.empty}>Nothing has happened on this deal yet.</Text>
          ) : (
            data!.events.map((e, i) => (
              <View key={`${e.at}-${i}`} style={s.event}>
                <View style={s.rail}>
                  <View style={s.dot} />
                  {i < data!.events.length - 1 && <View style={s.line} />}
                </View>
                <View style={s.body}>
                  <Text style={s.label}>{e.label}</Text>
                  <Text style={s.meta}>
                    {e.actor?.name ?? 'System'} · {new Date(e.at).toLocaleString()}
                  </Text>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  errorText: { color: palette.textMuted, fontSize: 15, textAlign: 'center', marginTop: spacing.md },
  scopeNote: { color: palette.textDim, fontSize: 12, marginBottom: spacing.lg },
  empty: { color: palette.textGhost, fontSize: 14 },
  event: { flexDirection: 'row', gap: 14 },
  rail: { alignItems: 'center', width: 12 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: palette.primary, marginTop: 5 },
  line: { flex: 1, width: StyleSheet.hairlineWidth, backgroundColor: palette.borderStrong, marginVertical: spacing.xs },
  body: { flex: 1, paddingBottom: 22 },
  label: { color: palette.text, fontSize: 15, fontWeight: '600' },
  meta: { color: palette.textDim, fontSize: 12, marginTop: 3 },
});
