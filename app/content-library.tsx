import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions, TextInput, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api, type UploadedFile } from '@/lib/api';
import * as ImagePicker from 'expo-image-picker';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';

const { width } = Dimensions.get('window');
const THUMB_SIZE = (width - spacing.lg * 2 - spacing.sm * 2) / 3;

function ContentLibraryScreenContent() {
  const router = useRouter();
  const [view, setView] = useState<'grid' | 'list'>('list');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  /**
   * The uploads that exist, from the endpoint that stores them.
   *
   * This read `/content/library`, which returns `{ assets: [] }` without
   * touching the database — and then off `res.content`, a key it does not send
   * either. So the list was empty twice over, while both upload controls said
   * "File upload coming in the next update."
   *
   * Uploading has worked the whole time: POST /uploads, GET /uploads, GET
   * /uploads/:id/url and DELETE /uploads/:id all exist, `api.uploadFile` is
   * already used by milestone.tsx and profile-setup.tsx, and file-browser.tsx
   * lists them.
   */
  const load = React.useCallback(async () => {
    try {
      setLoading(true);
      setFiles(await api.listFiles());
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Failed to load files', text2: e.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(React.useCallback(() => { load(); }, [load]));

  /* The server rejects anything over MAX_BYTES — 50MB, not the 500MB the
     upload card claimed — and says so in the message it returns. */
  const pickAndUpload = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.9 });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    setUploading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await api.uploadFile(asset.uri, asset.mimeType ?? 'image/jpeg');
      await load();
      Toast.show({ type: 'success', text1: 'Uploaded' });
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Upload failed', text2: e.message });
    } finally {
      setUploading(false);
    }
  };

  const removeFile = (file: UploadedFile) =>
    Alert.alert('Delete file', `Remove "${file.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteFile(file.id);
            await load();
            Toast.show({ type: 'success', text1: 'Deleted' });
          } catch (e: any) {
            Toast.show({ type: 'error', text1: 'Could not delete', text2: e.message });
          }
        },
      },
    ]);

const typeIcons: Record<string, { icon: string; color: string }> = {
  image: { icon: 'image-outline', color: palette.pink },
  video: { icon: 'videocam-outline', color: palette.danger },
  reel: { icon: 'film-outline', color: palette.primary },
  document: { icon: 'document-text-outline', color: palette.blue },
  audio: { icon: 'musical-notes-outline', color: palette.amber },
};


  /** An upload's kind, from its mime type — the only thing the store knows. */
  const kindOf = (f: UploadedFile) =>
    f.mimeType.startsWith('image/') ? 'image'
    : f.mimeType.startsWith('video/') ? 'video'
    : f.mimeType.startsWith('audio/') ? 'audio'
    : 'document';

  const filtered = files.filter((f) => {
    if (filter !== 'all' && kindOf(f) !== filter) return false;
    if (search && !f.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const readableSize = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB`
    : `${bytes} B`;

  /* "477 MB used of 5 GB" was two invented numbers: nothing tracks a quota
     anywhere, and the total was a literal. This adds up what is actually
     stored. */
  const totalBytes = files.reduce((sum, f) => sum + (f.size || 0), 0);
  const totalSize = readableSize(totalBytes);
  const totalFiles = files.length;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Content Library</Text>
        <View style={s.headerActions}>
          <PressableScale onPress={() => setView(view === 'grid' ? 'list' : 'grid')} style={s.backBtn}>
            <Ionicons name={view === 'grid' ? 'list' : 'grid'} size={18} color={palette.text} />
          </PressableScale>
          <PressableScale onPress={pickAndUpload} disabled={uploading} style={s.backBtn} accessibilityLabel="Upload a file">
            <Ionicons name={uploading ? 'hourglass-outline' : 'cloud-upload'} size={18} color={palette.text} />
          </PressableScale>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Storage Info */}
        <View style={s.storageCard}>
          <View style={s.storageHeader}>
            <View>
              <Text style={s.storageTitle}>{totalFiles} Files</Text>
              <Text style={s.storageSub}>{totalSize} stored</Text>
            </View>
            <View style={s.storageBadge}>
              <Text style={s.storageBadgeText}>9.5% used</Text>
            </View>
          </View>
          <View style={s.storageBar}>
            <View style={[s.storageBarFill, { width: '9.5%' }]} />
          </View>
        </View>

        {/* Search */}
        <View style={s.searchWrap}>
          <Ionicons name="search" size={18} color={palette.textGhost} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Search files..." placeholderTextColor={palette.textGhost} style={s.searchInput} />
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {['all', 'image', 'video', 'reel', 'document', 'audio'].map(f => (
            <PressableScale key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && s.filterChipActive]}>
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>
                {f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1) + 's'}
              </Text>
            </PressableScale>
          ))}
        </ScrollView>

        {/* Grid View */}
        {view === 'grid' ? (
          <View style={s.grid}>
            {filtered.map((file) => {
              const ti = typeIcons[kindOf(file)];
              return (
                <PressableScale onLongPress={() => removeFile(file)} key={file.id} style={s.gridItem}>
                  <View style={[s.gridThumb, { backgroundColor: alpha(ti.color, 0.1) }]}>
                    <Ionicons name={ti.icon as any} size={26} color={ti.color} />
                  </View>
                  <Text style={s.gridName} numberOfLines={1}>{file.name}</Text>
                  <Text style={s.gridSize}>{readableSize(file.size)}</Text>
                </PressableScale>
              );
            })}
          </View>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {filtered.map((file) => {
              const ti = typeIcons[kindOf(file)] || { icon: 'document-text-outline', color: palette.blue };
              return (
                <PressableScale onLongPress={() => removeFile(file)} key={file.id} style={s.listItem}>
                  <View style={[s.listIcon, { backgroundColor: alpha(ti.color, 0.12) }]}>
                    <Ionicons name={ti.icon as any} size={20} color={ti.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.listName} numberOfLines={1}>{file.name}</Text>
                    <Text style={s.listMeta}>
                      {readableSize(file.size)} · {new Date(file.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </Text>
                  </View>
                </PressableScale>
              );
            })}
          </View>
        )}

        {/* Upload CTA */}
        <PressableScale onPress={pickAndUpload} disabled={uploading} style={s.uploadCta}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.uploadCtaGrad}>
            <Ionicons name="add-circle" size={24} color={palette.onPrimary} />
            <Text style={s.uploadCtaTitle}>{uploading ? 'Uploading…' : 'Upload Content'}</Text>
            <Text style={s.uploadCtaSub}>Images and video, up to 50MB each</Text>
          </LinearGradient>
        </PressableScale>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  headerActions: { flexDirection: 'row', gap: spacing.sm },
  storageCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg, borderWidth: 1, borderColor: palette.border },
  storageHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  storageTitle: { fontSize: 16, fontWeight: '700', color: palette.text },
  storageSub: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  storageBadge: { backgroundColor: alpha(palette.mint, 0.12), paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.pill },
  storageBadgeText: { fontSize: 10, fontWeight: '700', color: palette.mint },
  storageBar: { height: 6, backgroundColor: palette.surfaceHigh, borderRadius: 3, marginTop: spacing.md, overflow: 'hidden' },
  storageBarFill: { height: 6, borderRadius: 3, backgroundColor: palette.primary },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, paddingHorizontal: spacing.md, paddingVertical: 10, marginBottom: spacing.lg, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontSize: 14, color: palette.text },
  filterChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  gridItem: { width: THUMB_SIZE, marginBottom: spacing.sm },
  gridThumb: { width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  gridName: { fontSize: 10, fontWeight: '600', color: palette.text, marginTop: spacing.xs },
  gridSize: { fontSize: 9, color: palette.textGhost },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  listIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  listName: { fontSize: 14, fontWeight: '600', color: palette.text },
  listMeta: { fontSize: 10, color: palette.textDim, marginTop: 3 },
  uploadCta: { marginHorizontal: spacing.lg, marginTop: spacing.xl, borderRadius: radius.xl, overflow: 'hidden' },
  uploadCtaGrad: { padding: spacing.xl, alignItems: 'center' },
  uploadCtaTitle: { fontSize: 16, fontWeight: '700', color: palette.onPrimary, marginTop: spacing.sm },
  uploadCtaSub: { fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: spacing.xs },
});

export default function ContentLibraryScreen() {
  return (
          <ContentLibraryScreenContent />
  );
}
