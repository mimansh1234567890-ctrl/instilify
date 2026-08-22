import React, { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput, Alert, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api, ApiError } from '@/lib/api';
import { EmptyState } from '@/components/EmptyState';
import { showToast } from '@/components/Toast';

type TeamMember = {
  id: string;
  name: string;
  email: string;
  role: string;
  avatarUrl: string | null;
  joinedAt: string;
};

const roleColors: Record<string, string> = {
  owner: palette.amber, admin: palette.primary, manager: palette.mint,
  member: palette.blue, viewer: palette.textDim,
};

function TeamScreenContent() {
  const router = useRouter();
  const [members, setMembers] = useState<TeamMember[]>([]);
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
    api.getTeamMembers()
      .then((data: TeamMember[]) => setMembers(data))
      .catch((err: any) => {
        if (err instanceof ApiError && err.status === 403) {
          setError('Team management is available for brand and agency accounts.');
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

  const handleRemove = (member: TeamMember) => {
    Alert.alert('Remove member', `Remove ${member.name} from the team?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive',
        onPress: async () => {
          try {
            await api.removeTeamMember(member.id);
            showToast('success', 'Removed', `${member.name} has been removed`);
            load();
          } catch (err: any) {
            showToast('error', 'Failed', err.message);
          }
        },
      },
    ]);
  };

  const filtered = members.filter(m =>
    m.name.toLowerCase().includes(search.toLowerCase()) ||
    m.email.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Team</Text>
        <TouchableOpacity onPress={() => setShowInvite(!showInvite)} style={s.backBtn}>
          <Ionicons name="person-add-outline" size={18} color={palette.text} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={palette.primary} style={{ marginTop: 60 }} />
      ) : error ? (
        <View style={{ alignItems: 'center', padding: 40 }}>
          <Ionicons name="alert-circle-outline" size={40} color={palette.danger} />
          <Text style={{ color: palette.textDim, marginTop: 12, textAlign: 'center', paddingHorizontal: 20 }}>{error}</Text>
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
                  <TouchableOpacity onPress={handleInvite} style={s.inviteBtn} disabled={inviting}>
                    <Text style={s.inviteBtnText}>{inviting ? '…' : 'Send'}</Text>
                  </TouchableOpacity>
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
                        <Text style={[s.memberAvatarText, { color }]}>{(m.name ?? '?').charAt(0)}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.memberName}>{m.name}</Text>
                        <Text style={s.memberEmail}>{m.email}</Text>
                      </View>
                    </View>
                    <View style={s.memberRight}>
                      <View style={[s.roleBadge, { backgroundColor: alpha(color, 0.12) }]}>
                        <Text style={[s.roleBadgeText, { color }]}>{m.role}</Text>
                      </View>
                      {m.role !== 'owner' && (
                        <TouchableOpacity onPress={() => handleRemove(m)}>
                          <Ionicons name="trash-outline" size={14} color={palette.danger} />
                        </TouchableOpacity>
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
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  statCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  statValue: { fontSize: 20, fontWeight: '800' },
  statLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, paddingHorizontal: spacing.md, paddingVertical: 10, marginBottom: spacing.lg, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontSize: 14, color: palette.text },
  inviteCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  inviteGrad: { padding: spacing.lg },
  inviteTitle: { fontSize: 16, fontWeight: '700', color: '#fff', marginBottom: spacing.md },
  inviteInputRow: { flexDirection: 'row', gap: spacing.sm },
  inviteInput: { flex: 1, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: 10, fontSize: 14, color: '#fff' },
  inviteBtn: { backgroundColor: '#fff', borderRadius: radius.lg, paddingHorizontal: 20, justifyContent: 'center' },
  inviteBtnText: { fontSize: 14, fontWeight: '700', color: palette.primary },
  memberCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  memberLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  memberAvatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  memberAvatarText: { fontSize: 16, fontWeight: '700' },
  memberName: { fontSize: 14, fontWeight: '700', color: palette.text },
  memberEmail: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  memberRight: { alignItems: 'flex-end', gap: 4 },
  roleBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  roleBadgeText: { fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
});
import { FeatureGate } from '@/components/FeatureGate';

export default function TeamScreen() {
  return (
    <FeatureGate feature="organizations">
      <TeamScreenContent />
    </FeatureGate>
  );
}
