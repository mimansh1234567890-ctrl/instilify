import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { showToast } from '@/components/Toast';
import * as Clipboard from 'expo-clipboard';

function HashtagResearchScreenContent() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  const toggleTag = (tag: string) => {
    setSelectedTags(prev => 
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  const copyTags = async () => {
    if (selectedTags.length === 0) return showToast('error', 'No tags', 'Select at least one tag');
    await Clipboard.setStringAsync(selectedTags.map(t => (t.startsWith('#') ? t : `#${t}`)).join(' '));
    showToast('success', 'Copied', 'Tags copied to clipboard');
  };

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
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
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
          {(results?.relatedTags || []).map((h: any, i: number) => {
            const isSelected = selectedTags.includes(h.tag);
            return (
            <View key={i} style={s.tagCard}>
              <View style={s.tagInfo}>
                <Text style={s.tagText}>{h.tag}</Text>
                <Text style={s.tagMetrics}>{h.volume || '0'} posts · {h.competition || 'N/A'} Competition</Text>
              </View>
              <View style={s.tagRight}>
                <Ionicons name={h.trend === 'up' ? "trending-up" : "remove"} size={16} color={h.trend === 'up' ? palette.mint : palette.textDim} />
                <PressableScale onPress={() => toggleTag(h.tag)} style={[s.addBtn, isSelected && { backgroundColor: palette.primary }]}>
                  <Ionicons name={isSelected ? "checkmark" : "add"} size={16} color={isSelected ? palette.onPrimary : palette.text} />
                </PressableScale>
              </View>
            </View>
          )})}
        </View>

        <Text style={s.sectionTitle}>Recommended Niche Tags (Higher ER)</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {(results?.nicheTags || [])?.map((h: any, i: number) => {
            const isSelected = selectedTags.includes(h.tag);
            return (
            <View key={i} style={s.tagCard}>
              <View style={s.tagInfo}>
                <Text style={s.tagText}>{h.tag}</Text>
                <Text style={s.tagMetrics}>{h.volume || '0'} posts · {h.competition || 'N/A'} Competition</Text>
              </View>
              <View style={s.tagRight}>
                <Ionicons name="trending-up" size={16} color={palette.mint} />
                <PressableScale onPress={() => toggleTag(h.tag)} style={[s.addBtn, isSelected && { backgroundColor: palette.primary }]}>
                  <Ionicons name={isSelected ? "checkmark" : "add"} size={16} color={isSelected ? palette.onPrimary : palette.text} />
                </PressableScale>
              </View>
            </View>
          )})}
        </View>
      </ScrollView>

      {/* Floating Action Bar */}
      <View style={s.fabBar}>
        <View style={{ flex: 1 }}>
          <Text style={s.fabTitle}>{selectedTags.length} Tags Selected</Text>
          <Text style={s.fabSubtitle}>Optimal for Instagram Reels</Text>
        </View>
        <PressableScale onPress={copyTags} style={s.copyBtn}>
          <Text style={s.copyBtnText}>Copy Tags</Text>
        </PressableScale>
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
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontSize: 15, color: palette.text },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  tagCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  tagInfo: { flex: 1 },
  tagText: { fontSize: 15, fontWeight: '700', color: palette.primary, marginBottom: spacing.xs },
  tagMetrics: { fontSize: 11, color: palette.textDim },
  tagRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  addBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  fabBar: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', padding: spacing.lg, backgroundColor: palette.bg, borderTopWidth: 1, borderTopColor: palette.border },
  fabTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  fabSubtitle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  copyBtn: { backgroundColor: palette.primary, paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: radius.pill },
  copyBtnText: { fontSize: 14, fontWeight: '700', color: palette.onPrimary },
});

export default function HashtagResearchScreen() {
  return (
          <HashtagResearchScreenContent />

  );
}
