import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api, type AuthSession } from '@/lib/api';
import {
  describeLocation,
  describeSession,
  lastUsedLabel,
  orderSessions,
  otherSessionCount,
} from '@/lib/sessions';

/**
 * Everything that can currently reach this account.
 *
 * A session here is a refresh token the server still honours, so revoking one
 * genuinely ends it rather than hiding a row. Nothing on this screen is
 * inferred: the device string, the address and the "this device" marker all
 * come from the server, and where it sent nothing the screen says so.
 */
export default function SessionsScreen() {
  const router = useRouter();

  const [sessions, setSessions] = useState<AuthSession[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  /** The id currently being revoked, which is also the in-flight guard. */
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      // The current device is identified by the token it holds; the server
      // decides which row that is.
      const list = await api.sessions(api.currentRefreshToken() ?? undefined);
      setSessions(orderSessions(list));
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const revokeOne = useCallback(
    (session: AuthSession) => {
      // Guarded on the id rather than a boolean, so two rows cannot both be
      // mid-revoke and leave the list disagreeing with the server.
      if (revoking || revokingOthers) return;

      Alert.alert(
        'Sign out this device?',
        `${describeSession(session)} will have to sign in again.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Sign out',
            style: 'destructive',
            onPress: async () => {
              setRevoking(session.id);
              try {
                await api.revokeSession(session.id);
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                // Refetched rather than spliced locally: the server is what
                // decides which sessions are still live.
                await load();
                showToast('success', 'Signed out', 'That device has been signed out.');
              } catch (err: any) {
                const message = String(err?.message ?? '').toLowerCase();
                if (message.includes('not found')) {
                  // Already gone. The outcome the person asked for is true, so
                  // this is not an error — just a stale list.
                  await load();
                } else {
                  showToast('error', 'Could not sign out', 'Please try again.');
                }
              } finally {
                setRevoking(null);
              }
            },
          },
        ],
      );
    },
    [load, revoking, revokingOthers],
  );

  const revokeOthers = useCallback(() => {
    if (revoking || revokingOthers) return;
    const others = otherSessionCount(sessions ?? []);

    Alert.alert(
      'Sign out all other devices?',
      `${others} other ${others === 1 ? 'device' : 'devices'} will have to sign in again. This device stays signed in.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out others',
          style: 'destructive',
          onPress: async () => {
            setRevokingOthers(true);
            try {
              const result = await api.revokeOtherSessions(api.currentRefreshToken() ?? undefined);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              await load();
              showToast(
                'success',
                'Signed out',
                `${result.revoked} ${result.revoked === 1 ? 'device' : 'devices'} signed out.`,
              );
            } catch {
              showToast('error', 'Could not sign out', 'Please try again.');
            } finally {
              setRevokingOthers(false);
            }
          },
        },
      ],
    );
  }, [load, revoking, revokingOthers, sessions]);

  const others = otherSessionCount(sessions ?? []);

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </Pressable>
        <Text style={s.headerTitle} accessibilityRole="header">Signed-in devices</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.textMuted} />}
      >
        {sessions === null && !failed ? (
          <View style={s.centre}>
            <ActivityIndicator color={palette.textMuted} />
            <Text style={s.muted}>Loading your devices…</Text>
          </View>
        ) : null}

        {failed ? (
          <View style={s.centre}>
            <Text style={s.muted}>
              Could not load your devices. Nothing about your account has changed.
            </Text>
            <Pressable onPress={load} accessibilityRole="button">
              <Text style={s.link}>Try again</Text>
            </Pressable>
          </View>
        ) : null}

        {!!sessions && sessions.length === 0 ? (
          <View style={s.centre}>
            <Text style={s.muted}>No signed-in devices to show.</Text>
          </View>
        ) : null}

        {sessions?.map((session) => {
          const address = describeLocation(session);
          const busy = revoking === session.id;

          return (
            <View key={session.id} style={[s.card, session.current && s.cardCurrent]}>
              <View style={s.cardTop}>
                <View style={s.flexOne}>
                  <Text style={s.device} numberOfLines={2}>
                    {describeSession(session)}
                  </Text>
                  <Text style={s.meta}>Last used {lastUsedLabel(session)}</Text>
                  {/* Shown only when the server sent one — never a guessed city. */}
                  {address ? <Text style={s.meta}>{address}</Text> : null}
                </View>

                {session.current ? (
                  <View style={s.pill}>
                    <Text style={s.pillText}>This device</Text>
                  </View>
                ) : null}
              </View>

              {!session.current ? (
                <Pressable
                  style={[s.rowAction, busy && s.busy]}
                  onPress={() => revokeOne(session)}
                  disabled={busy || revokingOthers}
                  accessibilityRole="button"
                  accessibilityState={{ busy, disabled: busy || revokingOthers }}
                  accessibilityLabel={`Sign out ${describeSession(session)}`}
                >
                  {busy ? (
                    <View style={s.row}>
                      <ActivityIndicator size="small" color={palette.danger} />
                      <Text style={s.rowActionText}>Signing out…</Text>
                    </View>
                  ) : (
                    <Text style={s.rowActionText}>Sign out</Text>
                  )}
                </Pressable>
              ) : null}
            </View>
          );
        })}

        {others > 0 ? (
          <Pressable
            style={[s.dangerButton, revokingOthers && s.busy]}
            onPress={revokeOthers}
            disabled={revokingOthers || Boolean(revoking)}
            accessibilityRole="button"
            accessibilityState={{ busy: revokingOthers }}
            accessibilityLabel="Sign out all other devices"
          >
            {revokingOthers ? (
              <View style={s.row}>
                <ActivityIndicator size="small" color={palette.danger} />
                <Text style={s.dangerText}>Signing out…</Text>
              </View>
            ) : (
              <Text style={s.dangerText}>Sign out all other devices</Text>
            )}
          </Pressable>
        ) : null}

        {!!sessions && sessions.length > 0 ? (
          <Text style={s.footnote}>
            Signing a device out ends its session immediately. It will need your password — and your
            authenticator code, if two-factor is on — to sign in again.
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerTitle: { fontSize: 16, fontWeight: '600', color: palette.text },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  centre: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl },
  muted: { color: palette.textMuted, fontSize: 14, textAlign: 'center', maxWidth: 300 },
  link: { color: palette.blue, fontSize: 14, fontWeight: '500', marginTop: spacing.sm },
  card: {
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardCurrent: { borderColor: alpha(palette.mint, 0.4) },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  flexOne: { flex: 1 },
  device: { color: palette.text, fontSize: 15, fontWeight: '600' },
  meta: { color: palette.textMuted, fontSize: 12, marginTop: 2 },
  pill: {
    backgroundColor: alpha(palette.mint, 0.14),
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: spacing.xs,
  },
  pillText: { color: palette.mint, fontSize: 11, fontWeight: '600' },
  rowAction: { alignSelf: 'flex-start', paddingVertical: 6 },
  rowActionText: { color: palette.danger, fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  busy: { opacity: 0.6 },
  dangerButton: {
    borderWidth: 1,
    borderColor: alpha(palette.danger, 0.4),
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  dangerText: { color: palette.danger, fontSize: 14, fontWeight: '600' },
  footnote: {
    color: palette.textMuted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: spacing.md,
    textAlign: 'center',
  },
});
