import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type Document = {
  id: string;
  name: string;
  type: 'contract' | 'invoice' | 'tax' | 'identity' | 'bank';
  status: 'verified' | 'pending' | 'expired' | 'missing';
  date: string;
  size?: string;
};

const DOCUMENTS: Document[] = [
  { id: '1', name: 'PAN Card', type: 'identity', status: 'verified', date: '2026-01-15', size: '1.2 MB' },
  { id: '2', name: 'GST Certificate', type: 'tax', status: 'verified', date: '2026-03-01', size: '850 KB' },
  { id: '3', name: 'Bank Statement', type: 'bank', status: 'pending', date: '2026-07-01', size: '2.4 MB' },
  { id: '4', name: 'Nike Contract', type: 'contract', status: 'verified', date: '2026-07-15', size: '340 KB' },
  { id: '5', name: 'Samsung Invoice', type: 'invoice', status: 'verified', date: '2026-08-01', size: '120 KB' },
  { id: '6', name: 'Aadhaar Card', type: 'identity', status: 'verified', date: '2025-12-20', size: '1.8 MB' },
  { id: '7', name: 'TDS Certificate', type: 'tax', status: 'missing', date: '', size: '' },
  { id: '8', name: 'W-8BEN Form', type: 'tax', status: 'pending', date: '2026-06-15', size: '90 KB' },
];

const statusConfig: Record<string, { label: string; color: string; icon: string }> = {
  verified: { label: 'Verified', color: palette.mint, icon: 'checkmark-circle' },
  pending: { label: 'Pending', color: palette.amber, icon: 'time' },
  expired: { label: 'Expired', color: palette.danger, icon: 'alert-circle' },
  missing: { label: 'Missing', color: palette.danger, icon: 'close-circle' },
};

const typeConfig: Record<string, { label: string; icon: string; color: string }> = {
  contract: { label: 'Contract', icon: 'document-text-outline', color: palette.primary },
  invoice: { label: 'Invoice', icon: 'receipt-outline', color: palette.mint },
  tax: { label: 'Tax', icon: 'calculator-outline', color: palette.amber },
  identity: { label: 'Identity', icon: 'id-card-outline', color: palette.blue },
  bank: { label: 'Banking', icon: 'card-outline', color: palette.pink },
};

function DocumentsScreenContent() {
  const router = useRouter();
  const [filter, setFilter] = useState('all');

  const filtered = filter === 'all' ? DOCUMENTS : DOCUMENTS.filter(d => d.type === filter);

  const verifiedCount = DOCUMENTS.filter(d => d.status === 'verified').length;
  const pendingCount = DOCUMENTS.filter(d => d.status === 'pending').length;
  const missingCount = DOCUMENTS.filter(d => d.status === 'missing').length;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Documents</Text>
        <TouchableOpacity onPress={() => notReady('Upload')} style={s.backBtn}>
          <Ionicons name="cloud-upload-outline" size={20} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Verification Status */}
        <View style={s.statusCard}>
          <View style={s.statusHeader}>
            <Text style={s.statusTitle}>Verification Status</Text>
            <View style={[s.statusBadge, { backgroundColor: alpha(palette.mint, 0.12) }]}>
              <Ionicons name="shield-checkmark" size={14} color={palette.mint} />
              <Text style={[s.statusBadgeText, { color: palette.mint }]}>85% Complete</Text>
            </View>
          </View>
          <View style={s.statusBar}>
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={[s.statusBarFill, { width: '85%' }]} />
          </View>
          <View style={s.statusStats}>
            <View style={s.statusStatItem}>
              <View style={[s.statusDot, { backgroundColor: palette.mint }]} />
              <Text style={s.statusStatText}>{verifiedCount} Verified</Text>
            </View>
            <View style={s.statusStatItem}>
              <View style={[s.statusDot, { backgroundColor: palette.amber }]} />
              <Text style={s.statusStatText}>{pendingCount} Pending</Text>
            </View>
            <View style={s.statusStatItem}>
              <View style={[s.statusDot, { backgroundColor: palette.danger }]} />
              <Text style={s.statusStatText}>{missingCount} Missing</Text>
            </View>
          </View>
        </View>

        {/* Tax Summary */}
        <Text style={s.sectionTitle}>Tax Summary (FY 2026-27)</Text>
        <View style={s.taxRow}>
          {[
            { label: 'Total Earnings', value: '₹12,50,000', color: palette.mint },
            { label: 'TDS Deducted', value: '₹1,25,000', color: palette.amber },
            { label: 'Net Payable', value: '₹85,000', color: palette.danger },
          ].map((tax, i) => (
            <View key={i} style={s.taxCard}>
              <Text style={s.taxLabel}>{tax.label}</Text>
              <Text style={[s.taxValue, { color: tax.color }]}>{tax.value}</Text>
            </View>
          ))}
        </View>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {['all', 'identity', 'tax', 'contract', 'invoice', 'bank'].map(f => (
            <TouchableOpacity
              key={f}
              onPress={() => setFilter(f)}
              style={[s.filterChip, filter === f && s.filterChipActive]}
            >
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>
                {f === 'all' ? 'All' : typeConfig[f]?.label || f}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Document List */}
        <View style={{ paddingHorizontal: spacing.lg }}>
          {filtered.map(doc => {
            const type = typeConfig[doc.type];
            const status = statusConfig[doc.status];
            return (
              <TouchableOpacity onPress={() => notReady('Document')} key={doc.id} style={s.docCard} activeOpacity={0.7}>
                <View style={[s.docIcon, { backgroundColor: alpha(type.color, 0.12) }]}>
                  <Ionicons name={type.icon as any} size={20} color={type.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.docName}>{doc.name}</Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                    <Text style={s.docMeta}>{type.label}</Text>
                    {doc.date ? <Text style={s.docMeta}>{doc.date}</Text> : null}
                    {doc.size ? <Text style={s.docMeta}>{doc.size}</Text> : null}
                  </View>
                </View>
                <View style={[s.docStatus, { backgroundColor: alpha(status.color, 0.12) }]}>
                  <Ionicons name={status.icon as any} size={12} color={status.color} />
                  <Text style={[s.docStatusText, { color: status.color }]}>{status.label}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Upload CTA */}
        <TouchableOpacity onPress={() => notReady('Upload')} style={s.uploadCard}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.uploadGrad}>
            <Ionicons name="cloud-upload" size={24} color="#fff" />
            <Text style={s.uploadTitle}>Upload Document</Text>
            <Text style={s.uploadSub}>PDF, JPG, PNG up to 10MB</Text>
          </LinearGradient>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  statusCard: {
    marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  statusHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  statusBar: { height: 6, backgroundColor: palette.surfaceHigh, borderRadius: 3, marginTop: spacing.md, overflow: 'hidden' },
  statusBarFill: { height: 6, borderRadius: 3 },
  statusStats: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
  statusStatItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusStatText: { fontSize: 11, color: palette.textDim },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.lg, marginBottom: spacing.md,
  },
  taxRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  taxCard: {
    flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.md, borderWidth: 1, borderColor: palette.border,
  },
  taxLabel: { fontSize: 10, color: palette.textDim, fontWeight: '600' },
  taxValue: { fontSize: 15, fontWeight: '800', marginTop: 4 },
  filterScroll: { marginBottom: spacing.md },
  filterChip: {
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderRadius: radius.pill, marginRight: spacing.sm,
    backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border,
  },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  docCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  docIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  docName: { fontSize: 14, fontWeight: '700', color: palette.text },
  docMeta: { fontSize: 10, color: palette.textGhost },
  docStatus: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  docStatusText: { fontSize: 10, fontWeight: '700' },
  uploadCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginTop: spacing.xl },
  uploadGrad: { padding: spacing.xl, alignItems: 'center' },
  uploadTitle: { fontSize: 16, fontWeight: '700', color: '#fff', marginTop: spacing.sm },
  uploadSub: { fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: 4 },
});

/**
 * Gated: no backend behind it. See `lib/features.ts`.
 */
export default function DocumentsScreen() {
  return (
    <FeatureGate feature="contentLibrary">
      <DocumentsScreenContent />
    </FeatureGate>
  );
}
