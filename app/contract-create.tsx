import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { LinearGradient } from 'expo-linear-gradient';
import { showToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { toMinor } from '@/lib/money';
import { ScreenTitle } from '@/components/ScreenTitle';

function ContractCreateScreenContent() {
  const router = useRouter();
  const { creatorId: paramCreatorId, campaignId: paramCampaignId } = useLocalSearchParams<{
    creatorId?: string;
    campaignId?: string;
  }>();

  const [step, setStep] = useState(1);
  const [creatorId, setCreatorId] = useState(paramCreatorId ?? '');
  const [campaignId, setCampaignId] = useState(paramCampaignId ?? '');
  const [title, setTitle] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);

  const handleCreate = async () => {
    if (!creatorId.trim()) {
      showToast('error', 'Missing', 'Creator ID is required');
      return;
    }
    if (!title.trim()) {
      showToast('error', 'Missing', 'Contract title is required');
      return;
    }
    if (!content.trim()) {
      showToast('error', 'Missing', 'Contract content is required');
      return;
    }
    const amount = parseInt(totalAmount) || 0;
    if (amount <= 0) {
      showToast('error', 'Invalid', 'Enter a valid amount');
      return;
    }

    setSending(true);
    try {
      const contract = await api.createContract({
        creatorId: creatorId.trim(),
        title: title.trim(),
        content: content.trim(),
        // Through toMinor, which rounds — `amount * 100` on 1234.565 gives a
        // fractional paisa, and a contract total is not a place for one.
        totalAmount: toMinor(amount),
        campaignId: campaignId.trim() || undefined,
      });
      showToast('success', 'Created', 'Contract draft created');
      // Send it immediately
      try {
        await api.sendContract(contract.id);
        showToast('success', 'Sent', 'Contract sent to creator');
      } catch {
        showToast('info', 'Draft Saved', 'Contract created as draft — send it manually');
      }
      router.back();
    } catch (err: any) {
      showToast('error', 'Failed', err.message ?? 'Could not create contract');
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Close"><Ionicons name="close" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>New Contract</ScreenTitle>
        <View style={{ width: 36 }} />
      </View>

      {/* Progress */}
      <View style={s.progressRow}>
        {[1, 2, 3].map(i => (
          <View key={i} style={[s.progressStep, { backgroundColor: i <= step ? palette.primary : palette.surfaceRaised }]} />
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        {step === 1 && (
          <View style={s.stepContent}>
            <Text style={s.stepTitle}>Who is this contract for?</Text>
            <View style={s.inputGroup}>
              <Text style={s.label}>Creator ID</Text>
              <TextInput style={s.input} value={creatorId} onChangeText={setCreatorId} placeholder="Paste creator user ID" placeholderTextColor={palette.textGhost} autoCapitalize="none" />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.label}>Campaign ID (optional)</Text>
              <TextInput style={s.input} value={campaignId} onChangeText={setCampaignId} placeholder="Link to a campaign" placeholderTextColor={palette.textGhost} autoCapitalize="none" />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.label}>Contract Title</Text>
              <TextInput style={s.input} value={title} onChangeText={setTitle} placeholder="e.g. Summer Fashion Collab" placeholderTextColor={palette.textGhost} />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.label}>Total Contract Value (₹)</Text>
              <TextInput style={s.input} value={totalAmount} onChangeText={setTotalAmount} placeholder="₹" keyboardType="numeric" placeholderTextColor={palette.textGhost} />
            </View>
          </View>
        )}

        {step === 2 && (
          <View style={s.stepContent}>
            <Text style={s.stepTitle}>Terms & Deliverables</Text>
            <Text style={s.label}>Write the contract terms, deliverables, timeline, exclusivity, and payment schedule.</Text>
            <TextInput
              style={s.textArea}
              multiline
              value={content}
              onChangeText={setContent}
              placeholder={"e.g.\n\nDeliverables:\n• 2x Instagram Reels (15-30s)\n• 1x Instagram Story set\n• Due date: August 15, 2026\n\nPayment:\n• 50% advance upon signing\n• 50% upon publication\n\nExclusivity:\n• 30 days in Sportswear category"}
              placeholderTextColor={palette.textGhost}
            />
          </View>
        )}

        {step === 3 && (
          <View style={s.stepContent}>
            <Text style={s.stepTitle}>Review</Text>
            <View style={s.draftCard}>
              <View style={s.draftHeader}><Text style={s.draftTitle}>Contract</Text></View>
              <Text style={s.draftText}>Title: {title || '(untitled)'}</Text>
              <Text style={[s.draftText, { marginTop: spacing.xs }]}>Value: ₹{parseInt(totalAmount || '0').toLocaleString('en-IN')}</Text>
            </View>
            <View style={s.draftCard}>
              <View style={s.draftHeader}><Text style={s.draftTitle}>Terms</Text><Ionicons name="create-outline" size={16} color={palette.textDim} /></View>
              <Text style={s.draftText}>{content || '(no terms entered)'}</Text>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Footer Nav */}
      <View style={s.footer}>
        {step > 1 && (
          <PressableScale onPress={() => setStep(step - 1)} style={s.footerBtnOutline}>
            <Text style={s.footerBtnOutlineText}>Back</Text>
          </PressableScale>
        )}
        <PressableScale
          onPress={() => step === 3 ? handleCreate() : setStep(step + 1)}
          disabled={sending}
          style={[s.footerBtn, { flex: 1, opacity: sending ? 0.6 : 1 }]}
        >
          <Text style={s.footerBtnText}>
            {step === 3 ? (sending ? 'Creating…' : 'Create & Send') : 'Next'}
          </Text>
        </PressableScale>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  progressRow: { flexDirection: 'row', gap: spacing.xs, paddingHorizontal: spacing.lg, marginBottom: spacing.xl },
  progressStep: { flex: 1, height: 4, borderRadius: 2 },
  stepContent: { paddingHorizontal: spacing.lg },
  stepTitle: { fontSize: 24, fontWeight: '800', color: palette.text, marginBottom: spacing.xl },
  inputGroup: { marginBottom: spacing.lg },
  label: { fontSize: 12, fontWeight: '600', color: palette.textDim, marginBottom: spacing.sm },
  input: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, fontSize: 15, color: palette.text, borderWidth: 1, borderColor: palette.border },
  textArea: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, fontSize: 15, color: palette.text, borderWidth: 1, borderColor: palette.border, minHeight: 200, textAlignVertical: 'top' },
  draftCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.md },
  draftHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  draftTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  draftText: { fontSize: 13, color: palette.textDim, lineHeight: 22 },
  footer: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', gap: spacing.md, padding: spacing.lg, backgroundColor: palette.bg, borderTopWidth: 1, borderTopColor: palette.border },
  footerBtn: { backgroundColor: palette.primary, paddingVertical: spacing.lg, borderRadius: radius.lg, alignItems: 'center' },
  footerBtnText: { fontSize: 16, fontWeight: '700', color: palette.onPrimary },
  footerBtnOutline: { flex: 1, backgroundColor: 'transparent', paddingVertical: spacing.lg, borderRadius: radius.lg, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  footerBtnOutlineText: { fontSize: 16, fontWeight: '700', color: palette.text },
});

export default function ContractCreateScreen() {
  return <ContractCreateScreenContent />;
}
