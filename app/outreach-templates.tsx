import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { copyText, notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const TEMPLATES = [
  { id: '1', name: 'Cold Pitch - Fashion', subject: 'Collab Inquiry: [MyName] x [BrandName]', usage: 45, successRate: '28%' },
  { id: '2', name: 'Rate Card Response', subject: 'Re: Campaign Details - Rates Inside', usage: 112, successRate: '65%' },
  { id: '3', name: 'Follow-up (After 1 week)', subject: 'Checking in: [Campaign Name]', usage: 89, successRate: '15%' },
  { id: '4', name: 'Content Delivery', subject: 'Draft Content for Approval: [Campaign]', usage: 204, successRate: '98%' },
];

function OutreachTemplatesScreenContent() {
  const router = useRouter();

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Email Templates</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* AI Generator CTA */}
        <TouchableOpacity onPress={() => notReady('AI assist')} style={s.aiCtaCard}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.aiCtaGrad}>
            <Ionicons name="sparkles" size={24} color="#fff" />
            <View style={{ flex: 1 }}>
              <Text style={s.aiCtaTitle}>Generate with AI</Text>
              <Text style={s.aiCtaDesc}>Describe your pitch and let AI write the perfect email.</Text>
            </View>
            <Ionicons name="arrow-forward" size={20} color="#fff" />
          </LinearGradient>
        </TouchableOpacity>

        {/* Templates List */}
        <View style={s.sectionHeader}>
          <Text style={s.sectionTitle}>Saved Templates</Text>
          <TouchableOpacity onPress={() => notReady('Create template')}><Text style={s.addText}>+ Create Manual</Text></TouchableOpacity>
        </View>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
          {TEMPLATES.map(t => (
            <View key={t.id} style={s.templateCard}>
              <View style={s.tempHeader}>
                <View style={s.tempIcon}><Ionicons name="mail" size={16} color={palette.primary} /></View>
                <Text style={s.tempName}>{t.name}</Text>
                <TouchableOpacity onPress={() => copyText('Instilify')}><Ionicons name="copy-outline" size={16} color={palette.textDim} /></TouchableOpacity>
              </View>
              <View style={s.tempBody}>
                <Text style={s.subjLabel}>Subject</Text>
                <Text style={s.subjText}>{t.subject}</Text>
              </View>
              <View style={s.tempFooter}>
                <View style={s.statItem}>
                  <Ionicons name="paper-plane-outline" size={12} color={palette.textGhost} />
                  <Text style={s.statText}>Used {t.usage} times</Text>
                </View>
                <View style={s.statItem}>
                  <Ionicons name="analytics-outline" size={12} color={palette.mint} />
                  <Text style={[s.statText, { color: palette.mint }]}>{t.successRate} Response Rate</Text>
                </View>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  aiCtaCard: { marginHorizontal: spacing.lg, marginBottom: spacing.xl, borderRadius: radius.lg, overflow: 'hidden' },
  aiCtaGrad: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, gap: spacing.md },
  aiCtaTitle: { fontSize: 16, fontWeight: '700', color: '#fff' },
  aiCtaDesc: { fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 2 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  addText: { fontSize: 12, color: palette.primary, fontWeight: '600' },
  templateCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  tempHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  tempIcon: { width: 28, height: 28, borderRadius: 8, backgroundColor: alpha(palette.primary, 0.1), alignItems: 'center', justifyContent: 'center' },
  tempName: { flex: 1, fontSize: 14, fontWeight: '700', color: palette.text },
  tempBody: { backgroundColor: palette.surfaceHigh, padding: spacing.md, borderRadius: radius.md, marginBottom: spacing.md },
  subjLabel: { fontSize: 10, color: palette.textGhost, textTransform: 'uppercase', marginBottom: 4 },
  subjText: { fontSize: 13, color: palette.text, fontWeight: '500' },
  tempFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: palette.border, paddingTop: spacing.sm },
  statItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statText: { fontSize: 11, color: palette.textDim },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */
export default function OutreachTemplatesScreen() {
  return (
    <FeatureGate feature="crmContacts">
      <OutreachTemplatesScreenContent />
    </FeatureGate>
  );
}
