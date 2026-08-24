import React from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

function TagsSegmentsScreenContent() {
  const router = useRouter();
  const [tags, setTags] = React.useState<any[]>([]);
  const [segments, setSegments] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getTagsAndSegments();
          setTags(res.tags || []);
          setSegments(res.segments || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load tags', text2: e.message });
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
        <Text style={s.headerTitle}>Tags & Segments</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Search */}
        <View style={s.searchRow}>
          <View style={s.searchBox}>
            <Ionicons name="search" size={16} color={palette.textGhost} />
            <TextInput style={s.searchInput} placeholder="Search tags or segments..." placeholderTextColor={palette.textGhost} />
          </View>
        </View>

        {/* Tags Section */}
        <View style={s.sectionHeader}>
          <Text style={s.sectionTitle}>Tags</Text>
          <PressableScale onPress={() => showToast('info', 'Tags', 'Tag creation coming in the next update.')}><Text style={s.addText}>+ Add New</Text></PressableScale>
        </View>
        
        <View style={s.tagsGrid}>
          {tags.map((tag: any) => (
            <PressableScale onPress={() => router.push('/contacts')} key={tag.id} style={s.tagCard}>
              <View style={[s.tagDot, { backgroundColor: tag.color || palette.primary }]} />
              <Text style={s.tagName}>{tag.name}</Text>
              <View style={s.tagCountBadge}>
                <Text style={s.tagCountText}>{tag.count}</Text>
              </View>
            </PressableScale>
          ))}
        </View>

        {/* Segments Section */}
        <View style={[s.sectionHeader, { marginTop: spacing.xl }]}>
          <Text style={s.sectionTitle}>Smart Segments</Text>
          <PressableScale onPress={() => showToast('info', 'Segments', 'Segment creation coming in the next update.')}><Text style={s.addText}>+ Create Segment</Text></PressableScale>
        </View>

        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {segments.map((seg: any) => (
            <PressableScale scale={false} onPress={() => router.push('/contacts')} key={seg.id} style={s.segmentCard}>
              <View style={s.segTop}>
                <View style={s.segIconWrap}>
                  <Ionicons name="funnel-outline" size={16} color={palette.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.segName}>{seg.name}</Text>
                  <Text style={s.segDesc}>{seg.desc}</Text>
                </View>
                <PressableScale onPress={() => showToast('info', 'Options', 'Segment editing coming in the next update.')}>
                  <Ionicons name="ellipsis-horizontal" size={18} color={palette.textDim} />
                </PressableScale>
              </View>
              <View style={s.segBottom}>
                <Text style={s.segContactCount}>{seg.contactCount} contacts</Text>
                <Text style={s.segLastUsed}>Last used {seg.lastUsed}</Text>
              </View>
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
  searchRow: { paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingVertical: 10, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontSize: 14, color: palette.text },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  addText: { fontSize: 12, color: palette.primary, fontWeight: '600' },
  tagsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  tagCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.surfaceRaised, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderWidth: 1, borderColor: palette.border, gap: spacing.sm },
  tagDot: { width: 8, height: 8, borderRadius: 4 },
  tagName: { fontSize: 13, color: palette.text, fontWeight: '500' },
  tagCountBadge: { backgroundColor: palette.surfaceHigh, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill },
  tagCountText: { fontSize: 10, color: palette.textDim, fontWeight: '600' },
  segmentCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  segTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  segIconWrap: { width: 32, height: 32, borderRadius: radius.sm, backgroundColor: alpha(palette.primary, 0.1), alignItems: 'center', justifyContent: 'center' },
  segName: { fontSize: 14, fontWeight: '700', color: palette.text },
  segDesc: { fontSize: 12, color: palette.textDim, marginTop: 2 },
  segBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  segContactCount: { fontSize: 11, fontWeight: '600', color: palette.primary },
  segLastUsed: { fontSize: 10, color: palette.textGhost },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function TagsSegmentsScreen() {
  return (
          <TagsSegmentsScreenContent />
  );
}
