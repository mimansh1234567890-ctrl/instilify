import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

const menuItems = [
  { icon: 'person-outline' as const, label: 'Edit Profile', color: '#a855f7' },
  { icon: 'notifications-outline' as const, label: 'Notifications', color: '#3b82f6' },
  { icon: 'lock-closed-outline' as const, label: 'Privacy & Security', color: '#34d399' },
  { icon: 'card-outline' as const, label: 'Payment Methods', color: '#f97316' },
  { icon: 'link-outline' as const, label: 'Connected Accounts', color: '#ec4899' },
  { icon: 'color-palette-outline' as const, label: 'Appearance', color: '#22d3ee' },
  { icon: 'help-circle-outline' as const, label: 'Help & Support', color: '#fbbf24' },
  { icon: 'document-text-outline' as const, label: 'Terms & Privacy', color: '#71717a' },
];

export default function ProfileScreen() {
  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 50 }}>
      {/* Profile Header */}
      <View style={styles.header}>
        <LinearGradient colors={['#7c3aed', '#ec4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={styles.avatarGradient}>
          <View style={styles.avatarInner}>
            <Text style={styles.avatarText}>MV</Text>
          </View>
        </LinearGradient>
        <Text style={styles.name}>Mimansh Verma</Text>
        <Text style={styles.handle}>@mimansh</Text>
        <Text style={styles.bio}>Building the future of creator commerce 🚀</Text>

        {/* Stats */}
        <View style={styles.statsRow}>
          {[
            { value: '92', label: 'Trust Score', icon: 'shield-checkmark' as const, color: '#34d399' },
            { value: '2.1M', label: 'Reach', icon: 'eye' as const, color: '#a855f7' },
            { value: '4.8%', label: 'Engagement', icon: 'heart' as const, color: '#ec4899' },
          ].map((stat) => (
            <View key={stat.label} style={styles.stat}>
              <Ionicons name={stat.icon} size={16} color={stat.color} style={{ marginBottom: 4 }} />
              <Text style={styles.statValue}>{stat.value}</Text>
              <Text style={styles.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>

        {/* Edit button */}
        <TouchableOpacity activeOpacity={0.8} style={{ width: '100%', marginTop: 20 }}>
          <LinearGradient colors={['#7c3aed', '#ec4899']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={styles.editButton}>
            <Ionicons name="create-outline" size={18} color="#fff" />
            <Text style={styles.editText}>Edit Profile</Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>

      {/* Menu Items */}
      <View style={styles.menuCard}>
        {menuItems.map((item, i) => (
          <TouchableOpacity key={item.label} style={[styles.menuItem, i === menuItems.length - 1 && { borderBottomWidth: 0 }]} activeOpacity={0.6}>
            <View style={[styles.menuIcon, { backgroundColor: item.color + '15' }]}>
              <Ionicons name={item.icon} size={20} color={item.color} />
            </View>
            <Text style={styles.menuLabel}>{item.label}</Text>
            <Ionicons name="chevron-forward" size={18} color="#3f3f46" />
          </TouchableOpacity>
        ))}
      </View>

      {/* Logout */}
      <TouchableOpacity style={styles.logoutButton} activeOpacity={0.7}>
        <Ionicons name="log-out-outline" size={20} color="#ef4444" />
        <Text style={styles.logoutText}>Log Out</Text>
      </TouchableOpacity>

      <Text style={styles.version}>Instilify v1.0.0</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050507' },
  header: { alignItems: 'center', paddingTop: Platform.OS === 'ios' ? 20 : 20, paddingBottom: 10, paddingHorizontal: 30 },
  avatarGradient: { width: 90, height: 90, borderRadius: 30, padding: 3 },
  avatarInner: { flex: 1, borderRadius: 27, backgroundColor: '#0a0a0f', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 30, fontWeight: '800', letterSpacing: -0.5 },
  name: { color: '#fafafa', fontSize: 24, fontWeight: '800', marginTop: 16, letterSpacing: -0.3 },
  handle: { color: '#a855f7', fontSize: 15, fontWeight: '600', marginTop: 2 },
  bio: { color: '#71717a', fontSize: 14, marginTop: 8, textAlign: 'center', lineHeight: 20 },

  statsRow: { flexDirection: 'row', marginTop: 20, gap: 12, width: '100%' },
  stat: {
    flex: 1, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.03)',
    borderRadius: 18, paddingVertical: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)',
  },
  statValue: { color: '#fafafa', fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  statLabel: { color: '#52525b', fontSize: 10, fontWeight: '600', marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.5 },

  editButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, padding: 14 },
  editText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  menuCard: {
    marginHorizontal: 20, marginTop: 24, backgroundColor: 'rgba(10,10,18,0.6)',
    borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)',
  },
  menuItem: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 16,
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)',
  },
  menuIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  menuLabel: { color: '#d4d4d8', fontSize: 15, fontWeight: '500', flex: 1 },

  logoutButton: {
    marginHorizontal: 20, marginTop: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: 'rgba(239,68,68,0.08)', borderWidth: 1, borderColor: 'rgba(239,68,68,0.15)',
    borderRadius: 18, padding: 16,
  },
  logoutText: { color: '#ef4444', fontSize: 16, fontWeight: '600' },

  version: { textAlign: 'center', color: '#3f3f46', fontSize: 12, marginTop: 20, fontWeight: '500' },
});
