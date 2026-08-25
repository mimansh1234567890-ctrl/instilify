import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion';
import { initials, type Message } from '@/constants/mockData';
import { alpha, gradients, palette , radius, spacing} from '@/constants/theme';
import { useChat } from '@/lib/chat';

export default function ConversationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // The screen used to ignore its params entirely and always render Sarah Chen's
  // thread, no matter which conversation you tapped.
  const params = useLocalSearchParams<{ id?: string; name?: string; online?: string }>();
  const id = params.id ?? '1';
  const name = params.name ?? 'Conversation';
  const isOnline = params.online !== '0';

  const { threadFor, sendMessage, markRead, loadThread } = useChat();
  const messages = threadFor(id);
  const [draft, setDraft] = useState('');
  const listRef = useRef<FlatList<Message>>(null);

  // Opening a thread is what clears its unread badge.
  useEffect(() => {
    markRead(id);
  }, [id, markRead]);

  // Pull the real history; falls back to the cached thread when offline.
  useEffect(() => {
    loadThread(id);
  }, [id, loadThread]);

  const send = useCallback(() => {
    if (!draft.trim()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    sendMessage(id, draft);
    setDraft('');
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
  }, [draft, id, sendMessage]);

  const canSend = draft.trim().length > 0;

  return (
    <KeyboardAvoidingView
      style={s.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      // Wrapping the whole screen (not just the input bar) is what actually
      // lifts the message list clear of the keyboard.
      keyboardVerticalOffset={0}>
      {/* Header */}
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <PressableScale
          onPress={() => router.back()}
          style={s.backBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={palette.text} />
        </PressableScale>
        <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.headerAvatar}>
          <Text style={s.headerInit}>{initials(name)}</Text>
        </LinearGradient>
        <View style={{ flex: 1 }}>
          <Text style={s.headerName} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[s.headerStatus, !isOnline && { color: palette.textGhost }]}>
            {isOnline ? 'Online now' : 'Offline'}
          </Text>
        </View>
        <PressableScale hitSlop={2}
          style={s.callBtn}
          accessibilityRole="button"
          accessibilityLabel={`Start a video call with ${name}`}
          onPress={() =>
            router.push({
              pathname: '/modal',
              params: {
                title: 'Video calls',
                message: `In-app video calls with ${name} are coming soon. Keep the conversation going over chat meanwhile.`,
                icon: 'videocam',
                accent: palette.primary,
              },
            })
          }>
          <Ionicons name="videocam-outline" size={20} color={palette.primary} />
        </PressableScale>
      </View>

      {/* Messages */}
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: spacing.xl, paddingBottom: 10 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={
          <Text style={s.emptyThread}>No messages yet. Say hello.</Text>
        }
        renderItem={({ item }) => (
          <View style={[s.bubble, item.from === 'me' ? s.bubbleMe : s.bubbleThem]}>
            <Text style={s.bubbleText}>{item.text}</Text>
            <Text style={[s.bubbleTime, item.from === 'me' && s.bubbleTimeMe]}>{item.time}</Text>
          </View>
        )}
      />

      {/* Input */}
      <View style={[s.inputBar, { paddingBottom: insets.bottom > 0 ? insets.bottom : 16 }]}>
        <PressableScale
          style={s.attachBtn}
          accessibilityRole="button"
          accessibilityLabel="Add an attachment"
          onPress={() =>
            router.push({
              pathname: '/modal',
              params: {
                title: 'Attachments',
                message: 'Sending files, media and contracts straight from chat is next on the roadmap.',
                icon: 'attach',
                accent: palette.mint,
              },
            })
          }>
          <Ionicons name="add-circle-outline" size={24} color={palette.textGhost} />
        </PressableScale>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Type a message..."
          placeholderTextColor={palette.textGhost}
          style={s.msgInput}
          multiline
        />
        <PressableScale
          onPress={send}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled: !canSend }}>
          <LinearGradient
            colors={gradients.primary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[s.sendBtn, !canSend && { opacity: 0.4 }]}>
            <Ionicons name="send" size={18} color={palette.onPrimary} />
          </LinearGradient>
        </PressableScale>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  headerAvatar: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  headerInit: { color: palette.onPrimary, fontSize: 14, fontWeight: '700' },
  headerName: { color: palette.text, fontSize: 16, fontWeight: '700' },
  headerStatus: { color: palette.mint, fontSize: 12, fontWeight: '500', marginTop: 1 },
  callBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: alpha(palette.primary, 0.1),
    alignItems: 'center',
    justifyContent: 'center',
  },

  emptyThread: { textAlign: 'center', color: palette.textDim, fontSize: 13, marginTop: 40 },
  bubble: { maxWidth: '80%', borderRadius: radius.xl, padding: 14, marginBottom: spacing.sm },
  bubbleThem: { backgroundColor: palette.surface, alignSelf: 'flex-start', borderBottomLeftRadius: 6 },
  bubbleMe: { backgroundColor: alpha(palette.primary, 0.15), alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  bubbleText: { color: palette.text, fontSize: 15, lineHeight: 22 },
  bubbleTime: { color: palette.textGhost, fontSize: 10, marginTop: 6, fontWeight: '500' },
  bubbleTimeMe: { textAlign: 'right', color: palette.textFaint },

  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: palette.border,
  },
  attachBtn: { paddingBottom: 6 },
  msgInput: {
    flex: 1,
    backgroundColor: palette.surface,
    borderRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    color: palette.text,
    fontSize: 15,
    maxHeight: 100,
    borderWidth: 1,
    borderColor: palette.border,
  },
  sendBtn: { width: 44, height: 44, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
});
