import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

const HASHTAGS = [
  { tag: '#SummerFitness', volume: '1.2M', competition: 'High', trend: 'up' },
  { tag: '#WorkoutRoutine', volume: '8.4M', competition: 'Very High', trend: 'flat' },
  { type: 'niche', items: [
    { tag: '#NikeIndia', volume: '450K', competition: 'Medium', trend: 'up' },
    { tag: '#DesiFitness', volume: '120K', competition: 'Low', trend: 'up' },
  ]}
];

function HashtagResearchScreenContent() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<any>(null);

  const handleSearch = async () => {
    if (!search.trim()) return;
    try {
      setLoading(true);
      const res = await api.getHashtagAnalytics(search.trim());
      setResults(res);
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Search failed', text2: e.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Hashtag Research</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Search */}
        <View style={s.searchContainer}>
          <View style={s.searchBox}>
            <Ionicons name="search" size={16} color={palette.textGhost} />
            <TextInput 
              style={s.searchInput} 
              placeholder="Search a keyword (e.g. fitness)" 
              placeholderTextColor={palette.textGhost} 
              value={search}
              onChangeText={setSearch}
              onSubmitEditing={handleSearch}
              returnKeyType="search"
            />
          </View>
        </View>

        <Text style={s.sectionTitle}>Trending Broad Tags</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm, marginBottom: spacing.xl }}>
          {(results?.relatedTags || HASHTAGS.filter(h => !h.type)).map((h: any, i: number) => (
            <View key={i} style={s.tagCard}>
              <View style={s.tagInfo}>
                <Text style={s.tagText}>{h.tag}</Text>
                <Text style={s.tagMetrics}>{h.volume || '1.2M'} posts · {h.competition || 'High'} Competition</Text>
              </View>
              <View style={s.tagRight}>
                <Ionicons name={h.trend === 'up' ? "trending-up" : "remove"} size={16} color={h.trend === 'up' ? palette.mint : palette.textDim} />
                <TouchableOpacity onPress={() => showToast('info', 'Hashtags', 'Hashtag saved to your collection.')} style={s.addBtn}><Ionicons name="add" size={16} color={palette.text} /></TouchableOpacity>
              </View>
            </View>
          ))}
        </View>

        <Text style={s.sectionTitle}>Recommended Niche Tags (Higher ER)</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {(results?.nicheTags || HASHTAGS.find(h => h.type === 'niche')?.items)?.map((h: any, i: number) => (
            <View key={i} style={s.tagCard}>
              <View style={s.tagInfo}>
                <Text style={s.tagText}>{h.tag}</Text>
                <Text style={s.tagMetrics}>{h.volume || '120K'} posts · {h.competition || 'Low'} Competition</Text>
              </View>
              <View style={s.tagRight}>
                <Ionicons name="trending-up" size={16} color={palette.mint} />
                <TouchableOpacity onPress={() => showToast('info', 'Hashtags', 'Hashtag saved to your collection.')} style={s.addBtn}><Ionicons name="add" size={16} color={palette.text} /></TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Floating Action Bar */}
      <View style={s.fabBar}>
        <View style={{ flex: 1 }}>
          <Text style={s.fabTitle}>3 Tags Selected</Text>
          <Text style={s.fabSubtitle}>Optimal for Instagram Reels</Text>
        </View>
        <TouchableOpacity onPress={() => showToast('info', 'Hashtags', 'Hashtag saved to your collection.')} style={s.copyBtn}>
          <Text style={s.copyBtnText}>Copy Tags</Text>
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
  searchContainer: { paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingVertical: 12, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontSize: 15, color: palette.text },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  tagCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  tagInfo: { flex: 1 },
  tagText: { fontSize: 15, fontWeight: '700', color: palette.primary, marginBottom: 4 },
  tagMetrics: { fontSize: 11, color: palette.textDim },
  tagRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  addBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  fabBar: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', padding: spacing.lg, backgroundColor: palette.bg, borderTopWidth: 1, borderTopColor: palette.border },
  fabTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  fabSubtitle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  copyBtn: { backgroundColor: palette.primary, paddingHorizontal: 20, paddingVertical: 12, borderRadius: radius.pill },
  copyBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */

export default function HashtagResearchScreen() {
  return (
    <FeatureGate feature="hashtagResearch">
      <HashtagResearchScreenContent />
    </FeatureGate>
  );
}
