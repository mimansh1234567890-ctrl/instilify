import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';

export default function PrivacySettingsScreen() {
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

        <TouchableOpacity onPress={() => notReady('Request Data Archive')} style={s.dangerBtn}>
          <Text style={s.dangerText}>Request Data Archive</Text>
        </TouchableOpacity>
        
        <TouchableOpacity onPress={() => notReady('Delete Account', 'This is destructive and is not wired up yet — it will ask for confirmation once it is.')} style={[s.dangerBtn, { marginTop: spacing.md, borderWidth: 0, backgroundColor: alpha(palette.danger, 0.1) }]}>
          <Text style={[s.dangerText, { color: palette.danger }]}>Delete Account</Text>
        </TouchableOpacity>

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
  dangerText: { fontSize: 14, fontWeight: '700', color: palette.text },
});
