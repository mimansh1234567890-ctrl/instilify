import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

function CompetitorAnalysisScreenContent() {
  const router = useRouter();

  const you = { name: 'You', followers: '1.24M', er: '6.8%', posts: 14 };
  const competitors = [
    { name: 'Meera Styles', handle: '@meerastyles', followers: '1.8M', er: '5.2%', posts: 22, avatar: 'M' },
    { name: 'Riya Fashion', handle: '@riya_fash', followers: '950K', er: '8.1%', posts: 10, avatar: 'R' },
  ];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Competitor Analysis</Text>
        <TouchableOpacity onPress={() => showToast('info', 'Analysis', 'Competitor analysis updated.')} style={s.backBtn}><Ionicons name="add" size={22} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        
        <View style={s.insightsBanner}>
          <Ionicons name="bulb" size={20} color={palette.amber} />
          <View style={{ flex: 1, marginLeft: spacing.sm }}>
            <Text style={s.insightsTitle}>AI Insight</Text>
            <Text style={s.insightsText}>Your engagement rate is 1.6% higher than the category average. Riya posts less frequently but gets higher ER. Consider focusing on high-quality over quantity this week.</Text>
          </View>
        </View>

        {/* Comparison Table */}
        <View style={s.tableCard}>
          <View style={s.tableRowHeader}>
            <Text style={[s.tableCellHeader, { flex: 2 }]}>Creator</Text>
            <Text style={s.tableCellHeader}>Followers</Text>
            <Text style={s.tableCellHeader}>ER</Text>
            <Text style={s.tableCellHeader}>Posts/Wk</Text>
          </View>
          
          <View style={[s.tableRow, s.tableRowYou]}>
            <View style={[s.tableCell, { flex: 2, flexDirection: 'row', alignItems: 'center' }]}>
              <View style={s.avatarSm}><Text style={s.avatarSmText}>Y</Text></View>
              <Text style={[s.cellText, { fontWeight: '700', color: palette.primary, marginLeft: 6 }]}>You</Text>
            </View>
            <Text style={s.tableCell}>{you.followers}</Text>
            <Text style={[s.tableCell, { color: palette.mint, fontWeight: '700' }]}>{you.er}</Text>
            <Text style={s.tableCell}>{you.posts}</Text>
          </View>

          {competitors.map((c, i) => (
            <View key={i} style={s.tableRow}>
              <View style={[s.tableCell, { flex: 2, flexDirection: 'row', alignItems: 'center' }]}>
                <View style={[s.avatarSm, { backgroundColor: palette.surfaceHigh }]}><Text style={[s.avatarSmText, { color: palette.textDim }]}>{c.avatar}</Text></View>
                <View style={{ marginLeft: 6 }}>
                  <Text style={[s.cellText, { fontWeight: '600' }]} numberOfLines={1}>{c.name}</Text>
                  <Text style={{ fontSize: 9, color: palette.textGhost }}>{c.handle}</Text>
                </View>
              </View>
              <Text style={s.tableCell}>{c.followers}</Text>
              <Text style={[s.tableCell, { color: parseFloat(c.er) > parseFloat(you.er) ? palette.danger : palette.text }]}>{c.er}</Text>
              <Text style={s.tableCell}>{c.posts}</Text>
            </View>
          ))}
        </View>

        <Text style={s.sectionTitle}>Content Overlap</Text>
        <View style={s.overlapCard}>
          <Text style={s.overlapText}>You and <Text style={{ fontWeight: '700', color: palette.text }}>Meera Styles</Text> share a <Text style={{ color: palette.primary, fontWeight: '700' }}>42%</Text> audience overlap. You both frequently use #SummerFashion and #OOTD.</Text>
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
  insightsBanner: { flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.xl, padding: spacing.lg, backgroundColor: alpha(palette.amber, 0.1), borderRadius: radius.lg, borderWidth: 1, borderColor: alpha(palette.amber, 0.2) },
  insightsTitle: { fontSize: 13, fontWeight: '700', color: palette.amber, marginBottom: 4 },
  insightsText: { fontSize: 12, color: palette.text, lineHeight: 18 },
  tableCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, overflow: 'hidden' },
  tableRowHeader: { flexDirection: 'row', padding: spacing.md, backgroundColor: palette.surfaceHigh, borderBottomWidth: 1, borderBottomColor: palette.border },
  tableCellHeader: { flex: 1, fontSize: 10, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase' },
  tableRow: { flexDirection: 'row', padding: spacing.md, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: palette.border },
  tableRowYou: { backgroundColor: alpha(palette.primary, 0.05) },
  tableCell: { flex: 1, fontSize: 13, color: palette.text },
  cellText: { fontSize: 13, color: palette.text },
  avatarSm: { width: 24, height: 24, borderRadius: 12, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  avatarSmText: { fontSize: 12, fontWeight: '800', color: '#fff' },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md },
  overlapCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, padding: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  overlapText: { fontSize: 13, color: palette.textDim, lineHeight: 20 },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */

export default function CompetitorAnalysisScreen() {
  return (
    <FeatureGate feature="competitorAnalysis">
      <CompetitorAnalysisScreenContent />
    </FeatureGate>
  );
}
