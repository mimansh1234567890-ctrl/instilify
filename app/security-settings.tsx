import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';

export default function SecuritySettingsScreen() {
  const router = useRouter();
  const [biometric, setBiometric] = useState(true);
  const [twoFA, setTwoFA] = useState(true);
  const [loginAlerts, setLoginAlerts] = useState(true);

  const sessions = [
    { device: 'iPhone 16 Pro', location: 'Mumbai, India', last: 'Active now', current: true },
    { device: 'MacBook Pro', location: 'Mumbai, India', last: '2 hours ago', current: false },
    { device: 'Chrome · Windows', location: 'Delhi, India', last: '3 days ago', current: false },
  ];

  const loginHistory = [
    { type: 'success', device: 'iPhone 16 Pro', location: 'Mumbai', time: 'Today, 2:30 PM' },
    { type: 'success', device: 'MacBook Pro', location: 'Mumbai', time: 'Today, 10:15 AM' },
    { type: 'failed', device: 'Unknown · Chrome', location: 'Hyderabad', time: 'Yesterday, 11:42 PM' },
    { type: 'success', device: 'iPhone 16 Pro', location: 'Mumbai', time: 'Yesterday, 8:00 AM' },
  ];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Security</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Security Score */}
        <View style={s.scoreCard}>
          <View style={s.scoreCircle}><Text style={s.scoreValue}>95</Text></View>
          <View>
            <Text style={s.scoreLabel}>Security Score</Text>
            <Text style={s.scoreHint}>Your account is well-protected</Text>
          </View>
          <Ionicons name="shield-checkmark" size={24} color={palette.mint} />
        </View>

        {/* Authentication */}
        <Text style={s.sectionTitle}>Authentication</Text>
        <View style={s.card}>
          {[
            { label: 'Biometric Login', desc: 'Face ID / Fingerprint', value: biometric, toggle: setBiometric, icon: 'finger-print' },
            { label: 'Two-Factor Auth', desc: 'Authenticator app enabled', value: twoFA, toggle: setTwoFA, icon: 'key' },
            { label: 'Login Alerts', desc: 'Email on new device login', value: loginAlerts, toggle: setLoginAlerts, icon: 'notifications' },
          ].map((item, i) => (
            <TouchableOpacity key={i} onPress={() => item.toggle(!item.value)} style={[s.settingRow, i > 0 && { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border }]}>
              <View style={[s.settingIcon, { backgroundColor: alpha(palette.primary, 0.1) }]}>
                <Ionicons name={item.icon as any} size={16} color={palette.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.settingLabel}>{item.label}</Text>
                <Text style={s.settingDesc}>{item.desc}</Text>
              </View>
              <View style={[s.toggle, item.value && s.toggleActive]}>
                <View style={[s.toggleDot, item.value && s.toggleDotActive]} />
              </View>
            </TouchableOpacity>
          ))}
        </View>

        {/* Change Password */}
        <TouchableOpacity onPress={() => notReady('Change Password')} style={s.actionRow}>
          <View style={[s.settingIcon, { backgroundColor: alpha(palette.amber, 0.1) }]}>
            <Ionicons name="lock-closed" size={16} color={palette.amber} />
          </View>
          <Text style={s.actionLabel}>Change Password</Text>
          <Ionicons name="chevron-forward" size={16} color={palette.textDim} />
        </TouchableOpacity>

        {/* Active Sessions */}
        <Text style={s.sectionTitle}>Active Sessions</Text>
        <View style={s.card}>
          {sessions.map((session, i) => (
            <View key={i} style={[s.sessionRow, i > 0 && { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border }]}>
              <View style={[s.sessionIcon, { backgroundColor: session.current ? alpha(palette.mint, 0.1) : alpha(palette.textDim, 0.1) }]}>
                <Ionicons name={session.device.includes('iPhone') ? 'phone-portrait' : session.device.includes('Mac') ? 'laptop' : 'globe'} size={16} color={session.current ? palette.mint : palette.textDim} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.sessionDevice}>{session.device}</Text>
                <Text style={s.sessionMeta}>{session.location} · {session.last}</Text>
              </View>
              {session.current ? (
                <View style={s.currentBadge}><Text style={s.currentText}>CURRENT</Text></View>
              ) : (
                <TouchableOpacity onPress={() => notReady('Recent Login Activity')}><Ionicons name="close-circle" size={18} color={palette.danger} /></TouchableOpacity>
              )}
            </View>
          ))}
        </View>

        {/* Login History */}
        <Text style={s.sectionTitle}>Recent Login Activity</Text>
        <View style={s.card}>
          {loginHistory.map((log, i) => (
            <View key={i} style={[s.logRow, i > 0 && { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: alpha(palette.border, 0.5) }]}>
              <Ionicons name={log.type === 'success' ? 'checkmark-circle' : 'alert-circle'} size={14} color={log.type === 'success' ? palette.mint : palette.danger} />
              <View style={{ flex: 1 }}>
                <Text style={s.logDevice}>{log.device}</Text>
                <Text style={s.logMeta}>{log.location} · {log.time}</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Danger Zone */}
        <Text style={s.sectionTitle}>Danger Zone</Text>
        <TouchableOpacity onPress={() => notReady('Delete Account', 'This is destructive and is not wired up yet — it will ask for confirmation once it is.')} style={s.dangerCard}>
          <Ionicons name="warning" size={18} color={palette.danger} />
          <View style={{ flex: 1 }}>
            <Text style={s.dangerLabel}>Delete Account</Text>
            <Text style={s.dangerDesc}>Permanently delete your account and all data</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={palette.danger} />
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
  scoreCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.lg, backgroundColor: alpha(palette.mint, 0.04), borderRadius: radius.xl, borderWidth: 1, borderColor: alpha(palette.mint, 0.15) },
  scoreCircle: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: palette.mint, alignItems: 'center', justifyContent: 'center' },
  scoreValue: { fontSize: 18, fontWeight: '900', color: palette.mint },
  scoreLabel: { fontSize: 14, fontWeight: '700', color: palette.text },
  scoreHint: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  card: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  settingIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  settingLabel: { fontSize: 14, fontWeight: '600', color: palette.text },
  settingDesc: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  toggle: { width: 44, height: 24, borderRadius: 12, backgroundColor: palette.surfaceHigh, justifyContent: 'center', paddingHorizontal: 2 },
  toggleActive: { backgroundColor: palette.primary },
  toggleDot: { width: 20, height: 20, borderRadius: 10, backgroundColor: palette.textDim },
  toggleDotActive: { backgroundColor: '#fff', alignSelf: 'flex-end' },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginHorizontal: spacing.lg, marginTop: spacing.md, padding: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  actionLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: palette.text },
  sessionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sessionIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  sessionDevice: { fontSize: 13, fontWeight: '600', color: palette.text },
  sessionMeta: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  currentBadge: { backgroundColor: alpha(palette.mint, 0.12), paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill },
  currentText: { fontSize: 7, fontWeight: '800', color: palette.mint, letterSpacing: 0.5 },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  logDevice: { fontSize: 12, fontWeight: '600', color: palette.text },
  logMeta: { fontSize: 10, color: palette.textDim, marginTop: 1 },
  dangerCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginHorizontal: spacing.lg, padding: spacing.lg, backgroundColor: alpha(palette.danger, 0.04), borderRadius: radius.lg, borderWidth: 1, borderColor: alpha(palette.danger, 0.15) },
  dangerLabel: { fontSize: 14, fontWeight: '600', color: palette.danger },
  dangerDesc: { fontSize: 10, color: palette.textDim, marginTop: 2 },
});
