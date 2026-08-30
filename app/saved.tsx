import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { showToast } from '@/components/Toast';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';

const { width } = Dimensions.get('window');

type SavedItem = {
  id: string;
  type: 'creator' | 'campaign' | 'brand' | 'content';
  title: string;
  subtitle: string;
  meta: string;
  saved: string;
};



const typeConfig: Record<string, { icon: string; color: string; label: string }> = {
  creator: { icon: 'person', color: palette.primary, label: 'Creators' },
  campaign: { icon: 'megaphone', color: palette.amber, label: 'Campaigns' },
  brand: { icon: 'business', color: palette.mint, label: 'Brands' },
  content: { icon: 'play-circle', color: palette.pink, label: 'Content' },
};

function SavedScreenContent() {
  const router = useRouter();
  const [filter, setFilter] = useState('all');
  const [items, setItems] = useState<SavedItem[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getSaved();
          /* The endpoint answers with the domain object — `{ savedAt, type,
             campaign }` — and this screen wants something it can put in a row.
             It used to read `res.items`, a key that response has never had, so
             the list was empty however much had been saved. */
          setItems((res.saved ?? []).map((x: any) => ({
            id: x.campaign.id,
            type: 'campaign',
            title: x.campaign.title,
            subtitle: x.campaign.brand?.name ?? 'A brand',
            meta: x.campaign.niche || x.campaign.status,
            saved: new Date(x.savedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
          })));
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load saved items', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const filtered = filter === 'all' ? items : items.filter(i => i.type === filter);

  /* Removing used to drop the row from local state and nothing else, which
     was invisible only because the list was always empty. */
  const handleRemove = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const previous = items;
    setItems((prev) => prev.filter((x) => x.id !== id));
    try {
      await api.request(`/saved/campaigns/${id}`, { method: 'DELETE' });
    } catch (err) {
      setItems(previous);
      showToast('error', 'Could not remove it',
        err instanceof Error ? err.message : 'It is still saved. Try again.');
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Saved" />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Summary */}
        <View style={s.summaryRow}>
          {Object.entries(typeConfig).map(([key, cfg]) => {
            const count = items.filter(i => i.type === key).length;
            return (
              <PressableScale key={key} onPress={() => setFilter(filter === key ? 'all' : key)} style={[s.summaryChip, filter === key && { borderColor: cfg.color }]}>
                <Ionicons name={cfg.icon as any} size={16} color={cfg.color} />
                <Text style={s.summaryChipCount}>{count}</Text>
                <Text style={s.summaryChipLabel}>{cfg.label}</Text>
              </PressableScale>
            );
          })}
        </View>

        {/* Items */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.length === 0 ? (
            <EmptyState
              icon="bookmark-outline"
              title="Nothing Saved"
              subtitle="Save creators, campaigns, or content to find them here later."
              actionLabel="Explore Creators"
              onAction={() => router.push('/discover')}
            />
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
                    <PressableScale onPress={() => handleRemove(item.id)} style={s.removeBtn} accessibilityLabel="Remove from saved">
                      <Ionicons name="bookmark" size={18} color={palette.primary} />
                    </PressableScale>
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
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  summaryRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  summaryChip: { flex: 1, alignItems: 'center', paddingVertical: spacing.md, borderRadius: radius.lg, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, gap: 2 },
  summaryChipCount: { fontSize: 16, fontWeight: '800', color: palette.text },
  summaryChipLabel: { fontSize: 8, color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.5 },
  savedCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  savedCardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  savedIcon: { width: 42, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  savedTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  savedSubtitle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  savedMeta: { fontSize: 10, color: palette.textGhost, marginTop: 3 },
  removeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: alpha(palette.primary, 0.1), alignItems: 'center', justifyContent: 'center' },
  savedFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  typeBadge: { paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  typeBadgeText: { fontSize: 9, fontWeight: '700' },
  savedTime: { fontSize: 10, color: palette.textGhost },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60, gap: spacing.md },
  emptyText: { fontSize: 14, color: palette.textGhost },
});

export default function SavedScreen() {
  return (
          <SavedScreenContent />
  );
}
