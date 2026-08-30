import React, { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput, Alert, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api, ApiError, type OrgMember } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { canManageMembers, outranks } from '@/lib/orgRoles';
import { EmptyState } from '@/components/EmptyState';
import { showToast } from '@/components/Toast';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * The server nests the person under `user`; the membership carries the role.
 *
 * This screen declared a flat shape with `name` and `email` on the row, so
 * `m.name.toLowerCase()` threw on the first member that ever loaded. Nobody saw
 * it because the endpoint was unreachable — `orgId` never reached the request,
 * so every call answered "Organization required" and the screen only ever
 * rendered its error state.
 */
type TeamMember = OrgMember;

const roleColors: Record<string, string> = {
  owner: palette.amber, admin: palette.primary, manager: palette.mint,
  member: palette.blue, viewer: palette.textDim,
};

function TeamScreenContent() {
  const router = useRouter();
  const [members, setMembers] = useState<TeamMember[]>([]);
  /** The caller's own role, which decides which controls are offered at all. */
  const [yourRole, setYourRole] = useState<string | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [inviting, setInviting] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    // Both, because the member list alone does not say which row is you.
    Promise.all([api.getTeamMembers(), api.getOrganization()])
      .then(([data, org]) => {
        setMembers(data);
        setYourRole(org.yourRole);
        const mine = data.find((m) => m.role === org.yourRole);
        setSelfId(mine?.user.id ?? null);
      })
      .catch((err: any) => {
        if (err instanceof ApiError && err.status === 403) {
          setError('Team management is available for brand and agency accounts.');
        } else if (err instanceof ApiError && err.status === 400) {
          // Not a failure: they simply have no organisation yet.
          setError(null);
          setMembers([]);
          setYourRole(null);
        } else {
          setError(err.message ?? 'Failed to load team');
        }
      })
      .finally(() => setLoading(false));
  }, []);

  useFocusEffect(
    useCallback(() => { load(); }, [load]),
  );

  const handleInvite = async () => {
    if (!inviteEmail.trim()) return;
    setInviting(true);
    try {
      await api.inviteTeamMember({ email: inviteEmail.trim(), role: inviteRole });
      showToast('success', 'Invited', `Invitation sent to ${inviteEmail}`);
      setInviteEmail('');
      setShowInvite(false);
      load();
    } catch (err: any) {
      showToast('error', 'Failed', err.message ?? 'Could not send invite');
    } finally {
      setInviting(false);
    }
  };

  const handleRemove = async (member: TeamMember) => {
    if (!(await confirm({
      title: 'Remove member',
      message: `Remove ${member.user.name} from the team?`,
      confirmLabel: 'Remove',
      destructive: true,
    }))) return;
    try {
      await api.removeTeamMember(member.id);
      showToast('success', 'Removed', `${member.user.name} has been removed`);
      load();
    } catch (err: any) {
      showToast('error', 'Failed', err.message);
    }
  };

  const needle = search.toLowerCase();
  const filtered = members.filter((m) =>
    (m.user.name ?? '').toLowerCase().includes(needle) ||
    (m.user.email ?? '').toLowerCase().includes(needle),
  );

  // Mirrors the server's rules so the app does not offer a control that is
  // certain to be refused. The server remains the one that decides.
  const mayInvite = canManageMembers(yourRole);
  const mayRemove = (m: TeamMember) =>
    m.user.id === selfId ? true : outranks(yourRole, m.role);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Team</ScreenTitle>
        {mayInvite ? (
          <PressableScale
            onPress={() => setShowInvite(!showInvite)}
            style={s.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Invite a team member"
          >
            <Ionicons name="person-add-outline" size={18} color={palette.text} />
          </PressableScale>
        ) : (
          <View style={s.backBtn} />
        )}
      </View>

      {loading ? (
        <Loading size="large" color={palette.primary} style={{ marginTop: 60 }} />
      ) : error ? (
        <View style={{ alignItems: 'center', padding: 40 }}>
          <Ionicons name="alert-circle-outline" size={40} color={palette.danger} />
          <Text style={{ color: palette.textDim, marginTop: spacing.md, textAlign: 'center', paddingHorizontal: spacing.xl }}>{error}</Text>
        </View>
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          {/* Stats */}
          <View style={s.statsRow}>
            <View style={s.statCard}>
              <Text style={[s.statValue, { color: palette.primary }]}>{members.length}</Text>
              <Text style={s.statLabel}>Members</Text>
            </View>
            <View style={s.statCard}>
              <Text style={[s.statValue, { color: palette.mint }]}>
                {new Set(members.map(m => m.role)).size}
              </Text>
              <Text style={s.statLabel}>Roles</Text>
            </View>
          </View>

          {/* Search */}
          <View style={s.searchWrap}>
            <Ionicons name="search" size={16} color={palette.textGhost} />
            <TextInput
              style={s.searchInput}
              placeholder="Search members…"
              placeholderTextColor={palette.textGhost}
              value={search}
              onChangeText={setSearch}
            />
          </View>

          {/* Invite */}
          {showInvite && (
            <View style={s.inviteCard}>
              <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.inviteGrad}>
                <Text style={s.inviteTitle}>Invite a team member</Text>
                <View style={s.inviteInputRow}>
                  <TextInput
                    style={s.inviteInput}
                    placeholder="Email address"
                    placeholderTextColor="rgba(255,255,255,0.5)"
                    value={inviteEmail}
                    onChangeText={setInviteEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                  <PressableScale onPress={handleInvite} style={s.inviteBtn} disabled={inviting}>
                    <Text style={s.inviteBtnText}>{inviting ? '…' : 'Send'}</Text>
                  </PressableScale>
                </View>
              </LinearGradient>
            </View>
          )}

          {/* Members list */}
          {filtered.length === 0 ? (
            <EmptyState icon="people-outline" title="No members found" subtitle={search ? 'Try a different search' : 'Invite your first team member'} />
          ) : (
            <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
              {filtered.map(m => {
                const color = roleColors[m.role] ?? palette.textDim;
                return (
                  <View key={m.id} style={s.memberCard}>
                    <View style={s.memberLeft}>
                      <View style={[s.memberAvatar, { borderColor: color }]}>
                        <Text style={[s.memberAvatarText, { color }]}>{(m.user.name ?? '?').charAt(0)}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.memberName}>{m.user.name}</Text>
                        <Text style={s.memberEmail}>{m.user.email}</Text>
                      </View>
                    </View>
                    <View style={s.memberRight}>
                      <View style={[s.roleBadge, { backgroundColor: alpha(color, 0.12) }]}>
                        <Text style={[s.roleBadgeText, { color }]}>{m.role}</Text>
                      </View>
                      {mayRemove(m) && (
                        <PressableScale
                          onPress={() => handleRemove(m)}
                          accessibilityRole="button"
                          accessibilityLabel={
                            m.user.id === selfId
                              ? 'Leave this organisation'
                              : `Remove ${m.user.name}`
                          }
                        >
                          <Ionicons
                            name={m.user.id === selfId ? 'exit-outline' : 'trash-outline'}
                            size={14}
                            color={palette.danger}
                          />
                        </PressableScale>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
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
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  statCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  statValue: { fontSize: 20, fontWeight: '800' },
  statLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, paddingHorizontal: spacing.md, paddingVertical: 10, marginBottom: spacing.lg, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontSize: 14, color: palette.text },
  inviteCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  inviteGrad: { padding: spacing.lg },
  inviteTitle: { fontSize: 16, fontWeight: '700', color: palette.onPrimary, marginBottom: spacing.md },
  inviteInputRow: { flexDirection: 'row', gap: spacing.sm },
  inviteInput: { flex: 1, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: 10, fontSize: 14, color: palette.onPrimary },
  inviteBtn: { backgroundColor: palette.onPrimary, borderRadius: radius.lg, paddingHorizontal: spacing.xl, justifyContent: 'center' },
  inviteBtnText: { fontSize: 14, fontWeight: '700', color: palette.primary },
  memberCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  memberLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  memberAvatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  memberAvatarText: { fontSize: 16, fontWeight: '700' },
  memberName: { fontSize: 14, fontWeight: '700', color: palette.text },
  memberEmail: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  memberRight: { alignItems: 'flex-end', gap: spacing.xs },
  roleBadge: { paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  roleBadgeText: { fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
});

export default function TeamScreen() {
  return (
          <TeamScreenContent />

  );
}
