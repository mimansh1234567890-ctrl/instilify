import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

function TaxCenterScreenContent() {
  const router = useRouter();
  const [loading, setLoading] = React.useState(true);
  const [data, setData] = React.useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getTaxSummary(2026);
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load tax data', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const taxSummary = data?.summary || { fy: '2026-27', totalIncome: '₹18,42,000', tdsDeducted: '₹1,84,200', gstCollected: '₹3,31,560', gstPaid: '₹98,400', netGstPayable: '₹2,33,160' };
  const quarters = data?.quarters || [
    { q: 'Q1 (Apr-Jun)', income: '₹4,20,000', tds: '₹42,000', gst: '₹75,600', status: 'filed' },
    { q: 'Q2 (Jul-Sep)', income: '₹6,85,000', tds: '₹68,500', gst: '₹1,23,300', status: 'due' },
    { q: 'Q3 (Oct-Dec)', income: '—', tds: '—', gst: '—', status: 'upcoming' },
    { q: 'Q4 (Jan-Mar)', income: '—', tds: '—', gst: '—', status: 'upcoming' },
  ];
  const documents = data?.documents || [
    { name: 'Form 26AS', desc: 'TDS credit statement', icon: 'document-text', status: 'available' },
    { name: 'TDS Certificate (Q1)', desc: 'From Nike India', icon: 'ribbon', status: 'available' },
    { name: 'TDS Certificate (Q1)', desc: "From L'Oréal", icon: 'ribbon', status: 'available' },
    { name: 'GST Returns (GSTR-1)', desc: 'Q1 FY 2026-27', icon: 'receipt', status: 'filed' },
    { name: 'PAN Verification', desc: 'ABCPD1234E · Verified', icon: 'shield-checkmark', status: 'verified' },
    { name: 'GSTIN Certificate', desc: '27AAACN0000A1Z5', icon: 'business', status: 'active' },
  ];

  const statusColors: Record<string, string> = { filed: palette.mint, due: palette.amber, upcoming: palette.textGhost, available: palette.primary, verified: palette.mint, active: palette.mint };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Tax Center</Text>
        <TouchableOpacity onPress={() => router.push('/help-center')} style={s.backBtn}><Ionicons name="help-circle-outline" size={18} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={s.fyBadge}><Text style={s.fyText}>FY {taxSummary.fy}</Text></View>

        {/* Overview */}
        <View style={s.overviewGrid}>
          {[
            { label: 'Total Income', value: taxSummary.totalIncome, color: palette.text },
            { label: 'TDS Deducted', value: taxSummary.tdsDeducted, color: palette.amber },
            { label: 'GST Collected', value: taxSummary.gstCollected, color: palette.primary },
            { label: 'Net GST Payable', value: taxSummary.netGstPayable, color: palette.danger },
          ].map((item, i) => (
            <View key={i} style={s.overviewCard}>
              <Text style={s.overviewLabel}>{item.label}</Text>
              <Text style={[s.overviewValue, { color: item.color }]}>{item.value}</Text>
            </View>
          ))}
        </View>

        {/* Quarterly Breakdown */}
        <Text style={s.sectionTitle}>Quarterly Breakdown</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {quarters.map((q: any, i: number) => (
            <View key={i} style={s.quarterCard}>
              <View style={s.quarterHeader}>
                <Text style={s.quarterName}>{q.q}</Text>
                <View style={[s.quarterBadge, { backgroundColor: alpha(statusColors[q.status] || palette.textDim, 0.12) }]}>
                  <Text style={[s.quarterBadgeText, { color: statusColors[q.status] || palette.textDim }]}>{q.status.toUpperCase()}</Text>
                </View>
              </View>
              <View style={s.quarterMeta}>
                <View style={s.quarterItem}><Text style={s.quarterLabel}>Income</Text><Text style={s.quarterValue}>{q.income}</Text></View>
                <View style={s.quarterItem}><Text style={s.quarterLabel}>TDS</Text><Text style={[s.quarterValue, { color: palette.amber }]}>{q.tds}</Text></View>
                <View style={s.quarterItem}><Text style={s.quarterLabel}>GST</Text><Text style={[s.quarterValue, { color: palette.primary }]}>{q.gst}</Text></View>
              </View>
            </View>
          ))}
        </View>

        {/* Documents */}
        <Text style={s.sectionTitle}>Documents & Certificates</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {documents.map((doc: any, i: number) => (
            <TouchableOpacity onPress={() => showToast('info', 'Document', 'Document download will be available shortly.')} key={i} style={s.docCard}>
              <View style={[s.docIcon, { backgroundColor: alpha(statusColors[doc.status] || palette.textDim, 0.1) }]}>
                <Ionicons name={doc.icon as any} size={18} color={statusColors[doc.status] || palette.textDim} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.docName}>{doc.name}</Text>
                <Text style={s.docDesc}>{doc.desc}</Text>
              </View>
              <Ionicons name="download-outline" size={16} color={palette.textDim} />
            </TouchableOpacity>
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
  fyBadge: { alignSelf: 'flex-start', marginLeft: spacing.lg, marginBottom: spacing.lg, backgroundColor: alpha(palette.primary, 0.1), paddingHorizontal: 12, paddingVertical: 4, borderRadius: radius.pill },
  fyText: { fontSize: 11, fontWeight: '700', color: palette.primary },
  overviewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  overviewCard: { width: (Dimensions.get('window').width - spacing.lg * 2 - spacing.sm) / 2, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  overviewLabel: { fontSize: 10, color: palette.textDim, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  overviewValue: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  quarterCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  quarterHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  quarterName: { fontSize: 14, fontWeight: '700', color: palette.text },
  quarterBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  quarterBadgeText: { fontSize: 8, fontWeight: '800', letterSpacing: 0.5 },
  quarterMeta: { flexDirection: 'row', justifyContent: 'space-between' },
  quarterItem: {},
  quarterLabel: { fontSize: 9, color: palette.textGhost, fontWeight: '600' },
  quarterValue: { fontSize: 14, fontWeight: '700', color: palette.text, marginTop: 2 },
  docCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  docIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  docName: { fontSize: 13, fontWeight: '600', color: palette.text },
  docDesc: { fontSize: 10, color: palette.textDim, marginTop: 2 },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */

export default function TaxCenterScreen() {
  return (
    <FeatureGate feature="taxCentre">
      <TaxCenterScreenContent />
    </FeatureGate>
  );
}
