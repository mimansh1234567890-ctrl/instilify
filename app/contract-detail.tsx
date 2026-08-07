import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { notReady } from '@/lib/actions';

type MilestoneStatus = 'completed' | 'in_progress' | 'pending';

export default function ContractDetailScreen() {
  const router = useRouter();
  const [expandedClause, setExpandedClause] = useState<number | null>(0);

  const contract = {
    id: 'CTR-2026-0023', status: 'active' as const, title: 'Summer Fashion Challenge - Creator Agreement',
    parties: { brand: 'Nike India', creator: 'Priya Sharma' },
    created: 'Jul 28, 2026', expires: 'Sep 30, 2026',
    campaign: 'Summer Fashion Challenge', totalValue: '₹1,18,000',
    milestones: [
      { name: 'Content Brief Approval', amount: '₹0', status: 'completed', date: 'Aug 1' },
      { name: 'Draft Content Submission', amount: '₹35,400', status: 'completed', date: 'Aug 5' },
      { name: 'Final Content Delivery', amount: '₹47,200', status: 'in_progress', date: 'Aug 15' },
      { name: 'Performance Report', amount: '₹35,400', status: 'pending', date: 'Aug 30' },
    ],
    clauses: [
      { title: 'Scope of Work', content: 'Creator shall produce 2 Instagram Reels (30-60 seconds each) and 5 Instagram Stories (3 frames each) featuring Nike products. Content must align with the "Summer Fitness Challenge" campaign brief provided by Brand.' },
      { title: 'Content Rights & Usage', content: 'Brand receives non-exclusive usage rights for 6 months from delivery date. Creator retains ownership of original content. Brand may use content across Instagram, Facebook, and YouTube paid advertising. Creator must keep content live on personal profiles for minimum 30 days.' },
      { title: 'Payment Terms', content: 'Total compensation: ₹1,18,000 (inclusive of 18% GST). Payment structure: 30% upon draft approval, 40% upon final delivery, 30% upon performance report. Payments processed via Instilify Escrow within 3 business days of milestone approval.' },
      { title: 'Exclusivity', content: 'Creator agrees to exclusivity in the "Sportswear" category for 14 days before and 14 days after content publication. Creator may not promote competing brands (Adidas, Puma, Reebok, Under Armour) during this period.' },
      { title: 'Revision Policy', content: 'Brand is entitled to 2 rounds of revisions per content piece. Additional revisions will be charged at ₹3,000 per revision round. Revision requests must be submitted within 48 hours of content submission.' },
      { title: 'Confidentiality', content: 'Both parties agree to keep campaign details, compensation, and performance data confidential. NDA remains in effect for 12 months after contract expiration.' },
      { title: 'Termination', content: 'Either party may terminate with 7 days written notice. In case of Brand termination, Creator receives payment for completed milestones. In case of Creator termination, Creator must refund advance payments for undelivered milestones.' },
      { title: 'Dispute Resolution', content: 'Disputes shall be resolved through Instilify\'s built-in mediation process. If unresolved within 14 days, arbitration under Indian Arbitration Act applies. Jurisdiction: Mumbai, India.' },
    ],
    signatures: { brand: { signed: true, name: 'Ananya Reddy', date: 'Jul 28, 2026' }, creator: { signed: true, name: 'Priya Sharma', date: 'Jul 28, 2026' } },
  };

  const statusConfig = { active: { color: palette.mint, label: 'Active' }, pending: { color: palette.amber, label: 'Pending Signature' }, expired: { color: palette.danger, label: 'Expired' }, draft: { color: palette.textDim, label: 'Draft' } };
  // Typing the keys lets TS check the lookups instead of widening `status` to
  // `string` — that widening is what forced the `as any` on the icon below.
  const milestoneIcons: Record<MilestoneStatus, keyof typeof Ionicons.glyphMap> = {
    completed: 'checkmark-circle',
    in_progress: 'time',
    pending: 'ellipse-outline',
  };
  const milestoneColors: Record<MilestoneStatus, string> = {
    completed: palette.mint,
    in_progress: palette.amber,
    pending: palette.textGhost,
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Contract</Text>
        <TouchableOpacity onPress={() => notReady('More options')} style={s.backBtn}>
          <Ionicons name="ellipsis-horizontal" size={18} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        {/* Status */}
        <View style={[s.statusBar, { backgroundColor: alpha(statusConfig[contract.status].color, 0.08), borderColor: alpha(statusConfig[contract.status].color, 0.2) }]}>
          <View style={[s.statusDot, { backgroundColor: statusConfig[contract.status].color }]} />
          <Text style={[s.statusLabel, { color: statusConfig[contract.status].color }]}>{statusConfig[contract.status].label}</Text>
          <Text style={s.statusId}>{contract.id}</Text>
        </View>

        {/* Overview */}
        <View style={s.card}>
          <Text style={s.contractTitle}>{contract.title}</Text>
          <View style={s.partiesRow}>
            <View style={s.party}>
              <Text style={s.partyLabel}>Brand</Text>
              <Text style={s.partyName}>{contract.parties.brand}</Text>
            </View>
            <Ionicons name="swap-horizontal" size={16} color={palette.textGhost} />
            <View style={[s.party, { alignItems: 'flex-end' }]}>
              <Text style={s.partyLabel}>Creator</Text>
              <Text style={s.partyName}>{contract.parties.creator}</Text>
            </View>
          </View>
          <View style={s.metaGrid}>
            <View style={s.metaItem}><Text style={s.metaLabel}>Created</Text><Text style={s.metaValue}>{contract.created}</Text></View>
            <View style={s.metaItem}><Text style={s.metaLabel}>Expires</Text><Text style={s.metaValue}>{contract.expires}</Text></View>
            <View style={s.metaItem}><Text style={s.metaLabel}>Value</Text><Text style={[s.metaValue, { color: palette.mint }]}>{contract.totalValue}</Text></View>
            <View style={s.metaItem}><Text style={s.metaLabel}>Campaign</Text><Text style={[s.metaValue, { color: palette.primary }]}>{contract.campaign}</Text></View>
          </View>
        </View>

        {/* Milestones */}
        <Text style={s.sectionTitle}>Payment Milestones</Text>
        <View style={s.card}>
          {contract.milestones.map((m, i) => (
            <View key={i} style={[s.milestoneRow, i > 0 && { marginTop: spacing.md }]}>
              <View style={s.milestoneTimeline}>
                <Ionicons name={milestoneIcons[m.status as MilestoneStatus]} size={18} color={milestoneColors[m.status as MilestoneStatus]} />
                {i < contract.milestones.length - 1 && <View style={[s.milestoneLine, { backgroundColor: m.status === 'completed' ? palette.mint : palette.border }]} />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.milestoneName}>{m.name}</Text>
                <Text style={s.milestoneDate}>{m.date}</Text>
              </View>
              <Text style={[s.milestoneAmount, { color: milestoneColors[m.status as MilestoneStatus] }]}>{m.amount}</Text>
            </View>
          ))}
        </View>

        {/* Clauses */}
        <Text style={s.sectionTitle}>Contract Clauses</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {contract.clauses.map((clause, i) => (
            <TouchableOpacity key={i} onPress={() => setExpandedClause(expandedClause === i ? null : i)} style={s.clauseCard} activeOpacity={0.7}>
              <View style={s.clauseHeader}>
                <View style={s.clauseNumber}><Text style={s.clauseNumberText}>{i + 1}</Text></View>
                <Text style={s.clauseTitle}>{clause.title}</Text>
                <Ionicons name={expandedClause === i ? 'chevron-up' : 'chevron-down'} size={16} color={palette.textDim} />
              </View>
              {expandedClause === i && (
                <Text style={s.clauseContent}>{clause.content}</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>

        {/* Signatures */}
        <Text style={s.sectionTitle}>Signatures</Text>
        <View style={s.card}>
          {[contract.signatures.brand, contract.signatures.creator].map((sig, i) => (
            <View key={i} style={[s.signatureRow, i > 0 && { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border }]}>
              <View style={[s.signatureIcon, { backgroundColor: sig.signed ? alpha(palette.mint, 0.1) : alpha(palette.amber, 0.1) }]}>
                <Ionicons name={sig.signed ? 'checkmark-circle' : 'time'} size={18} color={sig.signed ? palette.mint : palette.amber} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.signatureName}>{sig.name}</Text>
                <Text style={s.signatureDate}>{sig.signed ? `Signed on ${sig.date}` : 'Pending signature'}</Text>
              </View>
              {sig.signed && <Ionicons name="shield-checkmark" size={16} color={palette.mint} />}
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Bottom Actions */}
      <View style={s.bottomBar}>
        <TouchableOpacity onPress={() => notReady('Download', 'File export lands with the documents release.')} style={s.downloadBtn}>
          <Ionicons name="download-outline" size={16} color={palette.textDim} />
          <Text style={s.downloadBtnText}>PDF</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => notReady('Edit')} style={{ flex: 2, borderRadius: radius.lg, overflow: 'hidden' }}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.primaryBtnGrad}>
            <Ionicons name="create-outline" size={16} color="#fff" />
            <Text style={s.primaryBtnText}>Request Amendment</Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  statusBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusLabel: { fontSize: 12, fontWeight: '700' },
  statusId: { fontSize: 10, color: palette.textGhost, marginLeft: 'auto' },
  card: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.md },
  contractTitle: { fontSize: 16, fontWeight: '700', color: palette.text, lineHeight: 22 },
  partiesRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  party: {},
  partyLabel: { fontSize: 9, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', letterSpacing: 0.5 },
  partyName: { fontSize: 14, fontWeight: '700', color: palette.text, marginTop: 2 },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.lg, gap: spacing.md },
  metaItem: { width: '45%' },
  metaLabel: { fontSize: 9, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', letterSpacing: 0.5 },
  metaValue: { fontSize: 13, fontWeight: '600', color: palette.text, marginTop: 2 },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.md, marginBottom: spacing.sm },
  milestoneRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  milestoneTimeline: { alignItems: 'center', width: 20 },
  milestoneLine: { width: 2, height: 24, marginTop: 4 },
  milestoneName: { fontSize: 13, fontWeight: '600', color: palette.text },
  milestoneDate: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  milestoneAmount: { fontSize: 13, fontWeight: '700' },
  clauseCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  clauseHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  clauseNumber: { width: 24, height: 24, borderRadius: 12, backgroundColor: alpha(palette.primary, 0.12), alignItems: 'center', justifyContent: 'center' },
  clauseNumberText: { fontSize: 10, fontWeight: '800', color: palette.primary },
  clauseTitle: { flex: 1, fontSize: 13, fontWeight: '700', color: palette.text },
  clauseContent: { fontSize: 12, color: palette.textDim, lineHeight: 19, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  signatureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  signatureIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  signatureName: { fontSize: 14, fontWeight: '600', color: palette.text },
  signatureDate: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  bottomBar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.bg },
  downloadBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderRadius: radius.lg, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  downloadBtnText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  primaryBtnGrad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderRadius: radius.lg },
  primaryBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});
