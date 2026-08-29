import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { shortDate } from '@/lib/dates';
import { showToast } from '@/components/Toast';

const PLATFORM_META: Record<string, { name: string; icon: string; color: string; supported: boolean }> = {
  YOUTUBE: { name: 'YouTube', icon: 'logo-youtube', color: '#FF0000', supported: true },
  INSTAGRAM: { name: 'Instagram', icon: 'logo-instagram', color: '#E4405F', supported: true },
  TIKTOK: { name: 'TikTok', icon: 'logo-tiktok', color: '#000000', supported: true },
  TWITTER: { name: 'X (Twitter)', icon: 'logo-twitter', color: '#1DA1F2', supported: true },
  LINKEDIN: { name: 'LinkedIn', icon: 'logo-linkedin', color: '#0A66C2', supported: true },
  FACEBOOK: { name: 'Facebook', icon: 'logo-facebook', color: '#1877F2', supported: true },
};

type SocialAccount = {
  id: string;
  platform: string;
  username: string;
  avatarUrl?: string;
  status: 'CONNECTED' | 'TOKEN_EXPIRED' | 'DISCONNECTED' | 'REVOKED';
  lastSyncedAt?: string;
  lastSyncError?: string;
  snapshots: Array<{
    followers: number;
    mediaCount: number;
    totalViews: number;
    fetchedAt: string;
  }>;
};

function formatFollowers(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

function timeAgo(date: string): string {
  const diff = Date.now() - new Date(date).getTime();
  const days = Math.floor(diff / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return shortDate(date);
}

function isStale(date?: string): boolean {
  if (!date) return true;
  return Date.now() - new Date(date).getTime() > 7 * 86_400_000;
}

export default function ConnectSocialsScreen() {
  const router = useRouter();
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState<string | null>(null);

  const fetchAccounts = useCallback(async () => {
    try {
      const data = await api.request('/social-accounts');
      setAccounts(data);
    } catch {
      // silently fail — screen shows empty state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAccounts();
  }, [fetchAccounts]);

  const handleConnect = async (platform: string) => {
    const meta = PLATFORM_META[platform];
    setConnecting(platform);

    /*
     * Two things were wrong with this, and the screen above it promises
     * "verified audience data helps brands trust your profile".
     *
     * There was no `catch` — only `try`/`finally` — so a failed connection
     * cleared the spinner and said nothing. Pressed in a browser against a
     * server without the social encryption key, the request returned 500, an
     * unhandled ApiError went to the console, and the screen did not change by
     * a pixel. A dead button on the one path that produces audience evidence.
     *
     * And it announced "Successfully connected" for a link that fetched
     * nothing. The account is connected; no audience has been read, and the
     * sync that reads it is a separate control further down this screen. The
     * server used to paper over that by inventing follower numbers, which is
     * exactly what made the wording feel true.
     */
    try {
      const newAccount = await api.simulateConnectSocial(platform) as SocialAccount;
      setAccounts(prev => [newAccount, ...prev]);
      showToast(
        'success',
        `${meta?.name || platform} linked`,
        'No audience figures yet — run a sync to fetch them.',
      );
    } catch (err) {
      showToast(
        'error',
        `Could not link ${meta?.name || platform}`,
        err instanceof Error ? err.message : 'Nothing was connected. Try again.',
      );
    } finally {
      setConnecting(null);
    }
  };

  const handleDisconnect = async (account: SocialAccount) => {
    const meta = PLATFORM_META[account.platform];
    if (!(await confirm({
      title: `Disconnect ${meta?.name || account.platform}?`,
      message: 'Your verified audience history will be kept. You can reconnect at any time.',
      confirmLabel: 'Disconnect',
      destructive: true,
    }))) return;
    try {
      if (account.id.length < 10) {
        // Mock account created locally
        setAccounts(prev => prev.filter(a => a.id !== account.id));
      } else {
        await api.request(`/social-accounts/${account.id}`, { method: 'DELETE' });
        fetchAccounts();
      }
    } catch {
      showToast('error', 'Could not disconnect', 'The account is still linked. Try again.');
    }
  };

  /*

   * Feedback through the toast, not `Alert.alert`.

   *

   * React Native Web has no implementation of that call, so on web tapping Sync

   * produced nothing at all — no confirmation, and a failure that fell silently

   * on the floor. These three are notices rather than questions, which is what

   * the toast is for.

   */

  const handleSync = async (accountId: string) => {
    try {
      await api.request(`/social-accounts/${accountId}/sync`, { method: 'POST' });
      showToast('success', 'Sync scheduled', 'Your audience figures update shortly.');
      setTimeout(fetchAccounts, 3000);
    } catch {
      showToast('error', 'Could not schedule sync', 'Nothing was requested. Try again.');
    }
  };

  const connected = accounts.filter(a => a.status === 'CONNECTED' || a.status === 'TOKEN_EXPIRED');
  const supportedPlatforms = Object.entries(PLATFORM_META);
  const connectedPlatforms = new Set(accounts.map(a => a.platform));
  const availablePlatforms = supportedPlatforms.filter(([key]) => !connectedPlatforms.has(key));

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Connect Socials</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={s.infoBanner}>
          <Ionicons name="shield-checkmark" size={16} color={palette.mint} />
          <Text style={s.infoText}>We use read-only access. We never post on your behalf. Your verified audience data helps brands trust your profile.</Text>
        </View>

        {loading ? (
          <ActivityIndicator color={palette.primary} style={{ marginTop: 40 }} />
        ) : (
          <>
            {/* Connected accounts */}
            {connected.length > 0 && (
              <>
                <Text style={s.sectionTitle}>Connected ({connected.length})</Text>
                <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
                  {connected.map(account => {
                    const meta = PLATFORM_META[account.platform];
                    const snapshot = account.snapshots?.[0];
                    const stale = isStale(account.lastSyncedAt ?? undefined);
                    const expired = account.status === 'TOKEN_EXPIRED';

                    return (
                      <View key={account.id} style={[s.platformCard, expired ? s.platformCardExpired : s.platformCardConnected]}>
                        <View style={[s.platformIcon, { backgroundColor: alpha(meta?.color || palette.textDim, 0.12) }]}>
                          <Ionicons name={(meta?.icon || 'globe') as any} size={20} color={meta?.color || palette.textDim} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={s.platformName}>{meta?.name || account.platform}</Text>
                          {snapshot ? (
                            <Text style={s.platformHandle}>
                              {formatFollowers(snapshot.followers)} subscribers
                              {' · '}
                              <Text style={{ color: stale ? palette.amber : palette.mint }}>
                                verified {timeAgo(snapshot.fetchedAt)}
                              </Text>
                              {stale && ' ⚠'}
                            </Text>
                          ) : (
                            <Text style={s.platformHandle}>{account.username || 'Syncing…'}</Text>
                          )}
                          {!!expired && (
                            <Text style={[s.platformHandle, { color: palette.danger }]}>
                              Token expired — tap to reconnect
                            </Text>
                          )}
                        </View>

                        {expired ? (
                          <PressableScale
                            onPress={() => handleConnect(account.platform)}
                            style={s.reconnectBtn}
                          >
                            <Ionicons name="refresh" size={14} color={palette.amber} />
                            <Text style={[s.connectBtnText, { color: palette.amber }]}>Reconnect</Text>
                          </PressableScale>
                        ) : (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <View style={s.connectedBadge}>
                              <Ionicons name="checkmark-circle" size={14} color={palette.mint} />
                            </View>
                            <PressableScale onPress={() => handleSync(account.id)} style={s.syncBtn}>
                              <Ionicons name="sync" size={12} color={palette.textDim} />
                            </PressableScale>
                            <PressableScale onPress={() => handleDisconnect(account)} style={s.disconnectBtn}>
                              <Ionicons name="ellipsis-horizontal" size={16} color={palette.textDim} />
                            </PressableScale>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              </>
            )}

            {/* Available platforms */}
            <Text style={s.sectionTitle}>
              {connected.length > 0 ? 'Add More Platforms' : 'Connect a Platform'}
            </Text>
            <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
              {availablePlatforms.map(([key, meta]) => (
                <PressableScale
                  key={key}
                  onPress={() => handleConnect(key)}
                  style={s.platformCard}
                  disabled={connecting === key}
                >
                  <View style={[s.platformIcon, { backgroundColor: alpha(meta.color, 0.12) }]}>
                    <Ionicons name={meta.icon as any} size={20} color={meta.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.platformName}>{meta.name}</Text>
                    <Text style={s.platformHandle}>
                      Tap to connect
                    </Text>
                  </View>
                  {connecting === key ? (
                    <ActivityIndicator size="small" color={palette.primary} />
                  ) : (
                    <View style={s.connectBtn}>
                      <Ionicons name="add" size={16} color={palette.primary} />
                      <Text style={s.connectBtnText}>Connect</Text>
                    </View>
                  )}
                </PressableScale>
              ))}
            </View>
          </>
        )}

        <View style={s.helpCard}>
          <Ionicons name="information-circle-outline" size={16} color={palette.textDim} />
          <Text style={s.helpText}>
            Connecting your platforms enables verified audience metrics on your profile.
            Brands see both your own reported numbers and the verified data — nothing is
            replaced or overwritten.
          </Text>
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
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.md, borderRadius: radius.lg, backgroundColor: alpha(palette.mint, 0.06), borderWidth: 1, borderColor: alpha(palette.mint, 0.15) },
  infoText: { flex: 1, fontSize: 11, color: palette.textDim, lineHeight: 16 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  platformCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  platformCardConnected: { borderColor: alpha(palette.mint, 0.15) },
  platformCardExpired: { borderColor: alpha(palette.amber, 0.3) },
  platformIcon: { width: 42, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  platformName: { fontSize: 14, fontWeight: '700', color: palette.text },
  platformHandle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  connectedBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  disconnectBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  syncBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  reconnectBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: alpha(palette.amber, 0.08), borderWidth: 1, borderColor: alpha(palette.amber, 0.15) },
  connectBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: alpha(palette.primary, 0.08), borderWidth: 1, borderColor: alpha(palette.primary, 0.15) },
  connectBtnText: { fontSize: 11, fontWeight: '600', color: palette.primary },
  helpCard: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginHorizontal: spacing.lg, marginTop: spacing.xl, padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  helpText: { flex: 1, fontSize: 11, color: palette.textDim, lineHeight: 16 },
});
