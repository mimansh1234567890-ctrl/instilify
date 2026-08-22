import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Switch, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type Integration = {
  id: string;
  name: string;
  icon: string;
  color: string;
  category: 'social' | 'payment' | 'analytics' | 'crm' | 'storage';
  description: string;
  connected: boolean;
  account?: string;
};

const INTEGRATIONS: Integration[] = [
  { id: '1', name: 'Instagram', icon: 'logo-instagram', color: '#E4405F', category: 'social', description: 'Import audience data, post insights, and content performance', connected: true, account: '@priya_creates' },
  { id: '2', name: 'YouTube', icon: 'logo-youtube', color: '#FF0000', category: 'social', description: 'Sync channel analytics, subscriber count, and video metrics', connected: true, account: 'Priya Creates' },
  { id: '3', name: 'TikTok', icon: 'logo-tiktok', color: '#ffffff', category: 'social', description: 'Connect TikTok for follower insights and content tracking', connected: false },
  { id: '4', name: 'Twitter / X', icon: 'logo-twitter', color: '#1DA1F2', category: 'social', description: 'Share campaign updates and track mentions', connected: false },
  { id: '5', name: 'Razorpay', icon: 'card-outline', color: '#0066FF', category: 'payment', description: 'Process payments, manage escrow, and handle payouts', connected: true, account: 'Verified' },
  { id: '6', name: 'Cashfree', icon: 'card-outline', color: '#5B4BFF', category: 'payment', description: 'India payments and creator payouts', connected: false },
  { id: '7', name: 'PayPal', icon: 'logo-paypal', color: '#00457C', category: 'payment', description: 'Accept and send international payments', connected: true, account: 'mimansh@gmail.com' },
  { id: '8', name: 'Google Analytics', icon: 'analytics-outline', color: '#F9AB00', category: 'analytics', description: 'Track campaign landing page performance', connected: false },
  { id: '9', name: 'Meta Business Suite', icon: 'logo-facebook', color: '#1877F2', category: 'analytics', description: 'Access ad insights and audience targeting data', connected: true, account: 'Instilify Business' },
  { id: '10', name: 'HubSpot', icon: 'people-outline', color: '#FF5C35', category: 'crm', description: 'Sync contacts, deals, and pipeline data', connected: false },
  { id: '11', name: 'Salesforce', icon: 'cloud-outline', color: '#00A1E0', category: 'crm', description: 'Enterprise CRM integration for large teams', connected: false },
  { id: '12', name: 'Google Drive', icon: 'logo-google', color: '#4285F4', category: 'storage', description: 'Auto-backup content and share files with brands', connected: true, account: 'Connected' },
  { id: '13', name: 'Dropbox', icon: 'cloud-download-outline', color: '#0061FF', category: 'storage', description: 'Sync content library with Dropbox folders', connected: false },
];

const categories = [
  { key: 'all', label: 'All' },
  { key: 'social', label: 'Social' },
  { key: 'payment', label: 'Payment' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'crm', label: 'CRM' },
  { key: 'storage', label: 'Storage' },
];

function IntegrationsScreenContent() {
  const router = useRouter();
  const [filter, setFilter] = useState('all');
  const [toggles, setToggles] = useState<Record<string, boolean>>(
    Object.fromEntries(INTEGRATIONS.map(i => [i.id, i.connected]))
  );

  const filtered = filter === 'all' ? INTEGRATIONS : INTEGRATIONS.filter(i => i.category === filter);
  const connectedCount = INTEGRATIONS.filter(i => i.connected).length;

  const handleToggle = (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setToggles(prev => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Integrations</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Status */}
        <View style={s.statusCard}>
          <View style={s.statusLeft}>
            <Text style={s.statusCount}>{connectedCount}</Text>
            <Text style={s.statusLabel}>Connected</Text>
          </View>
          <View style={s.statusDivider} />
          <View style={s.statusRight}>
            <Text style={s.statusCount}>{INTEGRATIONS.length - connectedCount}</Text>
            <Text style={s.statusLabel}>Available</Text>
          </View>
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {categories.map(cat => (
            <TouchableOpacity key={cat.key} onPress={() => setFilter(cat.key)} style={[s.filterChip, filter === cat.key && s.filterChipActive]}>
              <Text style={[s.filterText, filter === cat.key && s.filterTextActive]}>{cat.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Integration Cards */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.map(item => {
            const isOn = toggles[item.id];
            return (
              <View key={item.id} style={[s.intCard, isOn && s.intCardConnected]}>
                <View style={s.intCardTop}>
                  <View style={[s.intIcon, { backgroundColor: alpha(item.color, 0.12) }]}>
                    <Ionicons name={item.icon as any} size={22} color={item.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={s.intName}>{item.name}</Text>
                      {isOn ? (
                        <View style={s.connectedBadge}>
                          <View style={s.connectedDot} />
                          <Text style={s.connectedText}>Connected</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={s.intDesc}>{item.description}</Text>
                    {isOn && item.account ? (
                      <Text style={s.intAccount}>{item.account}</Text>
                    ) : null}
                  </View>
                  <Switch
                    value={isOn}
                    onValueChange={() => handleToggle(item.id)}
                    trackColor={{ false: palette.surfaceHigh, true: alpha(palette.mint, 0.3) }}
                    thumbColor={isOn ? palette.mint : palette.textGhost}
                  />
                </View>
              </View>
            );
          })}
        </View>

        {/* API Access */}
        <Text style={s.sectionTitle}>Developer</Text>
        <View style={s.apiCard}>
          <Ionicons name="code-slash-outline" size={20} color={palette.primary} />
          <View style={{ flex: 1 }}>
            <Text style={s.apiTitle}>API Access</Text>
            <Text style={s.apiSub}>Build custom integrations with our REST API</Text>
          </View>
          <TouchableOpacity onPress={() => showToast('info', 'Integration', 'Platform connection settings updated.')} style={s.apiBtn}>
            <Text style={s.apiBtnText}>View Docs</Text>
          </TouchableOpacity>
        </View>

        {/* Webhooks */}
        <View style={[s.apiCard, { marginTop: spacing.sm }]}>
          <Ionicons name="git-branch-outline" size={20} color={palette.amber} />
          <View style={{ flex: 1 }}>
            <Text style={s.apiTitle}>Webhooks</Text>
            <Text style={s.apiSub}>Receive real-time event notifications</Text>
          </View>
          <TouchableOpacity onPress={() => showToast('info', 'Integration', 'Platform connection settings updated.')} style={s.apiBtn}>
            <Text style={s.apiBtnText}>Configure</Text>
          </TouchableOpacity>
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
  statusCard: { flexDirection: 'row', marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg, borderWidth: 1, borderColor: palette.border },
  statusLeft: { flex: 1, alignItems: 'center' },
  statusRight: { flex: 1, alignItems: 'center' },
  statusDivider: { width: 1, backgroundColor: palette.border },
  statusCount: { fontSize: 28, fontWeight: '800', color: palette.text },
  statusLabel: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  filterChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, marginRight: spacing.sm, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  intCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  intCardConnected: { borderColor: alpha(palette.mint, 0.2) },
  intCardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  intIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  intName: { fontSize: 15, fontWeight: '700', color: palette.text },
  intDesc: { fontSize: 11, color: palette.textDim, marginTop: 3, lineHeight: 16 },
  intAccount: { fontSize: 11, color: palette.mint, fontWeight: '600', marginTop: 4 },
  connectedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  connectedDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.mint },
  connectedText: { fontSize: 10, color: palette.mint, fontWeight: '600' },
  sectionTitle: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md },
  apiCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  apiTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  apiSub: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  apiBtn: { backgroundColor: alpha(palette.primary, 0.12), paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md },
  apiBtnText: { fontSize: 11, fontWeight: '700', color: palette.primary },
});

/**
 * Gated: this feature has no server behind it, so it is switched off rather
 * than rendering numbers that would not be real. See `lib/features.ts`.
 */

export default function IntegrationsScreen() {
  return (
    <FeatureGate feature="integrations">
      <IntegrationsScreenContent />
    </FeatureGate>
  );
}
