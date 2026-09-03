import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useFocusEffect } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/EmptyState';
import { Loading } from '@/components/Loading';
import { PressableScale } from '@/components/motion';
import { ScreenTitle } from '@/components/ScreenTitle';
import { showToast } from '@/components/Toast';
import { palette, radius, spacing } from '@/constants/theme';
import { api, type BlockedAccount } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { shortDate } from '@/lib/dates';

/**
 * Who you have blocked, and the way back.
 *
 * A block is reversible and easy to forget. Without a list it is a setting
 * somebody applies in a bad moment and then cannot find again — and because
 * blocking here also stops the other person messaging *them*, a forgotten
 * block silently ends a working relationship.
 */
export default function BlockedAccountsScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<BlockedAccount[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = React.useCallback(() => {
    api.myBlocks().then(setRows).catch(() => setRows([]));
  }, []);

  useFocusEffect(load);

  const unblock = async (row: BlockedAccount) => {
    const name = row.blocked.name || 'this account';
    const ok = await confirm({
      title: `Unblock ${name}?`,
      message: 'You will be able to message each other again.',
      confirmLabel: 'Unblock',
    });
    if (!ok) return;

    setBusy(row.id);
    try {
      await api.unblockUser(row.blocked.id);
      // Removed here rather than refetched: the row is gone either way, and a
      // list that flickers back before disappearing reads as a failed tap.
      setRows((current) => (current ?? []).filter((r) => r.id !== row.id));
      showToast('success', 'Unblocked', `You and ${name} can message again.`);
    } catch (err) {
      showToast('error', 'Could not unblock', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={24} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Blocked accounts</ScreenTitle>
        <View style={s.backBtn} />
      </View>

      <ScrollView contentContainerStyle={s.content}>
        {rows === null ? (
          <Loading color={palette.textDim} style={{ marginVertical: spacing.xl }} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon="checkmark-circle-outline"
            title="Nobody is blocked"
            subtitle="You can block someone from their profile. It stops messages between you both ways."
          />
        ) : (
          <>
            <Text style={s.note}>
              Blocking stops messages in both directions. It does not hide your profile, and it
              does not cancel a deal — an escrow that still holds money has to be settled or
              disputed first.
            </Text>

            {rows.map((row) => (
              <View key={row.id} style={s.row}>
                <View style={s.rowMain}>
                  <Text style={s.name}>{row.blocked.name}</Text>
                  {row.blocked.handle ? (
                    <Text style={s.handle}>@{row.blocked.handle}</Text>
                  ) : null}
                  <Text style={s.meta}>
                    Blocked {shortDate(row.createdAt)}
                    {row.reason ? ` · ${row.reason}` : ''}
                  </Text>
                </View>
                <PressableScale
                  onPress={() => unblock(row)}
                  disabled={busy === row.id}
                  style={s.unblock}
                  accessibilityRole="button"
                  accessibilityLabel={`Unblock ${row.blocked.name}`}
                  accessibilityState={{ disabled: busy === row.id, busy: busy === row.id }}
                >
                  <Text style={s.unblockText}>{busy === row.id ? '…' : 'Unblock'}</Text>
                </PressableScale>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  content: { padding: spacing.lg, gap: spacing.sm },
  note: { color: palette.textDim, fontSize: 13, lineHeight: 19, marginBottom: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  rowMain: { flex: 1 },
  name: { color: palette.text, fontSize: 15, fontWeight: '700' },
  handle: { color: palette.textDim, fontSize: 13, marginTop: 1 },
  meta: { color: palette.textMuted, fontSize: 12, marginTop: 4 },
  unblock: {
    minHeight: 44,
    minWidth: 88,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unblockText: { color: palette.primarySoft, fontSize: 14, fontWeight: '700' },
});
