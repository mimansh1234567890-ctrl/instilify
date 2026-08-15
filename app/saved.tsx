import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type SavedItem = {
  id: string;
  type: 'creator' | 'campaign' | 'brand' | 'content';
  title: string;
  subtitle: string;
  meta: string;
  saved: string;
};

const SAVED: SavedItem[] = [
  { id: '1', type: 'creator', title: 'Priya Sharma', subtitle: '1.2M followers · Fashion', meta: '9.1% engagement', saved: '2h ago' },
  { id: '2', type: 'campaign', title: 'Summer Fashion 2026', subtitle: 'Nike India · ₹2.5L budget', meta: 'Active · 4 creators', saved: '5h ago' },
  { id: '3', type: 'brand', title: "L'Oréal India", subtitle: 'Beauty & Cosmetics', meta: '12 campaigns · ₹18L spent', saved: '1d ago' },
  { id: '4', type: 'creator', title: 'Rahul Tech Reviews', subtitle: '890K followers · Tech', meta: '6.8% engagement', saved: '1d ago' },
  { id: '5', type: 'content', title: 'Summer Reel #2', subtitle: 'Instagram · 1.2M views', meta: '95K likes · 4.2K comments', saved: '2d ago' },
  { id: '6', type: 'campaign', title: 'Gaming Launch Q3', subtitle: 'Riot Games · ₹8L budget', meta: 'Planning · 0 creators', saved: '3d ago' },
  { id: '7', type: 'brand', title: 'Samsung India', subtitle: 'Electronics & Tech', meta: '8 campaigns · ₹12L spent', saved: '1w ago' },
  { id: '8', type: 'content', title: 'Product Review Tutorial', subtitle: 'YouTube · 890K views', meta: '45K likes · 2.8K comments', saved: '1w ago' },
];

const typeConfig: Record<string, { icon: string; color: string; label: string }> = {
  creator: { icon: 'person', color: palette.primary, label: 'Creators' },
  campaign: { icon: 'megaphone', color: palette.amber, label: 'Campaigns' },
  brand: { icon: 'business', color: palette.mint, label: 'Brands' },
  content: { icon: 'play-circle', color: palette.pink, label: 'Content' },
};

function SavedScreenContent() {
  const router = useRouter();
  const [filter, setFilter] = useState('all');
  const [items, setItems] = useState(SAVED);

  const filtered = filter === 'all' ? items : items.filter(i => i.type === filter);

  const handleRemove = (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setItems(prev => prev.filter(i => i.id !== id));
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Saved</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Summary */}
        <View style={s.summaryRow}>
          {Object.entries(typeConfig).map(([key, cfg]) => {
            const count = items.filter(i => i.type === key).length;
            return (
              <TouchableOpacity key={key} onPress={() => setFilter(filter === key ? 'all' : key)} style={[s.summaryChip, filter === key && { borderColor: cfg.color }]}>
                <Ionicons name={cfg.icon as any} size={16} color={cfg.color} />
                <Text style={s.summaryChipCount}>{count}</Text>
                <Text style={s.summaryChipLabel}>{cfg.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Items */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.length === 0 ? (
            <View style={s.emptyState}>
              <Ionicons name="bookmark-outline" size={48} color={palette.textGhost} />
              <Text style={s.emptyText}>No saved items</Text>
            </View>
          ) : (
            filtered.map(item => {
              const cfg = typeConfig[item.type];
              return (
                <View key={item.id} style={s.savedCard}>
                  <View style={s.savedCardTop}>
                    <View style={[s.savedIcon, { backgroundColor: alpha(cfg.color, 0.12) }]}>
                      <Ionicons name={cfg.icon as any} size={18} color={cfg.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.savedTitle}>{item.title}</Text>
                      <Text style={s.savedSubtitle}>{item.subtitle}</Text>
                      <Text style={s.savedMeta}>{item.meta}</Text>
                    </View>
                    <TouchableOpacity onPress={() => handleRemove(item.id)} style={s.removeBtn}>
                      <Ionicons name="bookmark" size={18} color={palette.primary} />
                    </TouchableOpacity>
                  </View>
                  <View style={s.savedFooter}>
                    <View style={[s.typeBadge, { backgroundColor: alpha(cfg.color, 0.08) }]}>
                      <Text style={[s.typeBadgeText, { color: cfg.color }]}>{cfg.label}</Text>
                    </View>
                    <Text style={s.savedTime}>Saved {item.saved}</Text>
                  </View>
                </View>
              );
            })
          )}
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
  summaryRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  summaryChip: { flex: 1, alignItems: 'center', paddingVertical: spacing.md, borderRadius: radius.lg, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, gap: 2 },
  summaryChipCount: { fontSize: 16, fontWeight: '800', color: palette.text },
  summaryChipLabel: { fontSize: 8, color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.5 },
  savedCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  savedCardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  savedIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  savedTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  savedSubtitle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  savedMeta: { fontSize: 10, color: palette.textGhost, marginTop: 3 },
  removeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: alpha(palette.primary, 0.1), alignItems: 'center', justifyContent: 'center' },
  savedFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  typeBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  typeBadgeText: { fontSize: 9, fontWeight: '700' },
  savedTime: { fontSize: 10, color: palette.textGhost },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60, gap: spacing.md },
  emptyText: { fontSize: 14, color: palette.textGhost },
});

/**
 * Gated: this screen renders invented figures. See `lib/features.ts`.
 */
export default function SavedScreen() {
  return (
    <FeatureGate feature="savedContent">
      <SavedScreenContent />
    </FeatureGate>
  );
}
