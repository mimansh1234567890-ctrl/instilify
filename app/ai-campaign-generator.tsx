import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput , Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { LinearGradient } from 'expo-linear-gradient';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

function AiCampaignGeneratorScreenContent() {
  const router = useRouter();
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<any>(null);

  const handleGenerate = () => {
    setGenerating(true);
    setTimeout(() => {
      setGenerating(false);
      setResult({
        name: 'The Future is Wireless: Audio Campaign',
        budget: '₹2,50,000',
        timeline: 'Sept 1 - Sept 30, 2026',
        platforms: ['Instagram', 'YouTube'],
        targetAudience: 'Tech enthusiasts, 18-35, Metro Cities',
        deliverables: [
          '1x YouTube Dedicated Review (5-8 mins)',
          '2x Instagram Reels (Unboxing + Lifestyle)',
          '3x Instagram Stories with Link (Spread over 2 weeks)'
        ],
        talkingPoints: [
          'Highlight the 50-hour battery life',
          'Demonstrate the active noise cancellation in a noisy environment',
          'Mention the early-bird discount code: AUDIO20'
        ]
      });
    }, 2000);
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>AI Campaign Builder</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        {!result ? (
          <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.xl }}>
            <View style={s.aiIconWrapper}>
              <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.aiIconGrad}>
                <Ionicons name="sparkles" size={32} color="#fff" />
              </LinearGradient>
            </View>
            <Text style={s.heroTitle}>Describe your campaign</Text>
            <Text style={s.heroDesc}>Tell AI about your product, budget, and goals. We'll instantly draft a comprehensive campaign brief and structure.</Text>

            <TextInput 
              style={s.promptInput} 
              placeholder="e.g. We are a new wireless headphones brand. Budget is around 2.5 Lakhs. We want tech creators on YouTube and IG to review it next month. Focus on noise cancellation."
              placeholderTextColor={palette.textGhost}
              multiline
              value={prompt}
              onChangeText={setPrompt}
            />

            <TouchableOpacity onPress={handleGenerate} style={s.generateBtn} disabled={prompt.length < 10 || generating}>
              <LinearGradient colors={prompt.length < 10 ? [palette.surfaceRaised, palette.surfaceRaised] : gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.generateBtnGrad}>
                <Text style={[s.generateBtnText, prompt.length < 10 && { color: palette.textGhost }]}>
                  {generating ? 'Drafting Campaign...' : 'Generate Magic Brief'}
                </Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg }}>
            <View style={s.successBanner}>
              <Ionicons name="checkmark-circle" size={20} color={palette.mint} />
              <Text style={s.successText}>Campaign draft generated successfully!</Text>
            </View>

            <View style={s.draftCard}>
              <Text style={s.draftTitle}>{result.name}</Text>
              
              <View style={s.metaGrid}>
                <View style={s.metaItem}>
                  <Text style={s.metaLabel}>Budget</Text>
                  <Text style={s.metaValue}>{result.budget}</Text>
                </View>
                <View style={s.metaItem}>
                  <Text style={s.metaLabel}>Timeline</Text>
                  <Text style={s.metaValue}>{result.timeline}</Text>
                </View>
                <View style={s.metaItem}>
                  <Text style={s.metaLabel}>Platforms</Text>
                  <Text style={s.metaValue}>{result.platforms.join(', ')}</Text>
                </View>
              </View>

              <Text style={s.sectionHeader}>Target Audience</Text>
              <Text style={s.bodyText}>{result.targetAudience}</Text>

              <Text style={s.sectionHeader}>Deliverables</Text>
              {result.deliverables.map((d: string, i: number) => (
                <Text key={i} style={s.bulletText}>• {d}</Text>
              ))}

              <Text style={s.sectionHeader}>Key Talking Points</Text>
              {result.talkingPoints.map((t: string, i: number) => (
                <Text key={i} style={s.bulletText}>• {t}</Text>
              ))}
            </View>

            <View style={s.actionRow}>
              <TouchableOpacity style={s.secondaryBtn} onPress={() => setResult(null)}>
                <Text style={s.secondaryBtnText}>Edit Prompt</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => Alert.alert('Publish Campaign', 'Ready to publish this AI-generated campaign?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Publish', onPress: () => showToast('success', 'Published', 'Campaign is now live!') }])} style={s.primaryBtn}>
                <Text style={s.primaryBtnText}>Publish Campaign</Text>
              </TouchableOpacity>
            </View>
          </View>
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
  aiIconWrapper: { alignItems: 'center', marginBottom: spacing.xl },
  aiIconGrad: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontSize: 24, fontWeight: '800', color: palette.text, textAlign: 'center', marginBottom: spacing.sm },
  heroDesc: { fontSize: 13, color: palette.textDim, textAlign: 'center', lineHeight: 20, marginBottom: spacing.xl },
  promptInput: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, minHeight: 150, textAlignVertical: 'top', fontSize: 15, color: palette.text, borderWidth: 1, borderColor: palette.border },
  generateBtn: { marginTop: spacing.xl, borderRadius: radius.lg, overflow: 'hidden' },
  generateBtnGrad: { paddingVertical: 16, alignItems: 'center' },
  generateBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  successBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: alpha(palette.mint, 0.1), padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: alpha(palette.mint, 0.2), marginBottom: spacing.lg },
  successText: { fontSize: 13, fontWeight: '600', color: palette.mint },
  draftCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  draftTitle: { fontSize: 20, fontWeight: '800', color: palette.text, marginBottom: spacing.lg },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.lg, paddingBottom: spacing.lg, borderBottomWidth: 1, borderBottomColor: palette.border },
  metaItem: { width: '45%' },
  metaLabel: { fontSize: 10, color: palette.textGhost, textTransform: 'uppercase', marginBottom: 4 },
  metaValue: { fontSize: 13, fontWeight: '600', color: palette.text },
  sectionHeader: { fontSize: 14, fontWeight: '700', color: palette.text, marginTop: spacing.lg, marginBottom: spacing.sm },
  bodyText: { fontSize: 13, color: palette.textDim },
  bulletText: { fontSize: 13, color: palette.textDim, marginBottom: 4, paddingLeft: 4 },
  actionRow: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xl },
  secondaryBtn: { flex: 1, paddingVertical: 14, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border, alignItems: 'center' },
  secondaryBtnText: { fontSize: 14, fontWeight: '700', color: palette.text },
  primaryBtn: { flex: 2, paddingVertical: 14, borderRadius: radius.md, backgroundColor: palette.primary, alignItems: 'center' },
  primaryBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */

export default function AiCampaignGeneratorScreen() {
  return (
    <FeatureGate feature="ai">
      <AiCampaignGeneratorScreenContent />
    </FeatureGate>
  );
}
