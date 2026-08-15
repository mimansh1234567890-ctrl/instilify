import React, { useState } from 'react';
import { Alert, Share, View, Text, ScrollView, TouchableOpacity, StyleSheet, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { showToast } from '@/components/Toast';

export default function PrivacySettingsScreen() {
  const { signOut } = useAuth();
  const [busy, setBusy] = useState<'export' | 'delete' | null>(null);

  /**
   * Both endpoints have worked since they were written and the screen could
   * only say notReady, so the two rights a privacy screen exists to offer were
   * the two things it could not do.
   */
  const exportData = async () => {
    setBusy('export');
    try {
      const data = await api.exportAccount();
      // Sharing rather than writing to disk: the export contains everything
      // held about the person, and the share sheet lets them choose where it
      // goes instead of this deciding for them.
      await Share.share({
        title: 'Your Instilify data',
        message: JSON.stringify(data, null, 2).slice(0, 100_000),
      });
    } catch (err) {
      showToast('error', 'Could not prepare it', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const confirmDelete = () => {
    Alert.alert(
      'Delete your account?',
      'This removes your profile, campaigns and history. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy('delete');
            try {
              await api.deleteAccount();
              showToast('success', 'Account deleted');
              await signOut();
              router.replace('/login');
            } catch (err) {
              // The server refuses while an escrow still holds money. That is
              // the useful answer, so show it rather than a generic failure.
              showToast('error', 'Could not delete', err instanceof Error ? err.message : undefined);
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  const router = useRouter();
  
  const [settings, setSettings] = useState({
    publicProfile: true,
    showEarnings: false,
    showFollowers: true,
    allowMessages: true,
    dataSharing: false,
    searchEngine: true,
  });

  const toggle = (key: keyof typeof settings) => {
    setSettings(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const SettingRow = ({ title, desc, value, onToggle }: { title: string, desc: string, value: boolean, onToggle: () => void }) => (
    <View style={s.settingRow}>
      <View style={{ flex: 1, paddingRight: spacing.lg }}>
        <Text style={s.settingTitle}>{title}</Text>
        <Text style={s.settingDesc}>{desc}</Text>
      </View>
      <Switch 
        value={value} 
        onValueChange={onToggle} 
        trackColor={{ false: palette.surfaceHigh, true: palette.primary }} 
        thumbColor="#fff"
      />
    </View>
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Privacy</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        
        <Text style={s.sectionTitle}>Profile Visibility</Text>
        <View style={s.sectionGroup}>
          <SettingRow title="Public Profile" desc="Allow brands to find you in the Creator Marketplace." value={settings.publicProfile} onToggle={() => toggle('publicProfile')} />
          <SettingRow title="Show Earnings" desc="Display your past campaign earnings on your public profile." value={settings.showEarnings} onToggle={() => toggle('showEarnings')} />
          <SettingRow title="Show Audience Size" desc="Display your connected social media follower counts." value={settings.showFollowers} onToggle={() => toggle('showFollowers')} />
          <SettingRow title="Search Engine Indexing" desc="Allow Google to index your public Instilify profile." value={settings.searchEngine} onToggle={() => toggle('searchEngine')} />
        </View>

        <Text style={s.sectionTitle}>Communications</Text>
        <View style={s.sectionGroup}>
          <SettingRow title="Allow Direct Messages" desc="Allow verified brands to message you directly without an active campaign." value={settings.allowMessages} onToggle={() => toggle('allowMessages')} />
        </View>

        <Text style={s.sectionTitle}>Data & Analytics</Text>
        <View style={s.sectionGroup}>
          <SettingRow title="Anonymous Data Sharing" desc="Share anonymous usage data to help improve our AI algorithms." value={settings.dataSharing} onToggle={() => toggle('dataSharing')} />
        </View>

        <TouchableOpacity onPress={exportData} disabled={busy !== null} style={s.dangerBtn}>
          <Text style={s.dangerText}>{busy === 'export' ? 'Preparing…' : 'Request Data Archive'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={confirmDelete}
          disabled={busy !== null}
          style={[s.dangerBtn, { marginTop: spacing.md, borderWidth: 0, backgroundColor: alpha(palette.danger, 0.1) }]}>
          <Text style={[s.dangerText, { color: palette.danger }]}>
            {busy === 'delete' ? 'Deleting…' : 'Delete Account'}
          </Text>
        </TouchableOpacity>

        <Text style={s.dangerNote}>
          Deleting is permanent. If money is still held in escrow for you, the server will refuse
          until it is settled — leaving with an unreleased payment would strand it.
        </Text>

      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.sm },
  sectionGroup: { backgroundColor: palette.surfaceRaised, borderTopWidth: 1, borderBottomWidth: 1, borderColor: palette.border },
  settingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, borderBottomWidth: 1, borderBottomColor: palette.border },
  settingTitle: { fontSize: 16, fontWeight: '600', color: palette.text, marginBottom: 4 },
  settingDesc: { fontSize: 12, color: palette.textDim, lineHeight: 18 },
  dangerBtn: { marginHorizontal: spacing.lg, marginTop: spacing.xl, paddingVertical: 16, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, alignItems: 'center' },
  dangerNote: {
    color: palette.textGhost, fontSize: 12, lineHeight: 18,
    marginTop: spacing.md, paddingHorizontal: spacing.xs,
  },
  dangerText: { fontSize: 14, fontWeight: '700', color: palette.text },
});
