import React from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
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
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Email Templates</Text>
        <View style={{ width: 36 }} />
      </View>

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
          <PressableScale onPress={() => showToast('info', 'Templates', 'Template editing coming in the next update.')}><Text style={s.addText}>+ Create Manual</Text></PressableScale>
        </View>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
          {templates.map((t: any) => (
            <View key={t.id} style={s.templateCard}>
              <View style={s.tempHeader}>
                <View style={s.tempIcon}><Ionicons name="mail" size={16} color={palette.primary} /></View>
                <Text style={s.tempName}>{t.name}</Text>
                <PressableScale onPress={() => copyText('Instilify')}><Ionicons name="copy-outline" size={16} color={palette.textDim} /></PressableScale>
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
});

export default function OutreachTemplatesScreen() {
  return (
          <OutreachTemplatesScreenContent />
  );
}
