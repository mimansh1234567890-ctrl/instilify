import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

const transactions = [
  { desc: 'Escrow release — Nike', amount: '+$2,500', type: 'credit', time: '2m ago', icon: 'arrow-down-circle' as const },
  { desc: 'Payout to bank ****4521', amount: '-$5,000', type: 'debit', time: '1d ago', icon: 'arrow-up-circle' as const },
  { desc: 'Invoice — Samsung', amount: '+$1,800', type: 'credit', time: '2d ago', icon: 'arrow-down-circle' as const },
  { desc: 'Platform fee (5%)', amount: '-$125', type: 'debit', time: '2d ago', icon: 'remove-circle' as const },
  { desc: 'Milestone — Adidas', amount: '+$4,000', type: 'credit', time: '5d ago', icon: 'arrow-down-circle' as const },
  { desc: 'Creator payout', amount: '-$3,200', type: 'debit', time: '1w ago', icon: 'arrow-up-circle' as const },
];

export default function WalletScreen() {
  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
      {/* Balance Card */}
      <LinearGradient colors={['#7c3aed', '#ec4899', '#f97316']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={styles.balanceCard}>
        <View style={styles.balanceCardInner}>
          <Text style={styles.balanceLabel}>Available Balance</Text>
          <Text style={styles.balanceValue}>$45,820</Text>
          <View style={styles.subBalances}>
            <View style={styles.subBalance}>
              <Ionicons name="time-outline" size={16} color="rgba(255,255,255,0.6)" />
              <View>
                <Text style={styles.subLabel}>Pending</Text>
                <Text style={styles.subValue}>$12,500</Text>
              </View>
            </View>
            <View style={styles.divider} />
            <View style={styles.subBalance}>
              <Ionicons name="lock-closed-outline" size={16} color="rgba(255,255,255,0.6)" />
              <View>
                <Text style={styles.subLabel}>In Escrow</Text>
                <Text style={styles.subValue}>$28,000</Text>
              </View>
            </View>
          </View>
        </View>
      </LinearGradient>

      {/* Action Buttons */}
      <View style={styles.actions}>
        {[
          { icon: 'arrow-up' as const, label: 'Payout', color: '#34d399' },
          { icon: 'add' as const, label: 'Deposit', color: '#3b82f6' },
          { icon: 'swap-horizontal' as const, label: 'Transfer', color: '#a855f7' },
          { icon: 'receipt' as const, label: 'Invoices', color: '#f97316' },
        ].map((a) => (
          <TouchableOpacity key={a.label} style={styles.actionBtn} activeOpacity={0.7}>
            <View style={[styles.actionIcon, { backgroundColor: a.color + '15' }]}>
              <Ionicons name={a.icon} size={22} color={a.color} />
            </View>
            <Text style={styles.actionLabel}>{a.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Transactions */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Transactions</Text>
          <TouchableOpacity><Text style={styles.seeAll}>See All</Text></TouchableOpacity>
        </View>
        <View style={styles.txCard}>
          {transactions.map((tx, i) => (
            <View key={i} style={[styles.txItem, i === transactions.length - 1 && { borderBottomWidth: 0 }]}>
              <View style={[styles.txIcon, { backgroundColor: tx.type === 'credit' ? 'rgba(52,211,153,0.1)' : 'rgba(239,68,68,0.1)' }]}>
                <Ionicons name={tx.icon} size={20} color={tx.type === 'credit' ? '#34d399' : '#ef4444'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.txDesc}>{tx.desc}</Text>
                <Text style={styles.txTime}>{tx.time}</Text>
              </View>
              <Text style={[styles.txAmount, { color: tx.type === 'credit' ? '#34d399' : '#ef4444' }]}>{tx.amount}</Text>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050507' },
  balanceCard: {
    marginHorizontal: 20, marginTop: Platform.OS === 'ios' ? 10 : 10, borderRadius: 26, padding: 2,
    shadowColor: '#7c3aed', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.35, shadowRadius: 20, elevation: 12,
  },
  balanceCardInner: { backgroundColor: 'rgba(5,5,7,0.3)', borderRadius: 24, padding: 24 },
  balanceLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '500' },
  balanceValue: { color: '#fff', fontSize: 44, fontWeight: '800', letterSpacing: -1, marginTop: 4, marginBottom: 20 },
  subBalances: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  subBalance: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 14, padding: 12 },
  subLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 11, fontWeight: '500' },
  subValue: { color: '#fff', fontSize: 17, fontWeight: '700', marginTop: 1 },
  divider: { width: 1, height: 36, backgroundColor: 'rgba(255,255,255,0.1)' },

  actions: { flexDirection: 'row', paddingHorizontal: 20, paddingVertical: 24, gap: 12 },
  actionBtn: { flex: 1, alignItems: 'center', gap: 8 },
  actionIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: '#a1a1aa', fontSize: 12, fontWeight: '600' },

  section: { paddingHorizontal: 20 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sectionTitle: { color: '#fafafa', fontSize: 20, fontWeight: '700', letterSpacing: -0.3 },
  seeAll: { color: '#a855f7', fontSize: 13, fontWeight: '600' },

  txCard: {
    backgroundColor: 'rgba(10,10,18,0.6)', borderRadius: 22, padding: 4,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)',
  },
  txItem: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 14,
    gap: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.03)',
  },
  txIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  txDesc: { color: '#d4d4d8', fontSize: 14, fontWeight: '500' },
  txTime: { color: '#52525b', fontSize: 12, marginTop: 3, fontWeight: '500' },
  txAmount: { fontSize: 16, fontWeight: '700', letterSpacing: -0.3 },
});
