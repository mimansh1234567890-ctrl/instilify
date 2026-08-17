import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

export default function AuditLogsScreen() {
  /**
   * Gated, because every entry below is invented.
   *
   * This shipped live listing sign-ins with IP addresses, device names, cities
   * and a payment-method change naming a bank and the last four digits of an
   * account — none of it from any request. A fabricated security log is
   * uniquely harmful: a user reading it cannot tell that their account has
   * *not* been reviewed, and would have no reason to look for a real breach.
   *
   * `AuditLog` exists server-side and records money and deal events, but
   * nothing exposes a user-facing session history, so this cannot be made real
   * by wiring it up.
   */
  return (
    <FeatureGate feature="securityLog">
      <AuditLogsScreenBody />
    </FeatureGate>
  );
}

function AuditLogsScreenBody() {
  const router = useRouter();

  const logs = [
    { action: 'Contract signed (CTR-2026-0042)', ip: '103.14.22.8', device: 'iPhone 15 Pro', location: 'Mumbai, IN', time: 'Aug 8, 2026, 14:32' },
    { action: 'Payment method updated (HDFC ending in 4523)', ip: '103.14.22.8', device: 'iPhone 15 Pro', location: 'Mumbai, IN', time: 'Aug 7, 2026, 11:15' },
    { action: 'Successful login', ip: '45.22.11.9', device: 'MacBook Pro (Chrome)', location: 'Pune, IN', time: 'Aug 6, 2026, 09:00' },
    { action: 'Password changed', ip: '45.22.11.9', device: 'MacBook Pro (Chrome)', location: 'Pune, IN', time: 'Aug 5, 2026, 18:45' },
    { action: 'API Key generated (Analytics Read)', ip: '103.14.22.8', device: 'iPhone 15 Pro', location: 'Mumbai, IN', time: 'Aug 1, 2026, 10:20' },
  ];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Security Logs</Text>
        <TouchableOpacity onPress={() => notReady('Download', 'File export lands with the documents release.')} style={s.backBtn}><Ionicons name="download-outline" size={20} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        
        <View style={s.infoBanner}>
          <Ionicons name="information-circle" size={16} color={palette.blue} />
          <Text style={s.infoText}>This is a record of critical security and financial actions on your account for the last 30 days.</Text>
        </View>

        <View style={{ paddingHorizontal: spacing.lg }}>
          {logs.map((log, i) => (
            <View key={i} style={s.logCard}>
              <Text style={s.logAction}>{log.action}</Text>
              
              <View style={s.logMetaGrid}>
                <View style={s.logMetaItem}>
                  <Text style={s.logMetaLabel}>Time</Text>
                  <Text style={s.logMetaValue}>{log.time}</Text>
                </View>
                <View style={s.logMetaItem}>
                  <Text style={s.logMetaLabel}>Device</Text>
                  <Text style={s.logMetaValue}>{log.device}</Text>
                </View>
                <View style={s.logMetaItem}>
                  <Text style={s.logMetaLabel}>Location</Text>
                  <Text style={s.logMetaValue}>{log.location}</Text>
                </View>
                <View style={s.logMetaItem}>
                  <Text style={s.logMetaLabel}>IP Address</Text>
                  <Text style={s.logMetaValue}>{log.ip}</Text>
                </View>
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
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  infoBanner: { flexDirection: 'row', alignItems: 'flex-start', marginHorizontal: spacing.lg, padding: spacing.md, backgroundColor: alpha(palette.blue, 0.1), borderRadius: radius.lg, marginBottom: spacing.xl },
  infoText: { flex: 1, fontSize: 12, color: palette.textDim, marginLeft: spacing.sm, lineHeight: 18 },
  logCard: { backgroundColor: palette.surfaceRaised, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.md },
  logAction: { fontSize: 14, fontWeight: '700', color: palette.text, marginBottom: spacing.md },
  logMetaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  logMetaItem: { width: '47%' },
  logMetaLabel: { fontSize: 9, color: palette.textGhost, textTransform: 'uppercase', marginBottom: 2 },
  logMetaValue: { fontSize: 12, color: palette.textDim },
});
