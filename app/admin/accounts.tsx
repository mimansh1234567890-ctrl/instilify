import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Loading } from '@/components/Loading';
import { ReasonPrompt } from '@/components/ReasonPrompt';
import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { useStaff } from '@/lib/useStaff';

/**
 * Accounts.
 *
 * Suspending is the only control here that changes what a person can do, and
 * it is enforced on the server for every request — not written as a label an
 * admin list happens to show. The copy says so, because staff reading
 * "Suspended" need to know whether the account is actually stopped.
 *
 * Verifying is the opposite: it changes nothing a person can do, and only
 * means anything because who did it and when are recorded.
 */

type Account = {
  id: string;
  name: string;
  handle: string;
  email: string;
  role: string;
  verified: boolean;
  verifiedAt: string | null;
  suspendedAt: string | null;
  suspendedReason: string | null;
  deletedAt: string | null;
  createdAt: string;
};

/**
 * One literal per member, not `'suspend' | 'unsuspend'` on a shared one.
 *
 * With two literals on one member, ruling both out leaves that member in the
 * union with `kind: never` rather than removing it — so `next`, which only the
 * verify case has, stayed unreachable however it was checked.
 */
type Pending =
  | { kind: 'suspend'; user: Account }
  | { kind: 'unsuspend'; user: Account }
  | { kind: 'verify'; user: Account; next: boolean };

const ROLES = ['', 'CREATOR', 'BRAND', 'AGENCY', 'ADMIN', 'SUPER_ADMIN'];

/**
 * The prompt's words, worked out where the union still narrows.
 *
 * Inline in JSX these were a chain of `pending?.kind === …` ternaries, and
 * optional chaining does not narrow a discriminated union — so `next`, which
 * only the verify case has, was a type error rather than a check.
 */
function promptTitle(p: Pending | null): string {
  if (!p) return '';
  if (p.kind === 'suspend') return `Suspend ${p.user.name}?`;
  if (p.kind === 'unsuspend') return `Lift the suspension on ${p.user.name}?`;
  return p.next ? `Verify ${p.user.name}?` : `Remove verification from ${p.user.name}?`;
}

function promptDescription(p: Pending | null): string {
  if (!p) return '';
  if (p.kind === 'suspend') {
    return 'They cannot sign in, and the token they are holding stops working on their next request. Money already in escrow is untouched.';
  }
  if (p.kind === 'unsuspend') return 'They can sign in again immediately.';
  return p.next
    ? 'Verification changes nothing they can do. It records that you vouched for them, with your name against it.'
    : 'The badge goes, and so does the record of who vouched — an unverified account should carry no trace of a claim nobody is making.';
}

export default function AdminAccounts() {
  const { canOperate } = useStaff();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [rows, setRows] = useState<Account[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const res = (await api.opsSearchUsers({ q, role })) as { users: Account[]; total: number };
      setRows(res.users ?? []);
      setTotal(res.total ?? 0);
      setState('ok');
    } catch {
      setRows([]);
      setState('failed');
    }
  }, [q, role]);

  useEffect(() => {
    // Debounced so typing a name does not fire a query per keystroke.
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  const act = async (reason: string) => {
    // Copied to a local so the discriminant narrows and stays narrowed across
    // the awaits below; `pending` is state and TypeScript cannot assume it
    // holds still.
    const p = pending;
    if (!p) return;
    setBusy(true);
    try {
      if (p.kind === 'suspend') {
        await api.opsSuspendUser(p.user.id, reason);
        showToast('success', 'Suspended', 'They are signed out everywhere, on their next request.');
      } else if (p.kind === 'unsuspend') {
        await api.opsUnsuspendUser(p.user.id, reason);
        showToast('success', 'Suspension lifted', 'They can sign in again.');
      } else {
        await api.opsSetVerified(p.user.id, p.next, reason);
        showToast(
          'success',
          p.next ? 'Verified' : 'Verification removed',
          'Recorded against your account.',
        );
      }
      load();
    } catch (e) {
      showToast('error', 'Not done', e instanceof Error ? e.message : 'The server refused.');
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  return (
    <SafeAreaView style={s.container}>
      <ScreenHeader title="Accounts" />
      <ScrollView
        contentContainerStyle={s.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={palette.textDim} />}>

        <TextInput
          style={s.search}
          value={q}
          onChangeText={setQ}
          placeholder="Name, handle or email"
          placeholderTextColor={palette.textGhost}
          autoCapitalize="none"
          accessibilityLabel="Search accounts by name, handle or email"
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters}>
          {ROLES.map((r) => (
            <PressableScale
              key={r || 'all'}
              style={[s.chip, role === r && s.chipOn]}
              accessibilityRole="button"
              accessibilityLabel={r ? `Show only ${r.replace('_', ' ').toLowerCase()} accounts` : 'Show every role'}
              onPress={() => setRole(r)}>
              <Text style={[s.chipText, role === r && s.chipTextOn]}>
                {r ? r.replace('_', ' ').toLowerCase() : 'everyone'}
              </Text>
            </PressableScale>
          ))}
        </ScrollView>

        {state === 'loading' ? (
          <Loading label="Searching accounts" />
        ) : state === 'failed' ? (
          <View style={s.card}>
            <Text style={s.cardBody}>
              The search did not run. An empty list here would not mean there are no accounts.
            </Text>
          </View>
        ) : (
          <>
            <Text style={s.count}>
              {rows.length === total ? `${total} accounts` : `${rows.length} of ${total} accounts`}
            </Text>

            {rows.map((u) => (
              <View key={u.id} style={[s.row, u.suspendedAt ? s.rowSuspended : null]}>
                <View style={s.rowTop}>
                  <View style={{ flex: 1 }}>
                    <View style={s.nameLine}>
                      <Text style={s.name} numberOfLines={1}>{u.name}</Text>
                      {u.verified ? (
                        <Ionicons
                          name="checkmark-circle"
                          size={15}
                          color={palette.mint}
                          accessibilityLabel="Verified"
                        />
                      ) : null}
                    </View>
                    <Text style={s.meta} numberOfLines={1}>@{u.handle} · {u.email}</Text>
                    <Text style={s.meta}>
                      {u.role.replace('_', ' ').toLowerCase()} · joined {shortDate(u.createdAt)}
                    </Text>
                  </View>
                </View>

                {u.suspendedAt ? (
                  <Text style={s.suspended}>
                    Suspended {shortDate(u.suspendedAt)} — {u.suspendedReason || 'no reason recorded'}.
                    They cannot sign in and any token they hold is refused.
                  </Text>
                ) : null}
                {u.deletedAt ? <Text style={s.deleted}>Deleted {shortDate(u.deletedAt)}.</Text> : null}

                <View style={s.actions}>
                  <PressableScale
                    style={[s.btn, !canOperate && s.btnOff]}
                    disabled={!canOperate || !!u.deletedAt}
                    accessibilityRole="button"
                    accessibilityLabel={u.verified ? `Remove verification from ${u.name}` : `Verify ${u.name}`}
                    onPress={() => setPending({ kind: 'verify', user: u, next: !u.verified })}>
                    <Text style={[s.btnText, !canOperate && s.btnTextOff]}>
                      {u.verified ? 'Unverify' : 'Verify'}
                    </Text>
                  </PressableScale>

                  <PressableScale
                    style={[s.btn, u.suspendedAt ? null : s.btnDanger, !canOperate && s.btnOff]}
                    disabled={!canOperate || !!u.deletedAt}
                    accessibilityRole="button"
                    accessibilityLabel={
                      u.suspendedAt
                        ? `Lift the suspension on ${u.name}`
                        : `Suspend ${u.name}. They will be unable to sign in.`
                    }
                    onPress={() => setPending({ kind: u.suspendedAt ? 'unsuspend' : 'suspend', user: u })}>
                    <Text
                      style={[
                        s.btnText,
                        u.suspendedAt ? null : s.btnTextDanger,
                        !canOperate && s.btnTextOff,
                      ]}>
                      {u.suspendedAt ? 'Lift suspension' : 'Suspend'}
                    </Text>
                  </PressableScale>
                </View>
              </View>
            ))}

            {rows.length === 0 ? (
              <View style={s.card}>
                <Text style={s.cardBody}>No account matches that.</Text>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      <ReasonPrompt
        visible={pending !== null}
        title={promptTitle(pending)}
        description={promptDescription(pending)}
        placeholder="Why?"
        destructive={pending?.kind === 'suspend'}
        confirmLabel={busy ? 'Working…' : pending?.kind === 'suspend' ? 'Suspend' : 'Confirm'}
        onSubmit={act}
        onCancel={() => setPending(null)}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, paddingBottom: spacing.xxl * 2, gap: spacing.sm },
  search: {
    backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.md,
    minHeight: 48, color: palette.text, fontSize: 15,
  },
  filters: { gap: spacing.xs, paddingVertical: spacing.xs },
  chip: {
    paddingHorizontal: spacing.md, minHeight: 36, borderRadius: radius.pill,
    justifyContent: 'center', backgroundColor: palette.surface,
  },
  chipOn: { backgroundColor: alpha(palette.primary, 0.18) },
  chipText: { color: palette.textMuted, fontSize: 12.5, fontWeight: '600', textTransform: 'capitalize' },
  chipTextOn: { color: palette.primary },
  count: {
    color: palette.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.5,
    textTransform: 'uppercase', marginTop: spacing.sm,
  },
  row: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface, gap: spacing.sm },
  rowSuspended: { borderWidth: 1, borderColor: alpha(palette.danger, 0.35) },
  rowTop: { flexDirection: 'row', gap: spacing.sm },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: palette.text, fontSize: 15.5, fontWeight: '700', flexShrink: 1 },
  meta: { color: palette.textMuted, fontSize: 12.5, marginTop: 2 },
  suspended: { color: palette.danger, fontSize: 12.5, lineHeight: 18 },
  deleted: { color: palette.textDim, fontSize: 12.5 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  btn: {
    minHeight: 44, paddingHorizontal: spacing.lg, borderRadius: radius.md,
    alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surfaceHigh,
  },
  btnDanger: { backgroundColor: alpha(palette.danger, 0.14) },
  btnOff: { opacity: 0.5 },
  btnText: { color: palette.text, fontSize: 13.5, fontWeight: '700' },
  btnTextDanger: { color: palette.danger },
  btnTextOff: { color: palette.textDim },
  card: { padding: spacing.lg, borderRadius: radius.lg, backgroundColor: palette.surface },
  cardBody: { color: palette.textMuted, fontSize: 13.5, lineHeight: 20 },
});
