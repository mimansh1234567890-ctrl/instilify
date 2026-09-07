import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { ScreenTitle } from '@/components/ScreenTitle';

export default function AuditLogsScreen() {
  /**
   * Reads `/audit-logs`, and shows nothing when there is nothing.
   *
   * This once shipped listing sign-ins with IP addresses, device names, cities
   * and a payment-method change naming a bank and the last four digits of an
   * account — none of it from any request. A fabricated security log is
   * uniquely harmful: a user reading it cannot tell that their account has
   * *not* been reviewed, and would have no reason to look for a real breach.
   *
   * The comment that replaced those entries said the screen was gated. It was
   * not: the export rendered the body unconditionally, and by then the
   * endpoint existed and was being called. Keeping the history is worth it;
   * keeping the false present tense was not.
   */
  return (
    <AuditLogsScreenBody />
  );
}

function AuditLogsScreenBody() {
  const router = useRouter();

  const [logs, setLogs] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  /**
   * Whether the load failed, kept apart from an empty list.
   *
   * A toast is the only thing that used to mark a failure, and a toast is gone
   * in four seconds. After it went, a security log that had failed to load
   * looked exactly like a security log with nothing in it — and on this screen
   * of all screens, "nothing happened to your account" and "we could not tell
   * you what happened" are not the same sentence.
   */
  const [failed, setFailed] = React.useState(false);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          setFailed(false);
          const res = await api.getAuditLogs();
          setLogs(res.logs || []);
        } catch (e: any) {
          setFailed(true);
          Toast.show({ type: 'error', text1: 'Failed to load audit logs', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const exportLogs = async () => {
    try {
      const html = `
        <html>
          <head>
            <style>
              body { font-family: -apple-system, sans-serif; padding: 40px; color: #111; }
              h1 { font-size: 24px; margin-bottom: 20px; border-bottom: 1px solid #eee; padding-bottom: 10px; }
              table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 14px; }
              th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
              th { background-color: #f9f9f9; color: #666; text-transform: uppercase; font-size: 12px; }
            </style>
          </head>
          <body>
            <h1>Security Audit Logs (Last 30 Days)</h1>
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Device</th>
                  <th>Location</th>
                  <th>IP Address</th>
                </tr>
              </thead>
              <tbody>
                ${logs.map(l => `
                  <tr>
                    <td>${l.time}</td>
                    <td>${l.action}</td>
                    <td>${l.device}</td>
                    <td>${l.location}</td>
                    <td>${l.ip}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </body>
        </html>
      `;
      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri);
    } catch (e: any) {
      showToast('error', 'Export Failed', e.message);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Security Logs</ScreenTitle>
        <PressableScale onPress={exportLogs} style={s.backBtn} accessibilityLabel="Export the audit log"><Ionicons name="download-outline" size={20} color={palette.text} /></PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        
        <View style={s.infoBanner}>
          <Ionicons name="information-circle" size={16} color={palette.blue} />
          <Text style={s.infoText}>This is a record of critical security and financial actions on your account for the last 30 days.</Text>
        </View>

        {!loading && logs.length === 0 ? (
          <View style={s.emptyCard}>
            <Ionicons
              name={failed ? 'cloud-offline-outline' : 'shield-checkmark-outline'}
              size={28}
              color={failed ? palette.danger : palette.textDim}
            />
            <Text style={s.emptyTitle}>
              {failed ? 'This did not load' : 'Nothing to report'}
            </Text>
            <Text style={s.emptyBody}>
              {failed
                ? 'We could not fetch your security record. Pull down to try again — this is not the same as having no activity.'
                : 'No sign-ins from new devices, password changes or payout-account edits in the last 30 days.'}
            </Text>
          </View>
        ) : null}

        <View style={{ paddingHorizontal: spacing.lg }}>
          {logs.map((log: any, i: number) => (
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
  emptyCard: {
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.lg,
    padding: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
  },
  emptyTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  emptyBody: { color: palette.textDim, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  logCard: { backgroundColor: palette.surfaceRaised, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.md },
  logAction: { fontSize: 14, fontWeight: '700', color: palette.text, marginBottom: spacing.md },
  logMetaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  logMetaItem: { width: '47%' },
  logMetaLabel: { fontSize: 9, color: palette.textGhost, textTransform: 'uppercase', marginBottom: 2 },
  logMetaValue: { fontSize: 12, color: palette.textDim },
});
