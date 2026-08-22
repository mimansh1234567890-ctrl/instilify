import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { palette, alpha, radius, spacing } from '@/constants/theme';
import { StatCard } from '@/components/Charts';
import { api } from '@/lib/api';
import { useFocusEffect } from 'expo-router';
import Toast from 'react-native-toast-message';

function AgencyBillingContent() {
  const router = useRouter();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getAgencyBilling();
          setData(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load billing', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const outstanding = data?.outstanding || '₹0';
  const totalBilled = data?.totalBilled || '₹0';
  const invoices = data?.invoices || [];

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={24} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Client Billing</Text>
        <TouchableOpacity style={s.addBtn}>
          <Ionicons name="download-outline" size={24} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={s.content}>
        <View style={s.statsRow}>
          <StatCard label="Outstanding" value={outstanding} />
          <StatCard label="Total Billed YTD" value={totalBilled} />
        </View>

        <Text style={s.sectionTitle}>Recent Invoices</Text>
        <View style={s.invoiceList}>
          {invoices.map((inv: any) => (
            <View key={inv.id} style={s.invoiceCard}>
              <View style={s.invLeft}>
                <View style={s.invIcon}>
                  <Ionicons name="document-text" size={20} color={palette.primary} />
                </View>
                <View>
                  <Text style={s.invClient}>{inv.client}</Text>
                  <Text style={s.invId}>{inv.id} • {inv.date}</Text>
                </View>
              </View>
              <View style={s.invRight}>
                <Text style={s.invAmount}>{inv.amount}</Text>
                <View style={[s.badge, inv.status === 'paid' ? s.badgePaid : inv.status === 'overdue' ? s.badgeOverdue : s.badgePending]}>
                  <Text style={[s.badgeText, inv.status === 'paid' ? s.badgeTextPaid : inv.status === 'overdue' ? s.badgeTextOverdue : s.badgeTextPending]}>
                    {inv.status.toUpperCase()}
                  </Text>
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  headerTitle: { fontSize: 18, fontWeight: '600', color: palette.text },
  backBtn: { padding: spacing.sm, marginLeft: -spacing.sm },
  addBtn: { padding: spacing.sm, marginRight: -spacing.sm },
  content: { padding: spacing.lg, paddingBottom: spacing.xl },
  
  statsRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.xl },
  sectionTitle: { fontSize: 16, fontWeight: '600', color: palette.text, marginBottom: spacing.md },
  
  invoiceList: { gap: spacing.md },
  invoiceCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: palette.surface, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border },
  invLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  invIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: alpha(palette.primary, 0.1), justifyContent: 'center', alignItems: 'center' },
  invClient: { fontSize: 15, fontWeight: '600', color: palette.text, marginBottom: 2 },
  invId: { fontSize: 12, color: palette.textDim },
  
  invRight: { alignItems: 'flex-end', gap: 6 },
  invAmount: { fontSize: 15, fontWeight: '700', color: palette.text },
  
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
  badgePaid: { backgroundColor: alpha(palette.mint, 0.1) },
  badgeOverdue: { backgroundColor: alpha(palette.danger, 0.1) },
  badgePending: { backgroundColor: alpha(palette.amber, 0.1) },
  badgeText: { fontSize: 10, fontWeight: '700' },
  badgeTextPaid: { color: palette.mint },
  badgeTextOverdue: { color: palette.danger },
  badgeTextPending: { color: palette.amber },
});

export default function AgencyBillingScreen() {
  return <AgencyBillingContent />;
}
