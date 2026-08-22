import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { useFocusEffect } from 'expo-router';
import Toast from 'react-native-toast-message';

function AgencyClientsContent() {
  const router = useRouter();
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getAgencyClients();
          setClients(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load clients', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={24} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Brand Clients</Text>
        <TouchableOpacity style={s.addBtn}>
          <Ionicons name="add" size={24} color={palette.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={s.content}>
        {clients.map((client: any) => (
          <View key={client.id} style={s.card}>
            <View style={s.cardHeader}>
              <View style={s.cardIcon}>
                <Ionicons name="business" size={20} color={palette.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.cardTitle}>{client.name}</Text>
                <Text style={s.cardSub}>{client.industry}</Text>
              </View>
              <View style={[s.badge, client.status === 'active' ? s.badgeActive : s.badgePaused]}>
                <Text style={[s.badgeText, client.status === 'active' ? s.badgeTextActive : s.badgeTextPaused]}>
                  {client.status.toUpperCase()}
                </Text>
              </View>
            </View>
            <View style={s.cardMetrics}>
              <View style={s.metric}>
                <Text style={s.metricLabel}>Active Campaigns</Text>
                <Text style={s.metricVal}>{client.activeCampaigns}</Text>
              </View>
              <View style={s.metric}>
                <Text style={s.metricLabel}>Budget Allocated</Text>
                <Text style={s.metricVal}>{client.budgetAllocated}</Text>
              </View>
            </View>
            <View style={s.cardActions}>
              <TouchableOpacity style={s.switchBtn}>
                <Text style={s.switchBtnText}>Switch to Client Portal</Text>
                <Ionicons name="swap-horizontal" size={16} color={palette.primary} />
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  headerTitle: { fontSize: 18, fontWeight: '600', color: palette.text },
  backBtn: { padding: spacing.sm, marginLeft: -spacing.sm },
  addBtn: { padding: spacing.sm, marginRight: -spacing.sm },
  content: { padding: spacing.lg, gap: spacing.md },
  
  card: { backgroundColor: palette.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, overflow: 'hidden' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  cardIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: alpha(palette.primary, 0.1), justifyContent: 'center', alignItems: 'center' },
  cardTitle: { fontSize: 16, fontWeight: '600', color: palette.text, marginBottom: 2 },
  cardSub: { fontSize: 13, color: palette.textDim },
  
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
  badgeActive: { backgroundColor: alpha(palette.mint, 0.1) },
  badgePaused: { backgroundColor: alpha(palette.amber, 0.1) },
  badgeText: { fontSize: 10, fontWeight: '700' },
  badgeTextActive: { color: palette.mint },
  badgeTextPaused: { color: palette.amber },
  
  cardMetrics: { flexDirection: 'row', padding: spacing.md },
  metric: { flex: 1 },
  metricLabel: { fontSize: 12, color: palette.textDim, marginBottom: 4 },
  metricVal: { fontSize: 16, fontWeight: '600', color: palette.text },
  
  cardActions: { padding: spacing.md, paddingTop: 0 },
  switchBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: alpha(palette.primary, 0.1), paddingVertical: 12, borderRadius: radius.md },
  switchBtnText: { color: palette.primary, fontSize: 14, fontWeight: '600' },
});

export default function AgencyClientsScreen() {
  return <AgencyClientsContent />;
}
