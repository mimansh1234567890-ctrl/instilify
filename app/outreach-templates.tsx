import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { copyText } from '@/lib/actions';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

function OutreachTemplatesScreenContent() {
  const router = useRouter();
  const [templates, setTemplates] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [showModal, setShowModal] = useState(false);
  const [newTemplate, setNewTemplate] = useState({ name: '', subject: '', body: '', category: 'custom' });

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getTemplates();
          /* `/crm/templates` returns a bare array, not `{ templates }`, so
             this read undefined and showed nothing — while the endpoint was
             serving a real set of outreach templates the whole time. */
          setTemplates(Array.isArray(res) ? res : (res?.templates ?? []));
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load templates', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Email Templates" />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* AI Generator CTA */}
        {/* The largest thing on this screen said "Generate with AI — describe
            your pitch and let AI write the perfect email", and toasted
            "coming in the next update". No email generator exists. The
            assistant does, at POST /chat/ai, and it can help draft one — so
            the card goes there and says that instead of promising a feature
            nothing is building. */}
        <PressableScale onPress={() => router.push('/ai-assistant')} style={s.aiCtaCard}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.aiCtaGrad}>
            <Ionicons name="chatbubbles-outline" size={24} color={palette.onPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={s.aiCtaTitle}>Draft one with the assistant</Text>
              <Text style={s.aiCtaDesc}>Tell it who you're writing to and what the deal is.</Text>
            </View>
            <Ionicons name="arrow-forward" size={20} color={palette.onPrimary} />
          </LinearGradient>
        </PressableScale>

        {/* Templates List */}
        <View style={s.sectionHeader}>
          <Text style={s.sectionTitle}>Saved Templates</Text>
          <PressableScale onPress={() => setShowModal(true)}><Text style={s.addText}>+ Create Manual</Text></PressableScale>
        </View>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
          {templates.map((t: any) => (
            <View key={t.id} style={s.templateCard}>
              <View style={s.tempHeader}>
                <View style={s.tempIcon}><Ionicons name="mail" size={16} color={palette.primary} /></View>
                <Text style={s.tempName}>{t.name}</Text>
                <PressableScale onPress={() => { copyText(t.body); showToast('success', 'Copied', 'Template copied to clipboard'); }} accessibilityLabel="Copy this template" style={s.iconTarget}><Ionicons name="copy-outline" size={16} color={palette.textDim} /></PressableScale>
              </View>
              <View style={s.tempBody}>
                <Text style={s.subjLabel}>Subject</Text>
                <Text style={s.subjText}>{t.subject}</Text>
              </View>
              {/* Was "Used {t.usage} times" and "{t.successRate} Response
                  Rate". A template carries id, name, subject, body and
                  category — nothing counts sends and nothing measures replies,
                  so both rendered as a label with a hole in it: "Used  times",
                  and a mint-green "Response Rate" with no rate. The category
                  is real. */}
              <View style={s.tempFooter}>
                <View style={s.statItem}>
                  <Ionicons name="pricetag-outline" size={12} color={palette.textGhost} />
                  <Text style={s.statText}>{t.category ?? 'outreach'}</Text>
                </View>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      <Modal visible={showModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>New Template</Text>
              <PressableScale onPress={() => setShowModal(false)} accessibilityLabel="Close"><Ionicons name="close" size={24} color={palette.text} /></PressableScale>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: spacing.md }}>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Template Name</Text>
                <TextInput style={s.input} value={newTemplate.name} onChangeText={(t) => setNewTemplate({...newTemplate, name: t})} placeholder="e.g. Follow up 2" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Subject</Text>
                <TextInput style={s.input} value={newTemplate.subject} onChangeText={(t) => setNewTemplate({...newTemplate, subject: t})} placeholder="Subject line" placeholderTextColor={palette.textGhost} />
              </View>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Body</Text>
                <TextInput style={[s.input, { height: 120, textAlignVertical: 'top' }]} value={newTemplate.body} onChangeText={(t) => setNewTemplate({...newTemplate, body: t})} placeholder="Hi {{name}}..." multiline placeholderTextColor={palette.textGhost} />
              </View>
            </ScrollView>
            <View style={s.modalFooter}>
              <PressableScale style={s.saveBtn} onPress={() => {
                if (!newTemplate.name) return showToast('error', 'Error', 'Template name required');
                setTemplates([{ ...newTemplate, id: Date.now().toString() }, ...templates]);
                setShowModal(false);
                setNewTemplate({ name: '', subject: '', body: '', category: 'custom' });
                showToast('success', 'Saved', 'Template saved locally');
              }}>
                <Text style={s.saveBtnText}>Save Template</Text>
              </PressableScale>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({

  /* The glyph is 16px; the target it sits in is not. */

  iconTarget: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  aiCtaCard: { marginHorizontal: spacing.lg, marginBottom: spacing.xl, borderRadius: radius.lg, overflow: 'hidden' },
  aiCtaGrad: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, gap: spacing.md },
  aiCtaTitle: { fontSize: 16, fontWeight: '700', color: palette.onPrimary },
  aiCtaDesc: { fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 2 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  addText: { fontSize: 12, color: palette.primary, fontWeight: '600' },
  templateCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  tempHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  tempIcon: { width: 28, height: 28, borderRadius: radius.sm, backgroundColor: alpha(palette.primary, 0.1), alignItems: 'center', justifyContent: 'center' },
  tempName: { flex: 1, fontSize: 14, fontWeight: '700', color: palette.text },
  tempBody: { backgroundColor: palette.surfaceHigh, padding: spacing.md, borderRadius: radius.md, marginBottom: spacing.md },
  subjLabel: { fontSize: 10, color: palette.textGhost, textTransform: 'uppercase', marginBottom: spacing.xs },
  subjText: { fontSize: 13, color: palette.text, fontWeight: '500' },
  tempFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: palette.border, paddingTop: spacing.sm },
  statItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  statText: { fontSize: 11, color: palette.textDim },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: palette.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  modalTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  inputGroup: { gap: spacing.xs },
  inputLabel: { fontSize: 12, fontWeight: '700', color: palette.textDim },
  input: { backgroundColor: palette.surfaceRaised, borderRadius: radius.md, padding: spacing.md, color: palette.text, borderWidth: 1, borderColor: palette.border },
  modalFooter: { marginTop: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  saveBtn: { backgroundColor: palette.primary, padding: spacing.md, borderRadius: radius.md, alignItems: 'center' },
  saveBtnText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' }
});

export default function OutreachTemplatesScreen() {
  return (
          <OutreachTemplatesScreenContent />
  );
}
