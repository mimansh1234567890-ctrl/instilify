import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions,
  Image, Modal, TextInput
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

const { width } = Dimensions.get('window');
const GRID_SIZE = (width - spacing.lg * 2 - spacing.sm) / 2;

type PortfolioItem = {
  id: string;
  title: string;
  brand: string;
  platform: string;
  type: 'reel' | 'post' | 'video' | 'story';
  metrics: { views: string; likes: string; engagement: string };
  color: string;
  icon: string;
};



const typeColors: Record<string, string> = {
  reel: palette.pink, post: palette.blue, video: palette.danger, story: palette.amber,
};

function PortfolioScreenContent() {
  const router = useRouter();
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [filter, setFilter] = useState('all');

  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newItemTitle, setNewItemTitle] = useState('');
  const [selectedItem, setSelectedItem] = useState<any>(null);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getPortfolio();
          setPortfolio(res.portfolio || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load portfolio', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const filtered = filter === 'all' ? portfolio : portfolio.filter(p => p.platform.toLowerCase() === filter);

  /**
   * Totals over the portfolio, not three literals.
   *
   * These were '9.55M', '750K' and '7.3%' written into the file, shown as this
   * creator's own reach on their own portfolio. `/profile/portfolio` is a stub
   * returning `{ portfolio: [] }` without touching the database, so the list
   * beneath them was always empty while the headline claimed nine and a half
   * million views.
   */
  const compact = (n: number) =>
    n >= 10_000_000 ? `${(n / 10_000_000).toFixed(1).replace(/\.0$/, '')}Cr`
    : n >= 100_000 ? `${(n / 100_000).toFixed(1).replace(/\.0$/, '')}L`
    : n >= 1_000 ? `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`
    : String(n);

  const sumOf = (k: string) => portfolio.reduce((t: number, p: any) => t + Number(p?.[k] ?? 0), 0);
  const totalViews = compact(sumOf('views'));
  const totalLikes = compact(sumOf('likes'));
  const avgEngagement = portfolio.length
    ? `${(portfolio.reduce((t: number, p: any) => t + Number(p?.engagement ?? 0), 0) / portfolio.length).toFixed(1)}%`
    : '—';

  const handleAddItem = () => {
    if (!newItemTitle) return;
    setPortfolio(prev => [
      ...prev,
      {
        id: 'new_' + Date.now(),
        title: newItemTitle,
        brand: 'Personal Project',
        platform: 'Instagram',
        type: 'post',
        metrics: { views: '0', likes: '0', engagement: '0%' },
        color: palette.blue,
        icon: 'logo-instagram'
      }
    ]);
    setShowAddModal(false);
    setNewItemTitle('');
    showToast('success', 'Added to Portfolio', 'Your new item has been added.');
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Portfolio</Text>
        <View style={s.headerActions}>
          <PressableScale
            onPress={() => setView(view === 'grid' ? 'list' : 'grid')}
            style={s.backBtn}
          >
            <Ionicons name={view === 'grid' ? 'list' : 'grid'} size={18} color={palette.text} />
          </PressableScale>
          <PressableScale onPress={() => setShowAddModal(true)} style={s.backBtn}>
            <Ionicons name="add" size={22} color={palette.text} />
          </PressableScale>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Not drawn over an empty portfolio.
            `/profile/portfolio` returns a hardcoded `{ portfolio: [] }` — no
            query, no table — so these totalled nothing and printed "0 Total
            Views · 0 Total Likes", which reads as content that got no views
            rather than as content that does not exist. */}
        {portfolio.length > 0 && (
        <View style={s.statsRow}>
          {[
            { value: totalViews, label: 'Total Views', color: palette.textDim },
            { value: totalLikes, label: 'Total Likes', color: palette.textDim },
            { value: avgEngagement, label: 'Avg Engagement', color: palette.textDim },
          ].map((stat, i) => (
            <View key={i} style={s.statCard}>
              <Text style={[s.statValue, { color: stat.color }]}>{stat.value}</Text>
              <Text style={s.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>
        )}

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {['all', 'instagram', 'youtube', 'tiktok'].map(f => (
            <PressableScale
              key={f}
              onPress={() => setFilter(f)}
              style={[s.filterChip, filter === f && s.filterChipActive]}
            >
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>
                {f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1)}
              </Text>
            </PressableScale>
          ))}
        </ScrollView>

        {/* Portfolio Grid / List */}
        {view === 'grid' ? (
          <View style={s.grid}>
            {filtered.map(item => (
              <PressableScale onPress={() => setSelectedItem(item)} key={item.id} style={s.gridItem}>
                {/* Placeholder thumbnail */}
                <View style={[s.gridThumb, { backgroundColor: alpha(item.color, 0.15) }]}>
                  <Ionicons name="play-circle" size={32} color={alpha(item.color, 0.6)} />
                  <View style={s.gridTypeBadge}>
                    <Text style={[s.gridTypeText, { color: typeColors[item.type] }]}>
                      {item.type.toUpperCase()}
                    </Text>
                  </View>
                </View>
                <View style={s.gridInfo}>
                  <Text style={s.gridTitle} numberOfLines={1}>{item.title}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                    <Ionicons name={item.icon as any} size={12} color={palette.textDim} />
                    <Text style={s.gridSub}>{item.brand}</Text>
                  </View>
                  <Text style={s.gridMetric}>{item.metrics.views} views</Text>
                </View>
              </PressableScale>
            ))}
          </View>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {filtered.map(item => (
              <PressableScale onPress={() => setSelectedItem(item)} key={item.id} style={s.listItem}>
                <View style={[s.listThumb, { backgroundColor: alpha(item.color, 0.15) }]}>
                  <Ionicons name="play-circle" size={24} color={alpha(item.color, 0.6)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.listTitle}>{item.title}</Text>
                  <Text style={s.listSub}>{item.brand} · {item.platform}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.listViews}>{item.metrics.views}</Text>
                  <Text style={[s.listEng, { color: palette.mint }]}>{item.metrics.engagement}</Text>
                </View>
              </PressableScale>
            ))}
          </View>
        )}

        {/* Add CTA */}
        <PressableScale onPress={() => setShowAddModal(true)} style={s.addCta}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.addCtaGrad}>
            <Ionicons name="cloud-upload-outline" size={24} color={palette.onPrimary} />
            <Text style={s.addCtaTitle}>Add to Portfolio</Text>
            <Text style={s.addCtaSub}>Upload content or import from social accounts</Text>
          </LinearGradient>
        </PressableScale>
      </ScrollView>

      {/* Add Item Modal */}
      <Modal visible={showAddModal} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Add Portfolio Item</Text>
              <PressableScale onPress={() => setShowAddModal(false)}>
                <Ionicons name="close" size={24} color={palette.text} />
              </PressableScale>
            </View>
            <View style={s.inputContainer}>
              <Text style={s.inputLabel}>Title</Text>
              <TextInput
                style={s.input}
                placeholder="e.g. Summer Campaign '23"
                placeholderTextColor={palette.textGhost}
                value={newItemTitle}
                onChangeText={setNewItemTitle}
              />
            </View>
            <PressableScale style={s.applyBtn} onPress={handleAddItem}>
              <Text style={s.applyBtnText}>Add Item</Text>
            </PressableScale>
          </View>
        </View>
      </Modal>

      {/* Edit Item Modal */}
      <Modal visible={!!selectedItem} transparent animationType="slide">
        <View style={s.modalOverlay}>
          <View style={s.modalContent}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Edit Item</Text>
              <PressableScale onPress={() => setSelectedItem(null)}>
                <Ionicons name="close" size={24} color={palette.text} />
              </PressableScale>
            </View>
            <View style={s.inputContainer}>
              <Text style={s.inputLabel}>Title</Text>
              <TextInput
                style={s.input}
                value={selectedItem?.title}
                onChangeText={(t) => setSelectedItem((prev: any) => ({ ...prev, title: t }))}
                placeholderTextColor={palette.textGhost}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg }}>
              <PressableScale
                style={[s.applyBtn, { flex: 1, backgroundColor: alpha(palette.danger, 0.1) }]}
                onPress={() => {
                  setPortfolio((prev: any[]) => prev.filter((i: any) => i.id !== selectedItem.id));
                  setSelectedItem(null);
                  showToast('success', 'Deleted', 'Portfolio item removed.');
                }}
              >
                <Text style={[s.applyBtnText, { color: palette.danger }]}>Delete</Text>
              </PressableScale>
              <PressableScale
                style={[s.applyBtn, { flex: 2 }]}
                onPress={() => {
                  setPortfolio((prev: any[]) => prev.map((i: any) => i.id === selectedItem.id ? selectedItem : i));
                  setSelectedItem(null);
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
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  headerActions: { flexDirection: 'row', gap: spacing.sm },
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  statCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  statValue: { fontSize: 16, fontWeight: '800' },
  statLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  filterChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  gridItem: { width: GRID_SIZE, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: palette.border },
  gridThumb: { width: '100%', height: GRID_SIZE * 0.75, alignItems: 'center', justifyContent: 'center' },
  gridTypeBadge: { position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.sm },
  gridTypeText: { fontSize: 8, fontWeight: '800' },
  gridInfo: { padding: spacing.sm },
  gridTitle: { fontSize: 12, fontWeight: '700', color: palette.text },
  gridSub: { fontSize: 10, color: palette.textDim },
  gridMetric: { fontSize: 10, color: palette.mint, fontWeight: '600', marginTop: spacing.xs },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  listThumb: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  listTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  listSub: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  listViews: { fontSize: 13, fontWeight: '700', color: palette.text },
  listEng: { fontSize: 11, fontWeight: '600', marginTop: 2 },
  addCta: { marginHorizontal: spacing.lg, marginTop: spacing.xl, borderRadius: radius.xl, overflow: 'hidden' },
  addCtaGrad: { padding: spacing.xl, alignItems: 'center' },
  addCtaTitle: { fontSize: 16, fontWeight: '700', color: palette.onPrimary, marginTop: spacing.sm },
  addCtaSub: { fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: spacing.xs },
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

export default function PortfolioScreen() {
  return (
          <PortfolioScreenContent />
  );
}
