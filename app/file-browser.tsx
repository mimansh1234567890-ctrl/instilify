import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TextInput, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api, UploadedFile } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { EmptyState } from '@/components/EmptyState';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

function FileBrowserScreenContent() {
  const router = useRouter();
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setLoading(true);
      api.listFiles()
        .then((data) => { if (!cancelled) setFiles(data); })
        .catch((err: any) => { if (!cancelled) setError(err.message); })
        .finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }, []),
  );

  const getFileIcon = (mime: string) => {
    if (mime.startsWith('image/')) return { name: 'image', color: palette.primary };
    if (mime.startsWith('video/')) return { name: 'play-circle', color: palette.amber };
    if (mime.includes('pdf')) return { name: 'document', color: '#E4405F' };
    return { name: 'document-text', color: palette.textDim };
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const filtered = files.filter(f =>
    f.name.toLowerCase().includes(search.toLowerCase()),
  );

  // Group by folder
  const folders = new Map<string, UploadedFile[]>();
  for (const f of filtered) {
    const key = f.folder || 'Uncategorized';
    if (!folders.has(key)) folders.set(key, []);
    folders.get(key)!.push(f);
  }

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Files</ScreenTitle>
        <View style={s.backBtn} />
      </View>

      <View style={s.searchRow}>
        <View style={s.searchBox}>
          <Ionicons name="search" size={16} color={palette.textGhost} />
          <TextInput
            style={s.searchInput}
            placeholder="Search files…"
            placeholderTextColor={palette.textGhost}
            value={search}
            onChangeText={setSearch}
          />
        </View>
      </View>

      {loading ? (
        <Loading size="large" color={palette.primary} style={{ marginTop: 60 }} />
      ) : error ? (
        <View style={{ alignItems: 'center', padding: 40 }}>
          <Ionicons name="alert-circle-outline" size={40} color={palette.danger} />
          <Text style={{ color: palette.textDim, marginTop: spacing.md }}>{error}</Text>
        </View>
      ) : filtered.length === 0 ? (
        <EmptyState icon="folder-open-outline" title="No files yet" subtitle="Uploaded files will appear here" />
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          {/* Folder summary cards */}
          {folders.size > 1 && (
            <>
              <Text style={s.sectionTitle}>Folders</Text>
              <View style={s.foldersGrid}>
                {[...folders.entries()].map(([folder, items]) => (
                  <View key={folder} style={s.folderCard}>
                    <View style={[s.folderIconWrap, { backgroundColor: alpha(palette.primary, 0.1) }]}>
                      <Ionicons name="folder" size={22} color={palette.primary} />
                    </View>
                    <Text style={s.folderName}>{folder}</Text>
                    <Text style={s.folderMeta}>{items.length} files · {formatSize(items.reduce((s, f) => s + f.size, 0))}</Text>
                  </View>
                ))}
              </View>
            </>
          )}

          {/* All files */}
          <Text style={s.sectionTitle}>All Files</Text>
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {filtered.map(f => {
              const icon = getFileIcon(f.mimeType);
              return (
                <View key={f.id} style={s.fileRow}>
                  <View style={[s.fileIconWrap, { backgroundColor: alpha(icon.color, 0.1) }]}>
                    <Ionicons name={icon.name as any} size={20} color={icon.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.fileName} numberOfLines={1}>{f.name}</Text>
                    <Text style={s.fileMeta}>{formatSize(f.size)} · {shortDate(f.createdAt)}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  searchRow: { paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingVertical: 10, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontSize: 14, color: palette.text },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: palette.text, paddingHorizontal: spacing.lg, marginBottom: spacing.md, marginTop: spacing.md },
  foldersGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.lg, gap: spacing.md, justifyContent: 'space-between' },
  folderCard: { width: '47%', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  folderIconWrap: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  folderName: { fontSize: 14, fontWeight: '600', color: palette.text, marginBottom: spacing.xs },
  folderMeta: { fontSize: 11, color: palette.textDim },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  fileIconWrap: { width: 40, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  fileName: { fontSize: 14, fontWeight: '600', color: palette.text, marginBottom: spacing.xs },
  fileMeta: { fontSize: 11, color: palette.textDim },
});

export default function FileBrowserScreen() {
  return <FileBrowserScreenContent />;
}
