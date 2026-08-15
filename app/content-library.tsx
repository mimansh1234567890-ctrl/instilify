import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');
const THUMB_SIZE = (width - spacing.lg * 2 - spacing.sm * 2) / 3;

type ContentItem = {
  id: string;
  title: string;
  type: 'image' | 'video' | 'reel' | 'document' | 'audio';
  campaign: string;
  status: 'approved' | 'pending' | 'revision' | 'draft';
  size: string;
  date: string;
  thumbnail: string;
};

const CONTENT: ContentItem[] = [
  { id: '1', title: 'Summer_Reel_v2.mp4', type: 'video', campaign: 'Summer Fashion', status: 'approved', size: '45.2 MB', date: '2026-08-06', thumbnail: '🎬' },
  { id: '2', title: 'Product_Shot_01.jpg', type: 'image', campaign: 'Summer Fashion', status: 'approved', size: '3.8 MB', date: '2026-08-05', thumbnail: '📸' },
  { id: '3', title: 'Behind_Scenes.mp4', type: 'video', campaign: 'Tech Review', status: 'pending', size: '120 MB', date: '2026-08-04', thumbnail: '🎥' },
  { id: '4', title: 'Caption_Brief.pdf', type: 'document', campaign: 'Summer Fashion', status: 'approved', size: '890 KB', date: '2026-08-03', thumbnail: '📄' },
  { id: '5', title: 'Voiceover_v1.mp3', type: 'audio', campaign: 'Tech Review', status: 'revision', size: '8.2 MB', date: '2026-08-02', thumbnail: '🎵' },
  { id: '6', title: 'GRWM_Final.mp4', type: 'reel', campaign: 'Beauty Series', status: 'approved', size: '32 MB', date: '2026-08-01', thumbnail: '🎬' },
  { id: '7', title: 'Flat_Lay_02.jpg', type: 'image', campaign: 'Summer Fashion', status: 'draft', size: '5.1 MB', date: '2026-07-31', thumbnail: '📸' },
  { id: '8', title: 'Unboxing_Raw.mp4', type: 'video', campaign: 'Tech Review', status: 'pending', size: '250 MB', date: '2026-07-30', thumbnail: '🎥' },
  { id: '9', title: 'Story_Template.psd', type: 'document', campaign: 'Beauty Series', status: 'approved', size: '12 MB', date: '2026-07-29', thumbnail: '📄' },
];

const typeIcons: Record<string, { icon: string; color: string }> = {
  image: { icon: 'image-outline', color: palette.pink },
  video: { icon: 'videocam-outline', color: palette.danger },
  reel: { icon: 'film-outline', color: palette.primary },
  document: { icon: 'document-text-outline', color: palette.blue },
  audio: { icon: 'musical-notes-outline', color: palette.amber },
};

const statusColors: Record<string, string> = {
  approved: palette.mint, pending: palette.amber, revision: palette.danger, draft: palette.textDim,
};

function ContentLibraryScreenContent() {
  const router = useRouter();
  const [view, setView] = useState<'grid' | 'list'>('list');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');

  const filtered = CONTENT.filter(c => {
    if (filter !== 'all' && c.type !== filter) return false;
    if (search && !c.title.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const totalSize = '477 MB';
  const totalFiles = CONTENT.length;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Content Library</Text>
        <View style={s.headerActions}>
          <TouchableOpacity onPress={() => setView(view === 'grid' ? 'list' : 'grid')} style={s.backBtn}>
            <Ionicons name={view === 'grid' ? 'list' : 'grid'} size={18} color={palette.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => notReady('Upload')} style={s.backBtn}>
            <Ionicons name="cloud-upload" size={18} color={palette.text} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Storage Info */}
        <View style={s.storageCard}>
          <View style={s.storageHeader}>
            <View>
              <Text style={s.storageTitle}>{totalFiles} Files</Text>
              <Text style={s.storageSub}>{totalSize} used of 5 GB</Text>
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
            <TouchableOpacity key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && s.filterChipActive]}>
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>
                {f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1) + 's'}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Grid View */}
        {view === 'grid' ? (
          <View style={s.grid}>
            {filtered.map(item => {
              const ti = typeIcons[item.type];
              return (
                <TouchableOpacity onPress={() => notReady('Asset preview')} key={item.id} style={s.gridItem} activeOpacity={0.7}>
                  <View style={[s.gridThumb, { backgroundColor: alpha(ti.color, 0.1) }]}>
                    <Text style={{ fontSize: 28 }}>{item.thumbnail}</Text>
                    <View style={[s.gridStatusDot, { backgroundColor: statusColors[item.status] }]} />
                  </View>
                  <Text style={s.gridName} numberOfLines={1}>{item.title}</Text>
                  <Text style={s.gridSize}>{item.size}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {filtered.map(item => {
              const ti = typeIcons[item.type];
              return (
                <TouchableOpacity onPress={() => notReady('Asset preview')} key={item.id} style={s.listItem} activeOpacity={0.7}>
                  <View style={[s.listIcon, { backgroundColor: alpha(ti.color, 0.12) }]}>
                    <Ionicons name={ti.icon as any} size={20} color={ti.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.listName} numberOfLines={1}>{item.title}</Text>
                    <Text style={s.listMeta}>{item.campaign} · {item.size} · {item.date}</Text>
                  </View>
                  <View style={[s.listStatus, { backgroundColor: alpha(statusColors[item.status], 0.12) }]}>
                    <Text style={[s.listStatusText, { color: statusColors[item.status] }]}>{item.status}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Upload CTA */}
        <TouchableOpacity onPress={() => notReady('Create')} style={s.uploadCta}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.uploadCtaGrad}>
            <Ionicons name="add-circle" size={24} color="#fff" />
            <Text style={s.uploadCtaTitle}>Upload Content</Text>
            <Text style={s.uploadCtaSub}>Images, Videos, Documents up to 500MB</Text>
          </LinearGradient>
        </TouchableOpacity>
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
  storageBadge: { backgroundColor: alpha(palette.mint, 0.12), paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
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
  gridStatusDot: { position: 'absolute', top: 6, right: 6, width: 8, height: 8, borderRadius: 4 },
  gridName: { fontSize: 10, fontWeight: '600', color: palette.text, marginTop: 4 },
  gridSize: { fontSize: 9, color: palette.textGhost },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  listIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  listName: { fontSize: 14, fontWeight: '600', color: palette.text },
  listMeta: { fontSize: 10, color: palette.textDim, marginTop: 3 },
  listStatus: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  listStatusText: { fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
  uploadCta: { marginHorizontal: spacing.lg, marginTop: spacing.xl, borderRadius: radius.xl, overflow: 'hidden' },
  uploadCtaGrad: { padding: spacing.xl, alignItems: 'center' },
  uploadCtaTitle: { fontSize: 16, fontWeight: '700', color: '#fff', marginTop: spacing.sm },
  uploadCtaSub: { fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: 4 },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */
export default function ContentLibraryScreen() {
  return (
    <FeatureGate feature="contentLibrary">
      <ContentLibraryScreenContent />
    </FeatureGate>
  );
}
