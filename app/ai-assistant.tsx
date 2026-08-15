import React, { useState, useRef, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput,
  Dimensions, KeyboardAvoidingView, Platform, Animated, FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  actions?: { label: string; icon: string }[];
};

const SUGGESTIONS = [
  { icon: 'rocket-outline', label: 'Build a campaign', prompt: 'Help me create a new Instagram campaign for my fashion brand targeting Gen Z' },
  { icon: 'people-outline', label: 'Find creators', prompt: 'Find me top fashion creators in Mumbai with 100K+ followers and high engagement' },
  { icon: 'analytics-outline', label: 'Analyze performance', prompt: 'Analyze my campaign performance this month and suggest improvements' },
  { icon: 'cash-outline', label: 'Pricing strategy', prompt: 'What should I budget for a micro-influencer campaign on Instagram?' },
  { icon: 'document-text-outline', label: 'Draft contract', prompt: 'Draft a standard influencer collaboration contract for my upcoming campaign' },
  { icon: 'create-outline', label: 'Write captions', prompt: 'Write 5 engaging Instagram captions for a summer fashion collection launch' },
];

const INITIAL_MESSAGES: Message[] = [
  {
    id: '0',
    role: 'assistant',
    content: "Hey! I'm Instilify AI — your personal creator commerce assistant. I can help you build campaigns, find creators, analyze data, draft contracts, and much more.\n\nWhat would you like to do today?",
    timestamp: new Date(),
    actions: [
      { label: 'Build Campaign', icon: 'rocket' },
      { label: 'Find Creators', icon: 'search' },
      { label: 'View Analytics', icon: 'analytics' },
    ],
  },
];

function MessageBubble({ message }: { message: Message }) {
  const isUser = message.role === 'user';

  return (
    <View style={[s.msgRow, isUser && s.msgRowUser]}>
      {!isUser && (
        <LinearGradient colors={gradients.brand} style={s.aiAvatar}>
          <Ionicons name="sparkles" size={14} color="#fff" />
        </LinearGradient>
      )}
      <View style={[s.bubble, isUser ? s.bubbleUser : s.bubbleAI]}>
        <Text style={[s.bubbleText, isUser && s.bubbleTextUser]}>{message.content}</Text>
        {message.actions ? (
          <View style={s.actionRow}>
            {message.actions.map((action, i) => (
              <TouchableOpacity onPress={() => notReady('Quick action')} key={i} style={s.actionChip}>
                <Ionicons name={action.icon as any} size={14} color={palette.primary} />
                <Text style={s.actionChipText}>{action.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function TypingIndicator() {
  const dot1 = useRef(new Animated.Value(0.3)).current;
  const dot2 = useRef(new Animated.Value(0.3)).current;
  const dot3 = useRef(new Animated.Value(0.3)).current;

  React.useEffect(() => {
    const animate = (dot: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(dot, { toValue: 1, duration: 400, useNativeDriver: true }),
          Animated.timing(dot, { toValue: 0.3, duration: 400, useNativeDriver: true }),
        ])
      );
    const a1 = animate(dot1, 0);
    const a2 = animate(dot2, 200);
    const a3 = animate(dot3, 400);
    a1.start(); a2.start(); a3.start();
    return () => { a1.stop(); a2.stop(); a3.stop(); };
  }, []);

  return (
    <View style={[s.msgRow]}>
      <LinearGradient colors={gradients.brand} style={s.aiAvatar}>
        <Ionicons name="sparkles" size={14} color="#fff" />
      </LinearGradient>
      <View style={[s.bubble, s.bubbleAI, { flexDirection: 'row', gap: 6, paddingVertical: 14 }]}>
        {[dot1, dot2, dot3].map((dot, i) => (
          <Animated.View key={i} style={[s.typingDot, { opacity: dot }]} />
        ))}
      </View>
    </View>
  );
}

function AIAssistantScreenContent() {
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);
  const [messages, setMessages] = useState<Message[]>(INITIAL_MESSAGES);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);

  const sendMessage = useCallback((text: string) => {
    if (!text.trim()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: text.trim(),
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setTyping(true);

    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);

    // Simulate AI response
    setTimeout(() => {
      const aiMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: getAIResponse(text),
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, aiMsg]);
      setTyping(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    }, 1500 + Math.random() * 1000);
  }, []);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.headerIcon}>
            <Ionicons name="sparkles" size={14} color="#fff" />
          </LinearGradient>
          <View>
            <Text style={s.headerTitle}>Instilify AI</Text>
            <Text style={s.headerSub}>Always available</Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => notReady('More options')} style={s.backBtn}>
          <Ionicons name="ellipsis-horizontal" size={20} color={palette.text} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        {/* Messages */}
        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={s.messageList}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        >
          {/* Suggestions (shown when few messages) */}
          {messages.length <= 1 && (
            <View style={s.suggestionsWrap}>
              <Text style={s.suggestionsTitle}>Quick Actions</Text>
              <View style={s.suggestionsGrid}>
                {SUGGESTIONS.map((sug, i) => (
                  <TouchableOpacity
                    key={i}
                    style={s.suggestionCard}
                    activeOpacity={0.7}
                    onPress={() => sendMessage(sug.prompt)}
                  >
                    <Ionicons name={sug.icon as any} size={20} color={palette.primary} />
                    <Text style={s.suggestionLabel}>{sug.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {messages.map(msg => (
            <MessageBubble key={msg.id} message={msg} />
          ))}
          {typing && <TypingIndicator />}
        </ScrollView>

        {/* Input */}
        <View style={s.inputBar}>
          <TouchableOpacity onPress={() => notReady('Create')} style={s.attachBtn}>
            <Ionicons name="add-circle-outline" size={24} color={palette.textDim} />
          </TouchableOpacity>
          <View style={s.inputWrap}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder="Ask Instilify AI..."
              placeholderTextColor={palette.textGhost}
              style={s.input}
              multiline
              maxLength={2000}
              returnKeyType="send"
              onSubmitEditing={() => sendMessage(input)}
            />
          </View>
          <TouchableOpacity
            onPress={() => sendMessage(input)}
            disabled={!input.trim()}
            style={s.sendBtn}
          >
            <LinearGradient
              colors={input.trim() ? gradients.brand : [palette.surfaceHigh, palette.surfaceHigh]}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={s.sendBtnGrad}
            >
              <Ionicons name="arrow-up" size={18} color={input.trim() ? '#fff' : palette.textGhost} />
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function getAIResponse(input: string): string {
  const lower = input.toLowerCase();
  if (lower.includes('campaign') || lower.includes('create'))
    return "Great choice! I'll help you build a campaign. Here's what I recommend:\n\n📋 **Campaign Setup**\n• Platform: Instagram Reels + Stories\n• Duration: 4-6 weeks\n• Budget: ₹2-5L for 5-10 creators\n• Target: 18-34 age group\n\n🎯 **Next Steps**\n1. Define your campaign objective\n2. Set your budget range\n3. I'll match you with ideal creators\n\nWant me to start building this campaign?";
  if (lower.includes('creator') || lower.includes('find') || lower.includes('influencer'))
    return "I found 12 creators matching your criteria! Here are the top 3:\n\n⭐ **@priya_creates** — 1.2M followers, 4.8% engagement\n💰 Rate: ₹50K/post · Fashion & Lifestyle\n\n⭐ **@stylebyrahul** — 890K followers, 5.2% engagement\n💰 Rate: ₹35K/post · Fashion & Tech\n\n⭐ **@desiglam_** — 650K followers, 6.1% engagement\n💰 Rate: ₹25K/post · Beauty & Fashion\n\nWant me to send proposals to any of them?";
  if (lower.includes('analytic') || lower.includes('performance') || lower.includes('report'))
    return "📊 **This Month's Performance**\n\n• Total Reach: 2.4M (+18% vs last month)\n• Engagement Rate: 5.2% (Industry avg: 3.1%)\n• Campaigns Active: 4\n• ROI: 340% average\n• Best Performer: @priya_creates (12K saves on summer reel)\n\n💡 **AI Insight**: Your fashion campaigns outperform beauty by 23%. Consider allocating more budget to fashion creators.\n\nWant me to generate a detailed PDF report?";
  if (lower.includes('price') || lower.includes('budget') || lower.includes('cost'))
    return "💰 **Pricing Guide (India Market 2026)**\n\n**Nano (1K-10K)**\n• Instagram Post: ₹2K-5K\n• Reel: ₹3K-8K\n\n**Micro (10K-100K)**\n• Instagram Post: ₹5K-25K\n• Reel: ₹10K-50K\n\n**Macro (100K-1M)**\n• Instagram Post: ₹25K-1L\n• Reel: ₹50K-2L\n\n**Mega (1M+)**\n• Instagram Post: ₹1L-5L\n• Reel: ₹2L-10L\n\n💡 **AI Tip**: Micro-influencers (10K-100K) typically deliver the best ROI with 3-5x higher engagement rates.";
  if (lower.includes('contract') || lower.includes('agreement'))
    return "📝 I'll draft a contract for you. Here's the template:\n\n**INFLUENCER COLLABORATION AGREEMENT**\n\n1. **Scope of Work**: 3 Instagram Reels + 2 Stories\n2. **Timeline**: 30 days from signing\n3. **Compensation**: ₹50,000 total\n4. **Payment**: 50% upfront via escrow, 50% on approval\n5. **Content Rights**: Brand usage for 6 months\n6. **Exclusivity**: 30 days, same category\n7. **Revisions**: Up to 2 rounds included\n\nWant me to customize this and send it for e-signature?";
  if (lower.includes('caption') || lower.includes('write'))
    return "✍️ Here are 5 captions for your summer collection:\n\n1. \"Summer called, and we answered 🌊☀️ New drops that hit different. Link in bio 🛍️\"\n\n2. \"POV: You found your entire summer wardrobe in one place ✨ #SummerVibes\"\n\n3. \"Hot girl summer starts with [Brand]. New collection out now → link in bio 🔥\"\n\n4. \"Obsessed with these summer tones 🧡 Which one are you? Drop a 1, 2, or 3!\"\n\n5. \"That summer feeling in every thread 🌅 Shop the collection — link in bio\"\n\nWant me to adjust the tone or create more variations?";
  return "I understand! Let me help you with that.\n\nHere's what I can do:\n\n🚀 **Campaign Management** — Build, launch, and optimize\n👥 **Creator Discovery** — AI-powered matching\n📊 **Analytics** — Real-time insights and reports\n💰 **Pricing** — Market rate intelligence\n📝 **Contracts** — Auto-generated agreements\n✍️ **Content** — Caption writing and brief creation\n\nJust tell me what you need, and I'll handle the rest!";
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderBottomWidth: 1, borderBottomColor: palette.border,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  headerCenter: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headerIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '700', color: palette.text },
  headerSub: { fontSize: 11, color: palette.mint },
  messageList: { padding: spacing.lg, paddingBottom: 20 },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginBottom: spacing.md },
  msgRowUser: { flexDirection: 'row-reverse' },
  aiAvatar: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  bubble: { maxWidth: width * 0.75, borderRadius: radius.xl, padding: spacing.lg },
  bubbleAI: {
    backgroundColor: palette.surfaceRaised, borderBottomLeftRadius: 4,
    borderWidth: 1, borderColor: palette.border,
  },
  bubbleUser: {
    backgroundColor: palette.primary, borderBottomRightRadius: 4,
  },
  bubbleText: { fontSize: 14, color: palette.text, lineHeight: 22 },
  bubbleTextUser: { color: '#fff' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  actionChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 6,
    backgroundColor: alpha(palette.primary, 0.1), borderRadius: radius.pill,
    borderWidth: 1, borderColor: alpha(palette.primary, 0.2),
  },
  actionChipText: { fontSize: 12, fontWeight: '600', color: palette.primary },
  typingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.textDim },
  suggestionsWrap: { marginBottom: spacing.xl },
  suggestionsTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: spacing.md,
  },
  suggestionsGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm,
  },
  suggestionCard: {
    width: (width - spacing.lg * 2 - spacing.sm) / 2 - 1,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, alignItems: 'center', gap: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  suggestionLabel: { fontSize: 12, fontWeight: '600', color: palette.textMuted, textAlign: 'center' },
  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderTopWidth: 1, borderTopColor: palette.border,
    backgroundColor: palette.bg,
  },
  attachBtn: { paddingBottom: 4 },
  inputWrap: {
    flex: 1, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.xl, paddingHorizontal: spacing.lg,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
    borderWidth: 1, borderColor: palette.border,
    maxHeight: 120,
  },
  input: { fontSize: 14, color: palette.text, maxHeight: 100 },
  sendBtn: {},
  sendBtnGrad: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});

/**
 * Gated: no backend behind it. See `lib/features.ts`.
 */
export default function AIAssistantScreen() {
  return (
    <FeatureGate feature="aiAssistant">
      <AIAssistantScreenContent />
    </FeatureGate>
  );
}
