import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { copyText } from '@/lib/actions';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { showToast } from '@/components/Toast';

function CaptionGeneratorScreenContent() {
  const router = useRouter();
  const [prompt, setPrompt] = useState('');
  const [tone, setTone] = useState('casual');
  const [platform, setPlatform] = useState('instagram');
  const [generating, setGenerating] = useState(false);
  const [captions, setCaptions] = useState<string[]>([]);

  const tones = [
    { key: 'casual', label: 'Casual', icon: 'happy-outline' as const, color: palette.primary },
    { key: 'professional', label: 'Professional', icon: 'briefcase-outline' as const, color: palette.blue },
    { key: 'witty', label: 'Witty', icon: 'chatbubble-ellipses-outline' as const, color: palette.amber },
    { key: 'inspiring', label: 'Inspiring', icon: 'sparkles-outline' as const, color: palette.mint },
    { key: 'bold', label: 'Bold', icon: 'flame-outline' as const, color: palette.danger },
  ];

  const platforms = [
    { key: 'instagram', label: 'Instagram', icon: 'logo-instagram' },
    { key: 'youtube', label: 'YouTube', icon: 'logo-youtube' },
    { key: 'tiktok', label: 'TikTok', icon: 'logo-tiktok' },
    { key: 'linkedin', label: 'LinkedIn', icon: 'logo-linkedin' },
  ];

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      Toast.show({ type: 'error', text1: 'Prompt required' });
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setGenerating(true);
    try {
      const res = await api.generateAICaptions({
        topic: prompt,
        tone,
        platforms: [platform],
      });
      // Just showing one for now, backend generates one
      setCaptions([res.caption]);
    } catch (err: any) {
      Toast.show({ type: 'error', text1: 'Failed to generate captions', text2: err.message });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Caption AI</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Prompt */}
        <Text style={s.sectionTitle}>What's your post about?</Text>
        <View style={s.promptCard}>
          <TextInput style={s.promptInput} placeholder="e.g., Summer workout reel with Nike gear, showing morning routine..." placeholderTextColor={palette.textGhost} value={prompt} onChangeText={setPrompt} multiline />
        </View>

        {/* Platform */}
        <Text style={s.sectionTitle}>Platform</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {platforms.map(p => (
            <PressableScale key={p.key} onPress={() => setPlatform(p.key)} style={[s.platformChip, platform === p.key && s.platformChipActive]}>
              <Ionicons name={p.icon as any} size={14} color={platform === p.key ? palette.primary : palette.textDim} />
              <Text style={[s.platformText, platform === p.key && { color: palette.primary }]}>{p.label}</Text>
            </PressableScale>
          ))}
        </ScrollView>

        {/* Tone */}
        <Text style={s.sectionTitle}>Tone</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {tones.map(t => (
            <PressableScale key={t.key} onPress={() => setTone(t.key)} style={[s.toneChip, tone === t.key && { borderColor: t.color, backgroundColor: alpha(t.color, 0.08) }]}>
              <Ionicons name={t.icon} size={14} color={tone === t.key ? t.color : palette.textDim} />
              <Text style={[s.toneText, tone === t.key && { color: t.color }]}>{t.label}</Text>
            </PressableScale>
          ))}
        </ScrollView>

        {/* Generate Button */}
        <PressableScale onPress={handleGenerate} style={{ marginHorizontal: spacing.lg, marginTop: spacing.xl, borderRadius: radius.lg, overflow: 'hidden' }}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.generateBtn}>
            <Ionicons name="sparkles" size={18} color={palette.onPrimary} />
            <Text style={s.generateBtnText}>{generating ? 'Generating...' : 'Generate Captions'}</Text>
          </LinearGradient>
        </PressableScale>

        {/* Results */}
        {captions.length > 0 && (
          <>
            <Text style={s.sectionTitle}>Generated Captions</Text>
            <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
              {captions.map((caption, i) => (
                <View key={i} style={s.captionCard}>
                  <View style={s.captionHeader}>
                    <Text style={s.captionNumber}>Option {i + 1}</Text>
                    <View style={s.captionActions}>
                      <PressableScale onPress={() => copyText(caption)} style={s.captionAction}><Ionicons name="copy-outline" size={14} color={palette.primary} /></PressableScale>
                      <PressableScale onPress={() => { copyText(caption); showToast('success', 'Copied', 'Caption copied — paste and edit anywhere.'); }} style={s.captionAction}><Ionicons name="create-outline" size={14} color={palette.amber} /></PressableScale>
                      <PressableScale onPress={() => { copyText(caption); showToast('success', 'Saved', 'Caption copied to clipboard.'); }} style={s.captionAction}><Ionicons name="heart-outline" size={14} color={palette.pink} /></PressableScale>
                    </View>
                  </View>
                  <Text style={s.captionText}>{caption}</Text>
                  <View style={s.captionMeta}>
                    <Text style={s.metaText}>{caption.length} chars</Text>
                    <Text style={s.metaText}>{caption.split('#').length - 1} hashtags</Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.sm },
  promptCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  promptInput: { padding: spacing.lg, fontSize: 14, color: palette.text, minHeight: 80, textAlignVertical: 'top' },
  platformChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  platformChipActive: { borderColor: palette.primary, backgroundColor: alpha(palette.primary, 0.08) },
  platformText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  toneChip: { paddingHorizontal: 14, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  toneText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  generateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.lg, borderRadius: radius.lg },
  generateBtnText: { fontSize: 15, fontWeight: '700', color: palette.onPrimary },
  captionCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  captionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  captionNumber: { fontSize: 11, fontWeight: '700', color: palette.primary },
  captionActions: { flexDirection: 'row', gap: spacing.sm },
  captionAction: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  captionText: { fontSize: 13, color: palette.text, lineHeight: 20 },
  captionMeta: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  metaText: { fontSize: 10, color: palette.textGhost },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function CaptionGeneratorScreen() {
  return (
          <CaptionGeneratorScreenContent />

  );
}
