import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type Platform = { key: string; name: string; icon: string; color: string; connected: boolean; handle?: string; followers?: string; };

function ConnectSocialsScreenContent() {
  const router = useRouter();
  const [platforms, setPlatforms] = useState<Platform[]>([
    { key: 'instagram', name: 'Instagram', icon: 'logo-instagram', color: '#E4405F', connected: true, handle: '@priyasharma', followers: '1.24M' },
    { key: 'youtube', name: 'YouTube', icon: 'logo-youtube', color: '#FF0000', connected: true, handle: 'Priya Sharma', followers: '890K' },
    { key: 'tiktok', name: 'TikTok', icon: 'logo-tiktok', color: '#fff', connected: false },
    { key: 'twitter', name: 'X (Twitter)', icon: 'logo-twitter', color: '#1DA1F2', connected: false },
    { key: 'linkedin', name: 'LinkedIn', icon: 'logo-linkedin', color: '#0A66C2', connected: false },
    { key: 'pinterest', name: 'Pinterest', icon: 'logo-pinterest', color: '#E60023', connected: false },
    { key: 'facebook', name: 'Facebook', icon: 'logo-facebook', color: '#1877F2', connected: false },
    { key: 'twitch', name: 'Twitch', icon: 'game-controller', color: '#9146FF', connected: false },
  ]);

  const connected = platforms.filter(p => p.connected);
  const available = platforms.filter(p => !p.connected);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Connect Socials</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={s.infoBanner}>
          <Ionicons name="shield-checkmark" size={16} color={palette.mint} />
          <Text style={s.infoText}>We use read-only access. We never post on your behalf without permission.</Text>
        </View>

        {/* Connected */}
        <Text style={s.sectionTitle}>Connected ({connected.length})</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {connected.map(p => (
            <View key={p.key} style={[s.platformCard, s.platformCardConnected]}>
              <View style={[s.platformIcon, { backgroundColor: alpha(p.color, 0.12) }]}>
                <Ionicons name={p.icon as any} size={20} color={p.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.platformName}>{p.name}</Text>
                <Text style={s.platformHandle}>{p.handle} · {p.followers} followers</Text>
              </View>
              <View style={s.connectedBadge}><Ionicons name="checkmark-circle" size={14} color={palette.mint} /><Text style={s.connectedText}>Connected</Text></View>
              <TouchableOpacity onPress={() => notReady('More options')} style={s.disconnectBtn}><Ionicons name="ellipsis-horizontal" size={16} color={palette.textDim} /></TouchableOpacity>
            </View>
          ))}
        </View>

        {/* Available */}
        <Text style={s.sectionTitle}>Available Platforms</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {available.map(p => (
            <TouchableOpacity onPress={() => notReady('Tap to connect')} key={p.key} style={s.platformCard}>
              <View style={[s.platformIcon, { backgroundColor: alpha(p.color, 0.12) }]}>
                <Ionicons name={p.icon as any} size={20} color={p.color} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.platformName}>{p.name}</Text>
                <Text style={s.platformHandle}>Tap to connect</Text>
              </View>
              <View style={s.connectBtn}>
                <Ionicons name="add" size={16} color={palette.primary} />
                <Text style={s.connectBtnText}>Connect</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>

        <View style={s.helpCard}>
          <Ionicons name="help-circle-outline" size={16} color={palette.textDim} />
          <Text style={s.helpText}>Connecting your platforms enables automatic analytics sync, audience insights, and AI-powered content recommendations.</Text>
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
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.md, borderRadius: radius.lg, backgroundColor: alpha(palette.mint, 0.06), borderWidth: 1, borderColor: alpha(palette.mint, 0.15) },
  infoText: { flex: 1, fontSize: 11, color: palette.textDim, lineHeight: 16 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  platformCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  platformCardConnected: { borderColor: alpha(palette.mint, 0.15) },
  platformIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  platformName: { fontSize: 14, fontWeight: '700', color: palette.text },
  platformHandle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  connectedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  connectedText: { fontSize: 10, color: palette.mint, fontWeight: '600' },
  disconnectBtn: { width: 28, height: 28, borderRadius: 14, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  connectBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: alpha(palette.primary, 0.08), borderWidth: 1, borderColor: alpha(palette.primary, 0.15) },
  connectBtnText: { fontSize: 11, fontWeight: '600', color: palette.primary },
  helpCard: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginHorizontal: spacing.lg, marginTop: spacing.xl, padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  helpText: { flex: 1, fontSize: 11, color: palette.textDim, lineHeight: 16 },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */
export default function ConnectSocialsScreen() {
  return (
    <FeatureGate feature="socialAnalytics">
      <ConnectSocialsScreenContent />
    </FeatureGate>
  );
}
