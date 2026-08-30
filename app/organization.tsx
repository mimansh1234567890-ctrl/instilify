import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { showToast } from '@/components/Toast';
import { alpha, palette, radius, spacing } from '@/constants/theme';
import { ApiError, api, type Organization } from '@/lib/api';
import { canManageMembers } from '@/lib/orgRoles';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

/**
 * The organisation itself: what it is, who is in it, and what you may change.
 *
 * Editing is offered only to those the server would accept it from. That is a
 * courtesy, not a boundary — every rule here is enforced again server-side, so
 * the worst a wrong guess does is show a control that is then refused.
 */
export default function OrganizationScreen() {
  const router = useRouter();
  const [org, setOrg] = useState<Organization | null>(null);
  const [failed, setFailed] = useState(false);
  const [noOrg, setNoOrg] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [website, setWebsite] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    setNoOrg(false);
    try {
      const data = await api.getOrganization();
      setOrg(data);
      setName(data.name);
      setIndustry(data.industry ?? '');
      setWebsite(data.website ?? '');
    } catch (err) {
      // Belonging to no organisation is not a failure, and must not be shown
      // as one.
      if (err instanceof ApiError && err.status === 400) setNoOrg(true);
      else setFailed(true);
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

  const save = async () => {
    if (saving || !org) return;
    setSaving(true);
    try {
      const updated = await api.updateOrganization({
        name: name.trim(),
        industry: industry.trim(),
        website: website.trim(),
      });
      setOrg({ ...org, ...updated });
      setEditing(false);
      showToast('success', 'Saved');
    } catch (err: any) {
      showToast('error', 'Could not save', err?.message);
    } finally {
      setSaving(false);
    }
  };

  const mayEdit = canManageMembers(org?.yourRole);

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color={palette.text} />
        </Pressable>
        <ScreenTitle style={s.headerTitle}>Organisation</ScreenTitle>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.textMuted} />}
      >
        {!org && !failed && !noOrg ? (
          <View style={s.centre}>
            <Loading color={palette.textMuted} />
          </View>
        ) : null}

        {noOrg ? (
          <View style={s.centre}>
            <Ionicons name="business-outline" size={44} color={palette.textDim} />
            <Text style={s.emptyTitle}>You are not in an organisation</Text>
            <Text style={s.muted}>
              An organisation lets a team share campaigns, a roster and billing.
            </Text>
            <Pressable style={s.primary} onPress={() => router.push('/organization-create' as any)} accessibilityRole="button">
              <Text style={s.primaryText}>Create one</Text>
            </Pressable>
          </View>
        ) : null}

        {failed ? (
          <View style={s.centre}>
            <Text style={s.muted}>Could not load your organisation. Nothing has changed.</Text>
            <Pressable onPress={load} accessibilityRole="button">
              <Text style={s.link}>Try again</Text>
            </Pressable>
          </View>
        ) : null}

        {org ? (
          <>
            <View style={s.card}>
              {editing ? (
                <>
                  <Text style={s.label}>Name</Text>
                  <TextInput style={s.input} value={name} onChangeText={setName} editable={!saving} accessibilityLabel="Organisation name" />
                  <Text style={s.label}>Industry</Text>
                  <TextInput style={s.input} value={industry} onChangeText={setIndustry} editable={!saving} accessibilityLabel="Industry" />
                  <Text style={s.label}>Website</Text>
                  <TextInput
                    style={s.input} value={website} onChangeText={setWebsite}
                    autoCapitalize="none" keyboardType="url" editable={!saving} accessibilityLabel="Website"
                  />
                  <View style={s.rowGap}>
                    <Pressable style={[s.primary, saving && s.disabled]} onPress={save} disabled={saving} accessibilityRole="button">
                      <Text style={s.primaryText}>{saving ? 'Saving…' : 'Save'}</Text>
                    </Pressable>
                    <Pressable onPress={() => { setEditing(false); load(); }} disabled={saving} accessibilityRole="button">
                      <Text style={s.link}>Cancel</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <>
                  <Text style={s.orgName}>{org.name}</Text>
                  <Text style={s.slug}>@{org.slug}</Text>
                  {org.industry ? <Text style={s.meta}>{org.industry}</Text> : null}
                  {org.website ? <Text style={s.meta}>{org.website}</Text> : null}
                  <View style={s.pillRow}>
                    <View style={s.pill}>
                      <Text style={s.pillText}>
                        {org.memberCount} {org.memberCount === 1 ? 'member' : 'members'}
                      </Text>
                    </View>
                    {org.yourRole ? (
                      <View style={[s.pill, s.pillRole]}>
                        <Text style={[s.pillText, s.pillRoleText]}>You are {org.yourRole}</Text>
                      </View>
                    ) : null}
                  </View>
                  {mayEdit ? (
                    <Pressable onPress={() => setEditing(true)} accessibilityRole="button">
                      <Text style={s.link}>Edit details</Text>
                    </Pressable>
                  ) : null}
                </>
              )}
            </View>

            <Pressable style={s.rowLink} onPress={() => router.push('/team' as any)} accessibilityRole="button">
              <Ionicons name="people-outline" size={20} color={palette.text} />
              <Text style={s.rowLinkText}>Members</Text>
              <Ionicons name="chevron-forward" size={18} color={palette.border} />
            </Pressable>

            <Pressable style={s.rowLink} onPress={() => router.push('/agency-dashboard' as any)} accessibilityRole="button">
              <Ionicons name="stats-chart-outline" size={20} color={palette.text} />
              <Text style={s.rowLinkText}>Agency HQ</Text>
              <Ionicons name="chevron-forward" size={18} color={palette.border} />
            </Pressable>

            {!mayEdit ? (
              <Text style={s.footnote}>
                Only owners and admins can change the organisation's details or manage members.
              </Text>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  headerTitle: { fontSize: 16, fontWeight: '600', color: palette.text },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  centre: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl },
  emptyTitle: { color: palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  muted: { color: palette.textMuted, fontSize: 14, textAlign: 'center', maxWidth: 300, lineHeight: 20 },
  link: { color: palette.primary, fontSize: 14, fontWeight: '500', marginTop: spacing.sm },
  card: {
    backgroundColor: palette.surfaceRaised, borderRadius: radius.md, borderWidth: 1,
    borderColor: palette.border, padding: spacing.lg,
  },
  orgName: { color: palette.text, fontSize: 22, fontWeight: '700' },
  slug: { color: palette.textDim, fontSize: 13, marginTop: 2 },
  meta: { color: palette.textMuted, fontSize: 13, marginTop: spacing.sm },
  pillRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' },
  pill: { backgroundColor: alpha(palette.primary, 0.12), borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: spacing.xs },
  pillText: { color: palette.primary, fontSize: 11, fontWeight: '600' },
  pillRole: { backgroundColor: alpha(palette.mint, 0.14) },
  pillRoleText: { color: palette.mint },
  label: { color: palette.text, fontSize: 13, fontWeight: '600', marginBottom: spacing.sm },
  input: {
    borderWidth: 1, borderColor: palette.border, borderRadius: radius.md,
    backgroundColor: palette.surface, paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    fontSize: 15, color: palette.text, marginBottom: spacing.md,
  },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  primary: { backgroundColor: palette.primary, borderRadius: radius.md, paddingHorizontal: spacing.xl, paddingVertical: spacing.md, marginTop: spacing.sm },
  primaryText: { color: palette.onPrimary, fontWeight: '600', fontSize: 15 },
  disabled: { opacity: 0.5 },
  rowLink: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.md, borderWidth: 1,
    borderColor: palette.border, padding: spacing.md,
  },
  rowLinkText: { flex: 1, color: palette.text, fontSize: 15, fontWeight: '500' },
  footnote: { color: palette.textDim, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: spacing.md },
});
