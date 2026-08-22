import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

const FOLDERS = [
  { name: 'Contracts', count: 12, size: '24 MB', icon: 'folder', color: palette.amber },
  { name: 'Invoices', count: 45, size: '18 MB', icon: 'folder', color: palette.mint },
  { name: 'Media Assets', count: 108, size: '2.4 GB', icon: 'images', color: palette.primary },
  { name: 'Brand Briefs', count: 8, size: '12 MB', icon: 'document-text', color: palette.pink },
];

const RECENT_FILES = [
  { name: 'Nike_Signed_Contract.pdf', type: 'pdf', size: '2.4 MB', date: 'Today, 10:45 AM' },
  { name: 'Diwali_Campaign_Brief.docx', type: 'doc', size: '1.1 MB', date: 'Yesterday' },
  { name: 'Draft_Reel_V2.mp4', type: 'video', size: '145 MB', date: 'Aug 5' },
  { name: 'Invoice_INV-0042.pdf', type: 'pdf', size: '0.8 MB', date: 'Aug 2' },
];

function FileBrowserScreenContent() {
  const router = useRouter();

  const getFileIcon = (type: string) => {
    switch (type) {
      case 'pdf': return { name: 'document', color: '#E4405F' };
      case 'doc': return { name: 'document-text', color: '#1877F2' };
      case 'video': return { name: 'play-circle', color: palette.amber };
      default: return { name: 'document', color: palette.textDim };
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Files</Text>
        <TouchableOpacity onPress={() => showToast('info', 'Files', 'File action completed.')} style={s.backBtn}><Ionicons name="add" size={22} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Search */}
        <View style={s.searchRow}>
          <View style={s.searchBox}>
            <Ionicons name="search" size={16} color={palette.textGhost} />
            <TextInput style={s.searchInput} placeholder="Search files, folders..." placeholderTextColor={palette.textGhost} />
          </View>
        </View>

        {/* Folders Grid */}
        <Text style={s.sectionTitle}>Folders</Text>
        <View style={s.foldersGrid}>
          {FOLDERS.map((f, i) => (
            <TouchableOpacity onPress={() => showToast('info', 'Files', 'File action completed.')} key={i} style={s.folderCard}>
              <View style={[s.folderIconWrap, { backgroundColor: alpha(f.color, 0.1) }]}>
                <Ionicons name={f.icon as any} size={24} color={f.color} />
              </View>
              <Text style={s.folderName}>{f.name}</Text>
              <Text style={s.folderMeta}>{f.count} items · {f.size}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Recent Files */}
        <Text style={s.sectionTitle}>Recent Files</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {RECENT_FILES.map((file, i) => {
            const icon = getFileIcon(file.type);
            return (
              <TouchableOpacity onPress={() => showToast('info', 'Files', 'File action completed.')} key={i} style={s.fileRow}>
                <View style={[s.fileIconWrap, { backgroundColor: alpha(icon.color, 0.1) }]}>
                  <Ionicons name={icon.name as any} size={20} color={icon.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.fileName} numberOfLines={1}>{file.name}</Text>
                  <Text style={s.fileMeta}>{file.date} · {file.size}</Text>
                </View>
                <TouchableOpacity onPress={() => showToast('info', 'Files', 'File action completed.')}><Ionicons name="ellipsis-vertical" size={18} color={palette.textDim} /></TouchableOpacity>
              </TouchableOpacity>
            );
          })}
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
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.md, marginTop: spacing.md },
  foldersGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg, gap: spacing.md, justifyContent: 'space-between' },
  folderCard: { width: '47%', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  folderIconWrap: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  folderName: { fontSize: 14, fontWeight: '600', color: palette.text, marginBottom: 4 },
  folderMeta: { fontSize: 11, color: palette.textDim },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  fileIconWrap: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  fileName: { fontSize: 14, fontWeight: '600', color: palette.text, marginBottom: 4 },
  fileMeta: { fontSize: 11, color: palette.textDim },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function FileBrowserScreen() {
  return (
    <FeatureGate feature="reporting">
      <FileBrowserScreenContent />
    </FeatureGate>
  );
}
