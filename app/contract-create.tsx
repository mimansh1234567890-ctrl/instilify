import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { LinearGradient } from 'expo-linear-gradient';
import { FeatureGate } from '@/components/FeatureGate';

function ContractCreateScreenContent() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [generating, setGenerating] = useState(false);

  const handleGenerate = () => {
    setGenerating(true);
    setTimeout(() => {
      setGenerating(false);
      setStep(3); // skip to review
    }, 1500);
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="close" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>New Contract</Text>
        <View style={{ width: 36 }} />
      </View>

      {/* Progress */}
      <View style={s.progressRow}>
        {[1,2,3].map(i => (
          <View key={i} style={[s.progressStep, { backgroundColor: i <= step ? palette.primary : palette.surfaceRaised }]} />
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        {step === 1 && (
          <View style={s.stepContent}>
            <Text style={s.stepTitle}>Who is this contract for?</Text>
            <View style={s.inputGroup}>
              <Text style={s.label}>Brand / Client Name</Text>
              <TextInput style={s.input} placeholder="e.g. Nike India" placeholderTextColor={palette.textGhost} />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.label}>Campaign Name</Text>
              <TextInput style={s.input} placeholder="e.g. Summer Fitness 2026" placeholderTextColor={palette.textGhost} />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.label}>Total Contract Value (INR)</Text>
              <TextInput style={s.input} placeholder="₹" keyboardType="numeric" placeholderTextColor={palette.textGhost} />
            </View>
          </View>
        )}

        {step === 2 && (
          <View style={s.stepContent}>
            <Text style={s.stepTitle}>Deliverables & Terms</Text>
            <View style={s.aiPromptCard}>
              <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.aiPromptIcon}>
                <Ionicons name="sparkles" size={16} color="#fff" />
              </LinearGradient>
              <View style={{ flex: 1 }}>
                <Text style={s.aiPromptTitle}>Auto-generate with AI</Text>
                <Text style={s.aiPromptDesc}>Describe the deal in plain English and we'll draft the legal clauses.</Text>
              </View>
            </View>

            <TextInput style={s.textArea} multiline placeholder="e.g. I will post 2 Instagram Reels and 1 Story by August 15. They will pay ₹1L total, 50% advance and 50% on completion. I need 2 rounds of review." placeholderTextColor={palette.textGhost} />

            <TouchableOpacity onPress={handleGenerate} style={s.generateBtn}>
              <Text style={s.generateBtnText}>{generating ? 'Drafting...' : 'Draft Legal Clauses'}</Text>
            </TouchableOpacity>
          </View>
        )}

        {step === 3 && (
          <View style={s.stepContent}>
            <Text style={s.stepTitle}>Review Draft</Text>
            <View style={s.draftCard}>
              <View style={s.draftHeader}><Text style={s.draftTitle}>Deliverables</Text><Ionicons name="create-outline" size={16} color={palette.textDim} /></View>
              <Text style={s.draftText}>• 2x Instagram Reels (15-30s){'\n'}• 1x Instagram Story (Set of 3 frames){'\n'}• Due date: August 15, 2026</Text>
            </View>
            <View style={s.draftCard}>
              <View style={s.draftHeader}><Text style={s.draftTitle}>Payment Terms</Text><Ionicons name="create-outline" size={16} color={palette.textDim} /></View>
              <Text style={s.draftText}>• Total Value: ₹1,00,000 + GST{'\n'}• 50% Advance (₹50,000) upon signing{'\n'}• 50% Final (₹50,000) upon publication</Text>
            </View>
            <View style={s.draftCard}>
              <View style={s.draftHeader}><Text style={s.draftTitle}>Exclusivity</Text><Ionicons name="create-outline" size={16} color={palette.textDim} /></View>
              <Text style={s.draftText}>• 30 days exclusivity in the Sportswear category following the final post date.</Text>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Footer Nav */}
      <View style={s.footer}>
        {step > 1 && (
          <TouchableOpacity onPress={() => setStep(step - 1)} style={s.footerBtnOutline}>
            <Text style={s.footerBtnOutlineText}>Back</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => step === 3 ? router.back() : setStep(step + 1)} style={[s.footerBtn, { flex: 1 }]}>
          <Text style={s.footerBtnText}>{step === 3 ? 'Send for Signature' : 'Next'}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  progressRow: { flexDirection: 'row', gap: 4, paddingHorizontal: spacing.lg, marginBottom: spacing.xl },
  progressStep: { flex: 1, height: 4, borderRadius: 2 },
  stepContent: { paddingHorizontal: spacing.lg },
  stepTitle: { fontSize: 24, fontWeight: '800', color: palette.text, marginBottom: spacing.xl },
  inputGroup: { marginBottom: spacing.lg },
  label: { fontSize: 12, fontWeight: '600', color: palette.textDim, marginBottom: 8 },
  input: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, fontSize: 15, color: palette.text, borderWidth: 1, borderColor: palette.border },
  aiPromptCard: { flexDirection: 'row', gap: spacing.md, backgroundColor: alpha(palette.primary, 0.1), borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: alpha(palette.primary, 0.2), marginBottom: spacing.lg },
  aiPromptIcon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  aiPromptTitle: { fontSize: 14, fontWeight: '700', color: palette.primary },
  aiPromptDesc: { fontSize: 11, color: palette.textDim, marginTop: 4, lineHeight: 16 },
  textArea: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, fontSize: 15, color: palette.text, borderWidth: 1, borderColor: palette.border, minHeight: 150, textAlignVertical: 'top' },
  generateBtn: { backgroundColor: palette.surfaceHigh, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', marginTop: spacing.md },
  generateBtnText: { fontSize: 14, fontWeight: '700', color: palette.primary },
  draftCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.md },
  draftHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  draftTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  draftText: { fontSize: 13, color: palette.textDim, lineHeight: 22 },
  footer: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', gap: spacing.md, padding: spacing.lg, backgroundColor: palette.bg, borderTopWidth: 1, borderTopColor: palette.border },
  footerBtn: { backgroundColor: palette.primary, paddingVertical: 16, borderRadius: radius.lg, alignItems: 'center' },
  footerBtnText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  footerBtnOutline: { flex: 1, backgroundColor: 'transparent', paddingVertical: 16, borderRadius: radius.lg, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  footerBtnOutlineText: { fontSize: 16, fontWeight: '700', color: palette.text },
});

/**
 * Gated: this wizard saved nothing. See `lib/features.ts`.
 */

export default function ContractCreateScreen() {
  return (
    <FeatureGate feature="contractCreate">
      <ContractCreateScreenContent />
    </FeatureGate>
  );
}
