import React, { useState, useEffect } from 'react';
import {
  View, Text, ScrollView, StyleSheet, ActivityIndicator, Alert
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api, PUBLIC_HOST } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { showToast } from '@/components/Toast';
import * as Clipboard from 'expo-clipboard';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

export default function TrackingLinksScreen() {
  const router = useRouter();
  const [links, setLinks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadLinks() {
      try {
        const data = await api.getMyTrackingLinks();
        setLinks(data);
      } catch (err) {
        console.warn('Failed to load tracking links', err);
      } finally {
        setLoading(false);
      }
    }
    loadLinks();
  }, []);

  const handleCopy = async (code: string) => {
    /*
     * Built from the configured host, not hardcoded.
     *
     * This read `https://api.instilify.com/t/${code}` under a comment that
     * began "Assuming" — and the assumption was wrong. `setGlobalPrefix('api')`
     * put the redirect at `/api/t/:code`, so every link a creator copied and
     * shared was a 404: the buyer saw nothing, no conversion was recorded and
     * no commission accrued. `main.ts` now excludes that one route from the
     * prefix, and this builds the link against whatever host the app is
     * actually talking to.
     */
    const url = `${PUBLIC_HOST}/t/${code}`;
    await Clipboard.setStringAsync(url);
    showToast('success', 'Copied', 'Tracking link copied.');
  };

  const handleDeactivate = async (id: string) => {
    if (!(await confirm({
      title: 'Deactivate link?',
      message: 'Traffic to this link will no longer be tracked or redirected.',
      confirmLabel: 'Deactivate',
      destructive: true,
    }))) return;
    try {
      await api.deactivateTrackingLink(id);
      setLinks(links.map((l) => (l.id === id ? { ...l, active: false } : l)));
    } catch {
      showToast('error', 'Could not deactivate', 'The link is still active.');
    }
  };

  return (
    <SafeAreaView style={s.safeArea} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <PressableScale hitSlop={2} style={s.backBtn} onPress={() => router.back()} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>My Tracking Links</ScreenTitle>
        <View style={{ width: 40 }} />
      </View>

      {/* Content */}
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {/* Instructions for links you have. Printed above an empty list it
            described something that does not exist yet, and the empty state
            underneath already explains where links come from. */}
        {links.length > 0 && (
          <Text style={s.description}>
            Use these unique links when posting content. All clicks and conversions are
            automatically attributed to you.
          </Text>
        )}

        {loading ? (
          <Loading color={palette.primary} style={{ marginTop: spacing.xl }} />
        ) : links.length === 0 ? (
          <View style={s.emptyState}>
            <Ionicons name="link" size={48} color={palette.textMuted} />
            <Text style={s.emptyTitle}>No Tracking Links</Text>
            <Text style={s.emptyText}>You haven't been assigned any tracking links yet. They are created automatically when a brand enables tracking for a campaign.</Text>
          </View>
        ) : (
          links.map((link) => (
            <View key={link.id} style={[s.card, !link.active && s.cardInactive]}>
              <View style={s.cardHeader}>
                <View style={s.cardHeaderLeft}>
                  <Text style={s.campaignName}>{link.campaign?.title || 'Unknown Campaign'}</Text>
                  {!link.active && <Text style={s.inactiveBadge}>INACTIVE</Text>}
                </View>
                {!!link.active && (
                  <PressableScale onPress={() => handleDeactivate(link.id)} style={s.deactivateBtn} accessibilityLabel="Deactivate this link">
                    <Ionicons name="close-circle-outline" size={20} color={palette.textMuted} />
                  </PressableScale>
                )}
              </View>

              <View style={s.statsRow}>
                <View style={s.statBox}>
                  <Text style={s.statLabel}>Clicks</Text>
                  <Text style={s.statValue}>{link.totalClicks}</Text>
                </View>
                <View style={s.statDivider} />
                <View style={s.statBox}>
                  <Text style={s.statLabel}>Unique</Text>
                  <Text style={s.statValue}>{link.uniqueClicks}</Text>
                </View>
                <View style={s.statDivider} />
                <View style={s.statBox}>
                  <Text style={s.statLabel}>Conversions</Text>
                  <Text style={s.statValue}>{link.conversions}</Text>
                </View>
              </View>

              <PressableScale 
                style={[s.copyBtn, !link.active && { opacity: 0.5 }]} 
                onPress={() => handleCopy(link.shortCode)}
                disabled={!link.active}
              >
                <Ionicons name="copy-outline" size={18} color="#fff" />
                <Text style={s.copyBtnText}>Copy Shortlink</Text>
              </PressableScale>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl * 2 },
  description: { fontSize: 14, color: palette.textDim, marginBottom: spacing.xl, lineHeight: 20 },
  
  card: {
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: palette.border,
  },
  cardInactive: {
    opacity: 0.7,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.lg,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  campaignName: {
    fontSize: 16,
    fontWeight: '600',
    color: palette.text,
  },
  inactiveBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: palette.danger,
    backgroundColor: alpha(palette.danger, 0.1),
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
  deactivateBtn: {
    padding: spacing.xs,
  },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: palette.bg,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 12,
    color: palette.textDim,
    marginBottom: spacing.xs,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '700',
    color: palette.text,
  },
  statDivider: {
    width: 1,
    backgroundColor: palette.border,
    marginHorizontal: spacing.sm,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: palette.primary,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  copyBtnText: {
    color: palette.onPrimary,
    fontSize: 15,
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: palette.text,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  emptyText: {
    fontSize: 14,
    color: palette.textDim,
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: spacing.xl,
  },
});
