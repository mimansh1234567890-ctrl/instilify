import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, PressableScale, SkeletonCard } from '@/components/motion';
import { notifFilters, type NotifType, type Notification } from '@/constants/mockData';
import { alpha, palette , radius, spacing} from '@/constants/theme';
import { routeFor } from '@/lib/notificationRoute';
import { useNotifications } from '@/lib/notifications';
import { EmptyState } from '@/components/EmptyState';
import { ScreenTitle } from '@/components/ScreenTitle';

const typeConfig: Record<NotifType, { icon: keyof typeof Ionicons.glyphMap; color: string }> = {
  payment: { icon: 'cash-outline', color: palette.mint },
  campaign: { icon: 'rocket-outline', color: palette.primary },
  social: { icon: 'person-add-outline', color: palette.pink },
  system: { icon: 'settings-outline', color: palette.textFaint },
  ai: { icon: 'sparkles-outline', color: palette.amber },
};

const FILTERS = Object.keys(notifFilters);

export default function NotificationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // Read state lives in a provider, not a module constant — otherwise tapping
  // a notification (or "Mark all read") could never change anything.
  const { notifications: items, unreadCount, markRead, markAllRead, reload } = useNotifications();

  // Refetched when the screen opens: an invitation that arrived while the app
  // was already running never showed up otherwise.
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  const [filter, setFilter] = useState('All');

  // The filter chips previously set state that the list never consulted.
  const visible = useMemo(() => {
    const allowed = notifFilters[filter];
    return allowed ? items.filter((n) => allowed.includes(n.type)) : items;
  }, [items, filter]);

  const open = (item: Notification) => {
    markRead(item.id);

    /**
     * Land on the thing it is about, not a repeat of the text.
     *
     * Every notification used to open a modal restating itself with a close
     * button — so "a brand wants to work with you" had no route to the offer,
     * and "your work was approved" had no route to the work. The ids were on
     * the server payload the whole time.
     */
    const route = routeFor(item);
    if (route) {
      router.push(route as never);
      return;
    }

    // Nothing to open — a system message, say. The text is the whole content.
    router.push({
      pathname: '/modal',
      params: {
        title: item.title,
        message: `${item.body}\n\n${item.time}`,
        icon: typeConfig[item.type].icon,
        accent: typeConfig[item.type].color,
      },
    });
  };

  return (
    <View style={s.container}>
      {/* Header */}
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <PressableScale
          onPress={() => router.back()}
          style={s.backBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Notifications</ScreenTitle>
        {unreadCount > 0 && (
          <View style={s.unreadBadge}>
            <Text style={s.unreadText}>{unreadCount}</Text>
          </View>
        )}
        <View style={{ flex: 1 }} />
        <PressableScale
          onPress={markAllRead}
          disabled={unreadCount === 0}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Mark all notifications read"
          accessibilityState={{ disabled: unreadCount === 0 }}>
          <Text style={[s.markAll, unreadCount === 0 && { color: palette.textDisabled }]}>Mark all read</Text>
        </PressableScale>
      </View>

      {/* Filters — scrollable so the chips never clip on narrow screens */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters}>
          {FILTERS.map((f) => (
            <PressableScale key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && s.filterActive]}>
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>{f}</Text>
            </PressableScale>
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={visible}
        keyExtractor={(i) => i.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 30, flexGrow: 1 }}
        ListEmptyComponent={
          <EmptyState
            icon="notifications-off-outline"
            title="All Caught Up!"
            subtitle={filter === 'All' ? "You're up to date — no new notifications." : `No ${filter.toLowerCase()} notifications yet.`}
          />
        }
        renderItem={({ item, index }) => {
          const cfg = typeConfig[item.type];
          return (
            <Appear index={index}>
            <PressableScale style={[s.notif, !item.read && s.notifUnread]} onPress={() => open(item)}>
              <View style={[s.notifIcon, { backgroundColor: alpha(cfg.color, 0.09) }]}>
                <Ionicons name={cfg.icon} size={20} color={cfg.color} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={s.notifTop}>
                  <Text style={[s.notifTitle, !item.read && { color: palette.text }]}>{item.title}</Text>
                  {!item.read && <View style={s.unreadDot} />}
                </View>
                <Text style={s.notifBody} numberOfLines={2}>
                  {item.body}
                </Text>
                <Text style={s.notifTime}>{item.time}</Text>
              </View>
            </PressableScale>
            </Appear>
          );
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: spacing.xl,
    paddingBottom: 14,
  },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: palette.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  unreadBadge: {
    backgroundColor: palette.primary,
    borderRadius: radius.sm,
    minWidth: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  unreadText: { color: palette.onPrimary, fontSize: 11, fontWeight: '800' },
  markAll: { color: palette.primary, fontSize: 13, fontWeight: '600' },

  filters: { paddingHorizontal: spacing.xl, paddingBottom: 10, gap: spacing.sm },
  filterChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10, backgroundColor: palette.surface },
  filterActive: { backgroundColor: alpha(palette.primary, 0.15) },
  filterText: { color: palette.textFaint, fontSize: 12, fontWeight: '600' },
  filterTextActive: { color: palette.primarySoft },

  notif: { flexDirection: 'row', paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, gap: 14 },
  notifUnread: { backgroundColor: alpha(palette.primary, 0.04) },
  notifIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  notifTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  notifTitle: { color: palette.textMuted, fontSize: 15, fontWeight: '700' },
  unreadDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.primary },
  notifBody: { color: palette.textFaint, fontSize: 13, lineHeight: 19, marginTop: 3 },
  notifTime: { color: palette.textGhost, fontSize: 11, fontWeight: '500', marginTop: 6 },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, gap: 6 },
  emptyTitle: { color: palette.textMuted, fontSize: 15, fontWeight: '700', marginTop: spacing.sm },
  emptySub: { color: palette.textGhost, fontSize: 13, textAlign: 'center' },
});
