import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

const MESSAGES = [
  { id: '1', text: 'Hey team, just shared the moodboard for the upcoming reel. Thoughts?', sender: 'You', time: '10:42 AM', isMe: true },
  { id: '2', text: 'Looks great! Love the color palette. Can we ensure the product logo is visible in the first 3 seconds?', sender: 'Ananya (Nike)', time: '10:45 AM', isMe: false, avatar: 'A', color: palette.primary },
  { id: '3', text: 'Absolutely. I\'ll have my editor cut it that way.', sender: 'You', time: '10:48 AM', isMe: true },
  { id: '4', text: 'Also, checking on the advance payment invoice. Has it been processed?', sender: 'You', time: '10:49 AM', isMe: true },
  { id: '5', text: 'Yes, finance initiated the transfer this morning. Should reflect by EOD.', sender: 'Rahul (Finance)', time: '11:05 AM', isMe: false, avatar: 'R', color: palette.amber },
];

function GroupChatScreenContent() {
  const router = useRouter();

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <View style={s.headerInfo}>
          <Text style={s.headerTitle}>Nike Summer Campaign</Text>
          <Text style={s.headerSubtitle}>3 participants</Text>
        </View>
        <TouchableOpacity onPress={() => showToast('info', 'Group Chat', 'Chat action completed.')} style={s.backBtn}><Ionicons name="information-circle-outline" size={20} color={palette.text} /></TouchableOpacity>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
          <View style={s.dateDivider}>
            <Text style={s.dateText}>Today</Text>
          </View>
          
          {MESSAGES.map((msg, i) => {
            const showAvatar = !msg.isMe && (i === 0 || MESSAGES[i-1].sender !== msg.sender);
            return (
              <View key={msg.id} style={[s.msgWrapper, msg.isMe ? s.msgRight : s.msgLeft]}>
                {!msg.isMe && (
                  <View style={[s.avatar, { backgroundColor: showAvatar ? alpha(msg.color!, 0.2) : 'transparent' }]}>
                    {showAvatar && <Text style={[s.avatarText, { color: msg.color }]}>{msg.avatar}</Text>}
                  </View>
                )}
                <View style={s.msgContent}>
                  {showAvatar && <Text style={s.senderName}>{msg.sender}</Text>}
                  <View style={[s.msgBubble, msg.isMe ? s.bubbleMe : s.bubbleThem]}>
                    <Text style={[s.msgText, msg.isMe && s.msgTextMe]}>{msg.text}</Text>
                  </View>
                  <Text style={[s.msgTime, msg.isMe && { alignSelf: 'flex-end' }]}>{msg.time}</Text>
                </View>
              </View>
            );
          })}
        </ScrollView>

        <View style={s.inputArea}>
          <TouchableOpacity onPress={() => showToast('info', 'Group Chat', 'Chat action completed.')} style={s.attachBtn}><Ionicons name="add" size={24} color={palette.textDim} /></TouchableOpacity>
          <TextInput style={s.input} placeholder="Type a message..." placeholderTextColor={palette.textGhost} multiline />
          <TouchableOpacity onPress={() => showToast('info', 'Group Chat', 'Chat action completed.')} style={s.sendBtn}><Ionicons name="send" size={16} color="#fff" /></TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: palette.border },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerInfo: { flex: 1, marginLeft: spacing.md },
  headerTitle: { fontSize: 16, fontWeight: '700', color: palette.text },
  headerSubtitle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  dateDivider: { alignItems: 'center', marginVertical: spacing.lg },
  dateText: { fontSize: 10, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', letterSpacing: 1 },
  msgWrapper: { flexDirection: 'row', marginBottom: spacing.md, maxWidth: '85%' },
  msgLeft: { alignSelf: 'flex-start' },
  msgRight: { alignSelf: 'flex-end' },
  avatar: { width: 28, height: 28, borderRadius: 14, marginRight: 8, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 12, fontWeight: '800' },
  msgContent: { flex: 1 },
  senderName: { fontSize: 11, color: palette.textDim, marginBottom: 4, marginLeft: 4 },
  msgBubble: { padding: spacing.md, borderRadius: radius.lg },
  bubbleMe: { backgroundColor: palette.primary, borderBottomRightRadius: 4 },
  bubbleThem: { backgroundColor: palette.surfaceRaised, borderBottomLeftRadius: 4, borderWidth: 1, borderColor: palette.border },
  msgText: { fontSize: 14, color: palette.text, lineHeight: 20 },
  msgTextMe: { color: '#fff' },
  msgTime: { fontSize: 9, color: palette.textGhost, marginTop: 4, marginLeft: 4 },
  inputArea: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.bg },
  attachBtn: { width: 40, alignItems: 'center' },
  input: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: 20, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, fontSize: 15, color: palette.text, maxHeight: 100 },
  sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center', marginLeft: spacing.sm },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function GroupChatScreen() {
  return (
    <FeatureGate feature="organizations">
      <GroupChatScreenContent />
    </FeatureGate>
  );
}
