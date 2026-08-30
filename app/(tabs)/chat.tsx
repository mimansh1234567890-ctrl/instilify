import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, View } from 'react-native';

import { Appear, PressableScale } from '@/components/motion';
import { initials, type Conversation } from '@/constants/mockData';
import { palette , radius, spacing} from '@/constants/theme';
import { useChat } from '@/lib/chat';
import { ScreenTitle } from '@/components/ScreenTitle';

export default function ChatScreen() {
  const router = useRouter();
  const { conversations } = useChat();
  const [search, setSearch] = useState('');

  // The search box used to be purely decorative — state was set but never read.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.name.toLowerCase().includes(q) || c.msg.toLowerCase().includes(q));
  }, [conversations, search]);

  const online = useMemo(() => conversations.filter((c) => c.online), [conversations]);

  const openThread = (c: Conversation) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/conversation', params: { id: c.id, name: c.name, online: c.online ? '1' : '0' } });
  };

  return (
    <View style={s.container}>
      <ScreenTitle hidden>Messages</ScreenTitle>
      {/* Search */}
      <Appear index={0} style={s.searchBar}>
        <Ionicons name="search" size={18} color={palette.textGhost} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search messages..."
          placeholderTextColor={palette.textGhost}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={s.searchInput}
        />
        {search.length > 0 && (
          <PressableScale onPress={() => setSearch('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={palette.textGhost} />
          </PressableScale>
        )}
      </Appear>

      <FlatList
        data={filtered}
        keyExtractor={(i) => i.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 30, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          // The "online now" strip is a snapshot of everyone, not of the search
          // results, so it stays hidden while filtering to avoid confusion.
          //
          // And hidden when nobody is online. The header rendered regardless,
          // so an account with no contacts got the word ONLINE followed by
          // roughly 250px of nothing before the empty state — a section that
          // announces itself and then has no content reads as a screen that
          // failed to load.
          search.trim() || online.length === 0 ? null : (
            <View style={s.onlineSection}>
              <Text style={s.onlineTitle}>ONLINE</Text>
              <View style={s.onlineRow}>
                {online.map((c) => (
                  <PressableScale key={c.id} style={s.onlineItem} onPress={() => openThread(c)}>
                    <LinearGradient colors={c.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.onlineAvatar}>
                      <Text style={s.onlineInitial}>{initials(c.name)}</Text>
                    </LinearGradient>
                    <View style={s.onlineDot} />
                    <Text style={s.onlineName} numberOfLines={1}>
                      {c.name.split(' ')[0]}
                    </Text>
                  </PressableScale>
                ))}
              </View>
            </View>
          )
        }
        ListEmptyComponent={
          /* Two different situations were sharing one message. With an empty
             search box this read "No conversations found / Nothing matches"
             followed by a pair of empty quotes — a search result for a search
             nobody had made. Nothing is wrong with a new account having no
             messages yet, and it should not be reported as a failed lookup. */
          <View style={s.empty}>
            <Ionicons name="chatbubble-ellipses-outline" size={40} color={palette.textDim} />
            {search.trim() ? (
              <>
                <Text style={s.emptyTitle}>No conversations found</Text>
                <Text style={s.emptySub}>Nothing matches “{search.trim()}”.</Text>
              </>
            ) : (
              <>
                <Text style={s.emptyTitle}>No messages yet</Text>
                <Text style={s.emptySub}>
                  Conversations start when you apply to a campaign or a brand invites you.
                </Text>
              </>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <PressableScale style={s.convo} onPress={() => openThread(item)}>
            <View style={s.avatarWrap}>
              <LinearGradient colors={item.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatar}>
                <Text style={s.avatarInit}>{initials(item.name)}</Text>
              </LinearGradient>
              {!!item.online && <View style={s.convoOnline} />}
            </View>
            <View style={{ flex: 1 }}>
              <View style={s.convoTop}>
                <Text style={[s.convoName, item.unread > 0 && { color: palette.text }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={[s.convoTime, item.unread > 0 && { color: palette.primary }]}>{item.time}</Text>
              </View>
              <Text style={[s.convoMsg, item.unread > 0 && { color: palette.textMuted }]} numberOfLines={1}>
                {item.msg}
              </Text>
            </View>
            {item.unread > 0 && (
              <View style={s.badge}>
                <Text style={s.badgeText}>{item.unread}</Text>
              </View>
            )}
          </PressableScale>
        )}
      />
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.xl,
    marginTop: spacing.sm,
    gap: 10,
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: palette.border,
  },
  searchInput: { flex: 1, color: palette.text, fontSize: 15 },

  onlineSection: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: 6 },
  onlineTitle: { color: palette.textGhost, fontSize: 10, fontWeight: '800', letterSpacing: 1.5, marginBottom: spacing.md },
  onlineRow: { flexDirection: 'row', gap: 18 },
  onlineItem: { alignItems: 'center', position: 'relative' },
  onlineAvatar: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  onlineInitial: { color: '#fff', fontSize: 15, fontWeight: '700' },
  onlineDot: {
    position: 'absolute',
    top: 38,
    right: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: palette.mint,
    borderWidth: 3,
    borderColor: palette.bg,
  },
  onlineName: { color: palette.textFaint, fontSize: 11, fontWeight: '600', marginTop: 6, maxWidth: 60 },

  convo: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.xl, paddingVertical: 14, gap: 14 },
  avatarWrap: { position: 'relative' },
  avatar: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarInit: { color: '#fff', fontSize: 16, fontWeight: '700' },
  convoOnline: {
    position: 'absolute',
    bottom: 0,
    right: -1,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: palette.mint,
    borderWidth: 3,
    borderColor: palette.bg,
  },
  convoTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  convoName: { color: palette.textMuted, fontSize: 15, fontWeight: '600', letterSpacing: -0.2, flex: 1 },
  convoTime: { color: palette.textGhost, fontSize: 11, fontWeight: '600' },
  convoMsg: { color: palette.textGhost, fontSize: 13, marginTop: 3 },
  badge: {
    backgroundColor: palette.primary,
    borderRadius: 10,
    minWidth: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  badgeText: { color: palette.onPrimary, fontSize: 11, fontWeight: '800' },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 60, paddingHorizontal: 40, gap: 6 },
  emptyTitle: { color: palette.textMuted, fontSize: 15, fontWeight: '700', marginTop: spacing.sm },
  emptySub: { color: palette.textGhost, fontSize: 13, textAlign: 'center' },
});
