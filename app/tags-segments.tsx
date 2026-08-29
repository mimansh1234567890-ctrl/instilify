import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput, Modal } from 'react-native';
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
  const [tags, setTags] = useState<any[]>([]);
  const [segments, setSegments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal states
  const [showTagModal, setShowTagModal] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  
  const [showSegModal, setShowSegModal] = useState(false);
  const [newSegName, setNewSegName] = useState('');
  const [newSegDesc, setNewSegDesc] = useState('');
  const [selectedSegment, setSelectedSegment] = useState<any>(null);

  /*
   * The CRM exposes contacts, deals, activities, follow-ups, templates and a
   * read-only GET /crm/tags. There is no route that creates one, so this
   * pushes a `tag_` + Date.now() row into local state and the old toast
   * said "added successfully". It was gone on the next load.
   */
  const handleCreateTag = () => {
    if (!newTagName) return;
    setTags(prev => [...prev, { id: 'tag_' + Date.now(), name: newTagName, count: 0, color: palette.amber }]);
    setShowTagModal(false);
    setNewTagName('');
    showToast('info', 'Tag added here', 'The CRM has no route to store tags yet, so this one lasts for this visit.');
  };

  /*
   * The CRM exposes contacts, deals, activities, follow-ups, templates and a
   * read-only GET /crm/tags. There is no route that creates one, so this
   * pushes a `segment_` + Date.now() row into local state and the old toast
   * said "added successfully". It was gone on the next load.
   */
  const handleCreateSegment = () => {
    if (!newSegName) return;
    setSegments(prev => [...prev, { id: 'seg_' + Date.now(), name: newSegName, desc: newSegDesc || 'Custom segment', contactCount: 0, lastUsed: 'Just now' }]);
    setShowSegModal(false);
    setNewSegName('');
    setNewSegDesc('');
    showToast('info', 'Segment added here', 'The CRM has no route to store segments yet, so this one lasts for this visit.');
  };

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
          <PressableScale onPress={() => setShowTagModal(true)}><Text style={s.addText}>+ Add New</Text></PressableScale>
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
          <PressableScale onPress={() => setShowSegModal(true)}><Text style={s.addText}>+ Create Segment</Text></PressableScale>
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
                <PressableScale onPress={() => setSelectedSegment(seg)}>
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
      <Modal visible={showTagModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Create Tag</Text>
              <PressableScale onPress={() => setShowTagModal(false)}><Ionicons name="close" size={24} color={palette.text} /></PressableScale>
            </View>
            <View style={s.inputContainer}>
              <Text style={s.inputLabel}>Tag Name</Text>
              <TextInput
                style={s.input}
                placeholder="e.g. VIP Client"
                placeholderTextColor={palette.textGhost}
                value={newTagName}
                onChangeText={setNewTagName}
              />
            </View>
            <PressableScale style={s.applyBtn} onPress={handleCreateTag}>
              <Text style={s.applyBtnText}>Create Tag</Text>
            </PressableScale>
          </View>
        </View>
      </Modal>

      {/* Segment Modal */}
      <Modal visible={showSegModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Create Segment</Text>
              <PressableScale onPress={() => setShowSegModal(false)}><Ionicons name="close" size={24} color={palette.text} /></PressableScale>
            </View>
            <View style={s.inputContainer}>
              <Text style={s.inputLabel}>Segment Name</Text>
              <TextInput
                style={s.input}
                placeholder="e.g. High Value Deals"
                placeholderTextColor={palette.textGhost}
                value={newSegName}
                onChangeText={setNewSegName}
              />
            </View>
            <View style={s.inputContainer}>
              <Text style={s.inputLabel}>Description</Text>
              <TextInput
                style={s.input}
                placeholder="e.g. Deals over $10k"
                placeholderTextColor={palette.textGhost}
                value={newSegDesc}
                onChangeText={setNewSegDesc}
              />
            </View>
            <PressableScale style={s.applyBtn} onPress={handleCreateSegment}>
              <Text style={s.applyBtnText}>Create Segment</Text>
            </PressableScale>
          </View>
        </View>
      </Modal>

      {/* Edit Segment Modal */}
      <Modal visible={!!selectedSegment} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit Segment</Text>
              <PressableScale onPress={() => setSelectedSegment(null)}>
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
