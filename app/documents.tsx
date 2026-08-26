import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

const { width } = Dimensions.get('window');

type Document = {
  id: string;
  name: string;
  type: 'contract' | 'invoice' | 'tax' | 'identity' | 'bank';
  status: 'verified' | 'pending' | 'expired' | 'missing';
  date: string;
  size?: string;
};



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
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getDocuments();
          setDocuments(res.documents || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load documents', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const filtered = filter === 'all' ? documents : documents.filter(d => d.type === filter);

  const verifiedCount = documents.filter(d => d.status === 'verified').length;

  const pendingCount = documents.filter(d => d.status === 'pending').length;
  const missingCount = documents.filter(d => d.status === 'missing').length;

  /* The badge and the bar are the same number as the counts beneath them. */
  const trackedCount = verifiedCount + pendingCount + missingCount;
  const verifiedPct = trackedCount ? Math.round((verifiedCount / trackedCount) * 100) : 0;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Documents</Text>
        <PressableScale onPress={() => showToast('info', 'Documents', 'Document management coming in the next update.')} style={s.backBtn}>
          <Ionicons name="cloud-upload-outline" size={20} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Verification Status */}
        <View style={s.statusCard}>
          <View style={s.statusHeader}>
            <Text style={s.statusTitle}>Verification Status</Text>
            {/* "85% Complete" and an 85%-wide bar, both literals, directly
                above "0 Verified · 0 Pending · 0 Missing" — 85% of nothing.

                And with nothing uploaded at all, "0% Complete" beside "0
                Missing" reads as a failed verification when in fact nobody has
                asked for anything yet. A percentage needs a denominator; with
                no documents tracked there isn't one, so it says so. */}
            <View style={[s.statusBadge, { backgroundColor: alpha(verifiedPct > 0 ? palette.mint : palette.textDim, 0.12) }]}>
              <Ionicons name="shield-checkmark" size={14} color={verifiedPct > 0 ? palette.mint : palette.textDim} />
              <Text style={[s.statusBadgeText, { color: verifiedPct > 0 ? palette.mint : palette.textDim }]}>
                {trackedCount ? `${verifiedPct}% Complete` : 'Nothing uploaded yet'}
              </Text>
            </View>
          </View>
          {/* An empty track under "Nothing uploaded yet" is a bar measuring
              nothing — it goes with the counts it belongs to. */}
          {trackedCount > 0 && (
            <View style={s.statusBar}>
              <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                style={[s.statusBarFill, { width: `${verifiedPct}%` }]} />
            </View>
          )}
          {trackedCount > 0 && (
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
          )}
        </View>

        {/* A "Tax Summary (FY 2026-27)" of ₹12,50,000 earned, ₹1,25,000 TDS
            and ₹85,000 payable — three literals, shown as this user's tax
            position, above a document list that is always empty because
            `/content/documents` returns [] without querying anything. The
            real figures, such as they are, live on the Tax Center, which
            derives them from paid invoices. */}
        <PressableScale onPress={() => router.push('/tax-center')} style={s.taxLink}>
          <Ionicons name="calculator-outline" size={18} color={palette.brand} />
          <Text style={s.taxLinkText}>See your figures in the Tax Center</Text>
          <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
        </PressableScale>

        {/* Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll} contentContainerStyle={{ paddingHorizontal: spacing.lg }}>
          {['all', 'identity', 'tax', 'contract', 'invoice', 'bank'].map(f => (
            <PressableScale
              key={f}
              onPress={() => setFilter(f)}
              style={[s.filterChip, filter === f && s.filterChipActive]}
            >
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>
                {f === 'all' ? 'All' : typeConfig[f]?.label || f}
              </Text>
            </PressableScale>
          ))}
        </ScrollView>

        {/* Document List */}
        <View style={{ paddingHorizontal: spacing.lg }}>
          {filtered.map(doc => {
            const type = typeConfig[doc.type];
            const status = statusConfig[doc.status];
            return (
              <PressableScale onPress={() => showToast('info', 'Documents', 'Document management coming in the next update.')} key={doc.id} style={s.docCard}>
                <View style={[s.docIcon, { backgroundColor: alpha(type.color, 0.12) }]}>
                  <Ionicons name={type.icon as any} size={20} color={type.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.docName}>{doc.name}</Text>
                  <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs }}>
                    <Text style={s.docMeta}>{type.label}</Text>
                    {doc.date ? <Text style={s.docMeta}>{doc.date}</Text> : null}
                    {doc.size ? <Text style={s.docMeta}>{doc.size}</Text> : null}
                  </View>
                </View>
                <View style={[s.docStatus, { backgroundColor: alpha(status.color, 0.12) }]}>
                  <Ionicons name={status.icon as any} size={12} color={status.color} />
                  <Text style={[s.docStatusText, { color: status.color }]}>{status.label}</Text>
                </View>
              </PressableScale>
            );
          })}
        </View>

        {/* Upload CTA */}
        <PressableScale onPress={() => showToast('info', 'Documents', 'Document management coming in the next update.')} style={s.uploadCard}>
          {/* The primary-button gradient, not the identity one. Second of the
              button sites on `gradients.brand`; each is being moved and
              rendered rather than swept. */}
          <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={s.uploadGrad}>
            <Ionicons name="cloud-upload" size={24} color={palette.onPrimary} />
            <Text style={s.uploadTitle}>Upload Document</Text>
            <Text style={s.uploadSub}>PDF, JPG, PNG up to 10MB</Text>
          </LinearGradient>
        </PressableScale>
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
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.pill },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  statusBar: { height: 6, backgroundColor: palette.surfaceHigh, borderRadius: 3, marginTop: spacing.md, overflow: 'hidden' },
  statusBarFill: { height: 6, borderRadius: 3 },
  statusStats: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
  statusStatItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusStatText: { fontSize: 11, color: palette.textDim },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.lg, marginBottom: spacing.md,
  },
  taxLink: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  taxLinkText: { flex: 1, color: palette.text, fontSize: 13, fontWeight: '600' },
  taxRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  taxCard: {
    flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.md, borderWidth: 1, borderColor: palette.border,
  },
  taxLabel: { fontSize: 10, color: palette.textDim, fontWeight: '600' },
  taxValue: { fontSize: 15, fontWeight: '800', marginTop: spacing.xs },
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
  docIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  docName: { fontSize: 14, fontWeight: '700', color: palette.text },
  docMeta: { fontSize: 10, color: palette.textGhost },
  docStatus: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.pill },
  docStatusText: { fontSize: 10, fontWeight: '700' },
  uploadCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginTop: spacing.xl },
  uploadGrad: { padding: spacing.xl, alignItems: 'center' },
  uploadTitle: { fontSize: 16, fontWeight: '700', color: palette.onPrimary, marginTop: spacing.sm },
  uploadSub: { fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: spacing.xs },
});

export default function DocumentsScreen() {
  return (
          <DocumentsScreenContent />
  );
}
