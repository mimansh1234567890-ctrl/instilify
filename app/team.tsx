import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions, TextInput, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type TeamMember = {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'admin' | 'manager' | 'editor' | 'viewer';
  avatar: string;
  status: 'active' | 'invited' | 'deactivated';
  lastActive: string;
};

const TEAM: TeamMember[] = [
  { id: '1', name: 'Mimansh Verma', email: 'mimansh@instilify.com', role: 'owner', avatar: 'M', status: 'active', lastActive: 'Now' },
  { id: '2', name: 'Priya Sharma', email: 'priya@instilify.com', role: 'admin', avatar: 'P', status: 'active', lastActive: '2m ago' },
  { id: '3', name: 'Rahul Kapoor', email: 'rahul@instilify.com', role: 'manager', avatar: 'R', status: 'active', lastActive: '1h ago' },
  { id: '4', name: 'Aisha Khan', email: 'aisha@instilify.com', role: 'editor', avatar: 'A', status: 'active', lastActive: '3h ago' },
  { id: '5', name: 'Neha Gupta', email: 'neha@instilify.com', role: 'viewer', avatar: 'N', status: 'invited', lastActive: 'Pending' },
  { id: '6', name: 'Vikram Singh', email: 'vikram@instilify.com', role: 'manager', avatar: 'V', status: 'deactivated', lastActive: '30d ago' },
];

const roleColors: Record<string, string> = {
  owner: palette.amber, admin: palette.primary, manager: palette.mint,
  editor: palette.blue, viewer: palette.textDim,
};

const rolePermissions: Record<string, string[]> = {
  owner: ['Full access', 'Billing', 'Team management', 'Delete org'],
  admin: ['Full access', 'Team management', 'Cannot delete org'],
  manager: ['Campaign mgmt', 'Creator mgmt', 'View analytics'],
  editor: ['Edit campaigns', 'Upload content', 'Chat'],
  viewer: ['View only', 'Cannot edit'],
};

function TeamScreenContent() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [showInvite, setShowInvite] = useState(false);

  const filtered = search
    ? TEAM.filter(m => m.name.toLowerCase().includes(search.toLowerCase()) || m.email.toLowerCase().includes(search.toLowerCase()))
    : TEAM;

  const activeCount = TEAM.filter(m => m.status === 'active').length;
  const invitedCount = TEAM.filter(m => m.status === 'invited').length;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Team</Text>
        <TouchableOpacity onPress={() => setShowInvite(!showInvite)} style={s.backBtn}>
          <Ionicons name="person-add" size={18} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Stats */}
        <View style={s.statsRow}>
          <View style={s.statCard}>
            <Text style={[s.statValue, { color: palette.mint }]}>{activeCount}</Text>
            <Text style={s.statLabel}>Active</Text>
          </View>
          <View style={s.statCard}>
            <Text style={[s.statValue, { color: palette.amber }]}>{invitedCount}</Text>
            <Text style={s.statLabel}>Invited</Text>
          </View>
          <View style={s.statCard}>
            <Text style={[s.statValue, { color: palette.primary }]}>{TEAM.length}</Text>
            <Text style={s.statLabel}>Total</Text>
          </View>
        </View>

        {/* Search */}
        <View style={s.searchWrap}>
          <Ionicons name="search" size={18} color={palette.textGhost} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search team members..."
            placeholderTextColor={palette.textGhost}
            style={s.searchInput}
          />
        </View>

        {/* Invite Card */}
        {showInvite && (
          <View style={s.inviteCard}>
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.inviteGrad}>
              <Text style={s.inviteTitle}>Invite Team Member</Text>
              <View style={s.inviteInputRow}>
                <TextInput
                  placeholder="Email address"
                  placeholderTextColor="rgba(255,255,255,0.5)"
                  style={s.inviteInput}
                />
                <TouchableOpacity onPress={() => { Alert.alert('Invite Sent', 'Team member invitation has been sent.'); }} style={s.inviteBtn}>
                  <Text style={s.inviteBtnText}>Send</Text>
                </TouchableOpacity>
              </View>
            </LinearGradient>
          </View>
        )}

        {/* Role Legend */}
        <Text style={s.sectionTitle}>Roles</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {Object.entries(roleColors).map(([role, color]) => (
            <View key={role} style={s.roleChip}>
              <View style={[s.roleDot, { backgroundColor: color }]} />
              <Text style={s.roleChipText}>{role[0].toUpperCase() + role.slice(1)}</Text>
            </View>
          ))}
        </ScrollView>

        {/* Members */}
        <Text style={s.sectionTitle}>Members ({filtered.length})</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.map(member => {
            const color = roleColors[member.role];
            const isActive = member.status === 'active';
            const isInvited = member.status === 'invited';
            return (
              <TouchableOpacity
                key={member.id}
                style={s.memberCard}
                activeOpacity={0.7}
                onPress={() =>
                  router.push({
                    pathname: '/modal',
                    params: {
                      title: member.name,
                      message: `${member.email}\nRole: ${member.role}${isInvited ? '\nInvite pending' : ''}`,
                      icon: 'person-circle',
                      accent: color,
                    },
                  })
                }>
                <View style={s.memberLeft}>
                  <View style={[s.memberAvatar, { borderColor: alpha(color, 0.4) }]}>
                    <Text style={[s.memberAvatarText, { color }]}>{member.avatar}</Text>
                    {isActive && <View style={s.onlineDot} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={s.memberName}>{member.name}</Text>
                      {member.role === 'owner' && (
                        <View style={s.ownerBadge}>
                          <Ionicons name="star" size={8} color={palette.amber} />
                        </View>
                      )}
                    </View>
                    <Text style={s.memberEmail}>{member.email}</Text>
                  </View>
                </View>
                <View style={s.memberRight}>
                  <View style={[s.roleBadge, { backgroundColor: alpha(color, 0.12) }]}>
                    <Text style={[s.roleBadgeText, { color }]}>{member.role}</Text>
                  </View>
                  <Text style={[s.lastActive, isInvited && { color: palette.amber }]}>{member.lastActive}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Permissions Table */}
        <Text style={s.sectionTitle}>Permission Matrix</Text>
        <View style={s.permCard}>
          {Object.entries(rolePermissions).map(([role, perms]) => (
            <View key={role} style={s.permRow}>
              <View style={[s.permRoleBadge, { backgroundColor: alpha(roleColors[role], 0.12) }]}>
                <Text style={[s.permRoleText, { color: roleColors[role] }]}>{role}</Text>
              </View>
              <View style={s.permList}>
                {perms.map((p, i) => (
                  <Text key={i} style={s.permItem}>• {p}</Text>
                ))}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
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
  sectionTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md },
  roleChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: palette.surfaceRaised, borderRadius: radius.pill, borderWidth: 1, borderColor: palette.border },
  roleDot: { width: 8, height: 8, borderRadius: 4 },
  roleChipText: { fontSize: 12, fontWeight: '600', color: palette.textMuted },
  memberCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  memberLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  memberAvatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  memberAvatarText: { fontSize: 16, fontWeight: '700' },
  onlineDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: palette.mint, position: 'absolute', bottom: -1, right: -1, borderWidth: 2, borderColor: palette.surfaceRaised },
  memberName: { fontSize: 14, fontWeight: '700', color: palette.text },
  memberEmail: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  ownerBadge: { backgroundColor: alpha(palette.amber, 0.15), padding: 3, borderRadius: 6 },
  memberRight: { alignItems: 'flex-end', gap: 4 },
  roleBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  roleBadgeText: { fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
  lastActive: { fontSize: 10, color: palette.textGhost },
  permCard: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border, gap: spacing.md },
  permRow: { flexDirection: 'row', gap: spacing.md },
  permRoleBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.sm, alignSelf: 'flex-start', minWidth: 60, alignItems: 'center' },
  permRoleText: { fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
  permList: { flex: 1 },
  permItem: { fontSize: 11, color: palette.textDim, lineHeight: 18 },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function TeamScreen() {
  return (
    <FeatureGate feature="organizations">
      <TeamScreenContent />
    </FeatureGate>
  );
}
