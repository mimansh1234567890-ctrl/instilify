import React from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { showToast } from '@/components/Toast';

export default function HelpCenterScreen() {
  const router = useRouter();

  const faqs = [
    'How do I withdraw my earnings?',
    'What happens if a brand disputes my content?',
    'How is the AI Performance Score calculated?',
    'Can I connect multiple Instagram accounts?',
  ];

  const categories = [
    { title: 'Getting Started', icon: 'rocket' },
    { title: 'Payments & Taxes', icon: 'cash' },
    { title: 'Contracts & Legal', icon: 'document-text' },
    { title: 'Account Settings', icon: 'settings' },
  ];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Help Center</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        
        <View style={s.searchContainer}>
          <View style={s.searchBox}>
            <Ionicons name="search" size={16} color={palette.textGhost} />
            <TextInput style={s.searchInput} placeholder="Search for help..." placeholderTextColor={palette.textGhost} />
          </View>
        </View>

        <View style={s.contactSupport}>
          <View style={{ flex: 1 }}>
            <Text style={s.csTitle}>Need direct help?</Text>
            <Text style={s.csDesc}>Our creator success team usually responds in under 5 minutes.</Text>
          </View>
          <PressableScale onPress={() => showToast('info', 'Help', 'Help articles coming in the next update.')} style={s.csBtn}>
            <Ionicons name="chatbubbles" size={16} color="#fff" />
            <Text style={s.csBtnText}>Chat Now</Text>
          </PressableScale>
        </View>

        <Text style={s.sectionTitle}>Topics</Text>
        <View style={s.grid}>
          {categories.map((c, i) => (
            <PressableScale onPress={() => showToast('info', 'Help', 'Help articles coming in the next update.')} key={i} style={s.gridItem}>
              <Ionicons name={c.icon as any} size={24} color={palette.primary} />
              <Text style={s.gridItemText}>{c.title}</Text>
            </PressableScale>
          ))}
        </View>

        <Text style={s.sectionTitle}>Frequently Asked</Text>
        <View style={s.faqList}>
          {faqs.map((faq, i) => (
            <PressableScale onPress={() => showToast('info', 'Help', 'Help articles coming in the next update.')} key={i} style={s.faqItem}>
              <Text style={s.faqText}>{faq}</Text>
              <Ionicons name="chevron-forward" size={16} color={palette.textDim} />
            </PressableScale>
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
  searchContainer: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg, backgroundColor: palette.bg },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontSize: 15, color: palette.text },
  contactSupport: { flexDirection: 'row', alignItems: 'center', marginHorizontal: spacing.lg, padding: spacing.lg, backgroundColor: alpha(palette.primary, 0.1), borderRadius: radius.lg, borderWidth: 1, borderColor: alpha(palette.primary, 0.2), marginBottom: spacing.xl },
  csTitle: { fontSize: 15, fontWeight: '700', color: palette.text, marginBottom: spacing.xs },
  csDesc: { fontSize: 11, color: palette.textDim, lineHeight: 16 },
  csBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: palette.primary, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md },
  csBtnText: { fontSize: 12, fontWeight: '700', color: palette.onPrimary },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg, gap: spacing.md, justifyContent: 'space-between', marginBottom: spacing.xl },
  gridItem: { width: '47%', backgroundColor: palette.surfaceRaised, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, alignItems: 'center' },
  gridItemText: { fontSize: 13, fontWeight: '600', color: palette.text, marginTop: spacing.md, textAlign: 'center' },
  faqList: { borderTopWidth: 1, borderTopColor: palette.border },
  faqItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.lg, borderBottomWidth: 1, borderBottomColor: palette.border },
  faqText: { fontSize: 14, color: palette.text, flex: 1, paddingRight: spacing.md },
});
