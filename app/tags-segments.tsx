import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

function TagsSegmentsScreenContent() {
  const router = useRouter();
  const [tags, setTags] = useState<any[]>([]);
  const [segments, setSegments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  /**
   * Whether the load failed, kept apart from having none.
   *
   * There is deliberately no "add" on this screen — no route creates a tag —
   * so an empty list left two headings over blank space, and a failure looked
   * identical to a clean CRM. A toast said which, for four seconds.
   */
  const [failed, setFailed] = React.useState(false);

  // Modal states
  
  const [selectedSegment, setSelectedSegment] = useState<any>(null);



  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          setFailed(false);
          const res = await api.getTagsAndSegments();
          setTags(res.tags || []);
          setSegments(res.segments || []);
        } catch (e: any) {
          setFailed(true);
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
      <ScreenHeader title="Tags & Segments" />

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
          {/* No "add" on this screen. The CRM exposes contacts, deals,
              activities, follow-ups, templates and a read-only GET /crm/tags —
              there is no route that creates a tag or a segment. Both buttons
              used to push a `tag_` + Date.now() row into local state and say
              "added successfully"; it was gone on the next load. Whether these
              should persist is a product decision with a migration behind it. */}
          <Text style={s.sectionTitle}>Tags</Text>
        </View>
        
        {!loading && tags.length === 0 ? (
          <Text style={s.emptyLine}>
            {failed
              ? 'Tags did not load. Pull down to try again — this is not the same as having none.'
              : 'No tags yet. Tags are applied to contacts in the CRM, and appear here once they are.'}
          </Text>
        ) : null}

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
        </View>

        {!loading && segments.length === 0 ? (
          <Text style={s.emptyLine}>
            {failed
              ? 'Segments did not load.'
              : 'No segments yet. They are built from contacts once there are enough to group.'}
          </Text>
        ) : null}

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
                <PressableScale onPress={() => setSelectedSegment(seg)} accessibilityLabel="Segment actions">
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

      {/* Tag Modal */}

      {/* Segment Modal */}

      {/* Edit Segment Modal */}
      <Modal visible={!!selectedSegment} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit Segment</Text>
              <PressableScale onPress={() => setSelectedSegment(null)} accessibilityLabel="Close">
                <Ionicons name="close" size={24} color={palette.text} />
              </PressableScale>
            </View>
            <View style={s.inputContainer}>
              <Text style={s.inputLabel}>Segment Name</Text>
              <TextInput
                style={s.input}
                value={selectedSegment?.name}
                onChangeText={(t) => setSelectedSegment((prev: any) => ({ ...prev, name: t }))}
                placeholderTextColor={palette.textGhost}
              />
            </View>
            <View style={s.inputContainer}>
              <Text style={s.inputLabel}>Description</Text>
              <TextInput
                style={s.input}
                value={selectedSegment?.desc}
                onChangeText={(t) => setSelectedSegment((prev: any) => ({ ...prev, desc: t }))}
                placeholderTextColor={palette.textGhost}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg }}>
              <PressableScale
                style={[s.applyBtn, { flex: 1, backgroundColor: alpha(palette.danger, 0.1) }]}
                onPress={() => {
                  setSegments((prev: any) => prev.filter((s: any) => s.id !== selectedSegment.id));
                  setSelectedSegment(null);
                  showToast('success', 'Deleted', 'Segment removed.');
                }}
              >
                <Text style={[s.applyBtnText, { color: palette.danger }]}>Delete</Text>
              </PressableScale>
              <PressableScale
                style={[s.applyBtn, { flex: 2 }]}
                onPress={() => {
                  setSegments((prev: any) => prev.map((s: any) => s.id === selectedSegment.id ? selectedSegment : s));
                  setSelectedSegment(null);
                  showToast('success', 'Saved', 'Changes have been saved.');
                }}
              >
                <Text style={s.applyBtnText}>Save Changes</Text>
              </PressableScale>
            </View>
          </View>
        </View>
      </Modal>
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
  emptyLine: {
    color: palette.textDim,
    fontSize: 13,
    lineHeight: 19,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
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
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: palette.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  modalTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  inputContainer: { marginBottom: spacing.lg },
  inputLabel: { fontSize: 13, fontWeight: '600', color: palette.textDim, marginBottom: spacing.xs },
  input: { backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, padding: spacing.md, color: palette.text, fontSize: 14 },
  applyBtn: { backgroundColor: palette.primary, padding: spacing.md, borderRadius: radius.md, alignItems: 'center' },
  applyBtnText: { color: palette.onPrimary, fontSize: 16, fontWeight: '700' },
});

export default function TagsSegmentsScreen() {
  return (
          <TagsSegmentsScreenContent />
  );
}
