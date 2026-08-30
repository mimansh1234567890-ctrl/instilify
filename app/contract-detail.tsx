import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { useLocalSearchParams } from 'expo-router';
import { api } from '@/lib/api';
import { fullDate } from '@/lib/dates';
import { useAuth } from '@/lib/auth';
import { useServerData } from '@/lib/useServerData';
import { fromMinor, money } from '@/lib/money';
import { showToast } from '@/components/Toast';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { ScreenTitle } from '@/components/ScreenTitle';

export default function ContractDetailScreen() {
  const router = useRouter();
  const [expandedClause, setExpandedClause] = useState<number | null>(0);

  const { id } = useLocalSearchParams();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  /**
   * The real contract.
   *
   * This screen invented one: nine legal clauses about Nike and Priya Sharma,
   * a GST breakdown, and two "signatures" marked with a verification shield.
   * That last part contradicted the server outright — `contracts.service.ts`
   * records *acceptance* and says in as many words that it is not a legally
   * binding electronic signature, because making it one would need identity
   * verification, tamper-evident storage and IT Act compliance that do not
   * exist. A screen showing a verified signature over that is the one lie in
   * this app somebody could take to a lawyer.
   */
  const { data: remote, reload } = useServerData(
    () => api.getContract(String(id)) as Promise<any>,
    null as any,
  );

  /**
   * What has happened to this contract.
   *
   * The server writes an audit row inside the same transaction as every state
   * change — who acted, when, from which address — precisely so a party can
   * answer "when did they accept this" without taking anyone's word for it.
   * Nothing displayed it, which made the trail useless to the people it was
   * written for.
   */
  const { data: history } = useServerData(
    () => api.getContractHistory(String(id)) as Promise<any[]>,
    [] as any[],
  );

  const actionLabels: Record<string, string> = {
    'contract.created': 'Drafted',
    'contract.updated': 'Edited',
    'contract.sent': 'Sent for acceptance',
    'contract.accepted': 'Accepted',
  };

  const isBrand = remote?.brandId === user?.id;
  const myAcceptance = isBrand ? remote?.brandSignedAt : remote?.creatorSignedAt;
  const theirAcceptance = isBrand ? remote?.creatorSignedAt : remote?.brandSignedAt;

  const day = (d?: string | null) => (d ? fullDate(d) : null);

  const contract = {
    id: remote?.id ?? '',
    status: (remote?.status ?? 'DRAFT') as string,
    title: remote?.title ?? '',
    parties: {
      brand: remote?.brand?.name ?? 'Brand',
      creator: remote?.creator?.name ?? 'Creator',
    },
    created: day(remote?.createdAt) ?? '—',
    expires: day(remote?.endDate) ?? 'No end date',
    campaign: remote?.campaign?.title ?? '—',
    totalValue: money(fromMinor(Number(remote?.totalAmount ?? 0))),
    /** The agreement text as written. There are no canned clauses. */
    content: remote?.content ?? '',
  };

  /** Records that this party accepts the contract as written. */
  const accept = async () => {
    setBusy(true);
    try {
      await api.acceptContract(String(id));
      showToast('success', 'Acceptance recorded', 'Your acceptance has been logged with a timestamp.');
      reload();
    } catch (err) {
      showToast('error', 'Could not record', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  /** A brand sends its draft out for the creator to accept. */
  const send = async () => {
    setBusy(true);
    try {
      await api.sendContract(String(id));
      showToast('success', 'Sent', 'The creator can now accept it.');
      reload();
    } catch (err) {
      showToast('error', 'Could not send', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const statusConfig: Record<string, { color: string; label: string }> = {
    DRAFT: { color: palette.textDim, label: 'Draft' },
    PENDING_SIGNATURE: { color: palette.amber, label: 'Awaiting acceptance' },
    SIGNED: { color: palette.blue, label: 'Accepted by both' },
    ACTIVE: { color: palette.mint, label: 'Active' },
    COMPLETED: { color: palette.primary, label: 'Completed' },
    TERMINATED: { color: palette.danger, label: 'Terminated' },
    DISPUTED: { color: palette.danger, label: 'Disputed' },
  };
  const statusCfg = statusConfig[contract.status] ?? statusConfig.DRAFT;

  const downloadPdf = async () => {
    try {
      setBusy(true);
      const html = `
        <html>
          <head>
            <style>
              body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; padding: 40px; color: #333; }
              h1 { color: #000; font-size: 24px; border-bottom: 2px solid #333; padding-bottom: 10px; }
              h2 { font-size: 18px; margin-top: 30px; }
              p { line-height: 1.6; font-size: 14px; }
              .meta { margin-top: 20px; display: flex; flex-wrap: wrap; }
              .meta-item { width: 50%; margin-bottom: 10px; }
              .label { font-weight: bold; font-size: 12px; color: #666; text-transform: uppercase; }
              .value { font-size: 14px; margin-top: 4px; }
              .content { margin-top: 40px; padding: 20px; background: #f9f9f9; border: 1px solid #eee; }
              .signatures { margin-top: 40px; }
              .sig-block { margin-top: 20px; }
            </style>
          </head>
          <body>
            <h1>${contract.title}</h1>
            <div class="meta">
              <div class="meta-item"><div class="label">Brand</div><div class="value">${contract.parties.brand}</div></div>
              <div class="meta-item"><div class="label">Creator</div><div class="value">${contract.parties.creator}</div></div>
              <div class="meta-item"><div class="label">Created</div><div class="value">${contract.created}</div></div>
              <div class="meta-item"><div class="label">Expires</div><div class="value">${contract.expires}</div></div>
              <div class="meta-item"><div class="label">Value</div><div class="value">${contract.totalValue}</div></div>
              <div class="meta-item"><div class="label">Campaign</div><div class="value">${contract.campaign}</div></div>
            </div>
            
            <h2>Agreement Terms</h2>
            <div class="content">
              <p>${contract.content ? contract.content.replace(/\n/g, '<br/>') : 'No terms recorded.'}</p>
            </div>
            
            <div class="signatures">
              <h2>Acceptance Records</h2>
              <div class="sig-block">
                <strong>${contract.parties.brand}</strong><br/>
                ${remote?.brandSignedAt ? `Accepted electronically on ${day(remote.brandSignedAt)}` : 'Pending acceptance'}
              </div>
              <div class="sig-block">
                <strong>${contract.parties.creator}</strong><br/>
                ${remote?.creatorSignedAt ? `Accepted electronically on ${day(remote.creatorSignedAt)}` : 'Pending acceptance'}
              </div>
              <p style="margin-top: 30px; font-size: 10px; color: #999;">
                This document is generated by Instilify. It records that a signed-in party pressed accept, with a time and an address. It is not an electronic signature under the IT Act and is not offered as one.
              </p>
            </div>
          </body>
        </html>
      `;
      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf' });
    } catch (e) {
      showToast('error', 'Error', 'Failed to generate PDF');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Contract</ScreenTitle>
        <PressableScale onPress={downloadPdf} style={s.backBtn} accessibilityLabel="Download as PDF">
          <Ionicons name="ellipsis-horizontal" size={18} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        {/* Status */}
        <View style={[s.statusBar, { backgroundColor: alpha(statusCfg.color, 0.08), borderColor: alpha(statusCfg.color, 0.2) }]}>
          <View style={[s.statusDot, { backgroundColor: statusCfg.color }]} />
          <Text style={[s.statusLabel, { color: statusCfg.color }]}>{statusCfg.label}</Text>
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

        {/* The agreement itself. There is no canned clause list: the
            contract's text is whatever the brand wrote, and the previous nine
            clauses about exclusivity, arbitration and GST were the same
            invented ones for every contract in the app. */}
        <Text style={s.sectionTitle}>Agreement</Text>
        <View style={s.card}>
          <Text style={s.clauseContent}>{contract.content || 'No terms recorded.'}</Text>
        </View>

        {/* Acceptance, not signature.
            This showed two names under a "Signatures" heading with a
            shield-checkmark beside each. The server is explicit that it
            records who pressed accept, when, and from where — and that this
            is not a legally binding electronic signature. The screen has to
            say the same thing, or the product claims something it cannot do. */}
        <Text style={s.sectionTitle}>Acceptance</Text>
        <View style={s.card}>
          {[
            { who: contract.parties.brand, at: remote?.brandSignedAt },
            { who: contract.parties.creator, at: remote?.creatorSignedAt },
          ].map((row, i) => (
            <View key={i} style={[s.signatureRow, i > 0 && { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border }]}>
              <View style={[s.signatureIcon, { backgroundColor: row.at ? alpha(palette.mint, 0.1) : alpha(palette.amber, 0.1) }]}>
                <Ionicons name={row.at ? 'checkmark-circle' : 'time'} size={18} color={row.at ? palette.mint : palette.amber} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.signatureName}>{row.who}</Text>
                <Text style={s.signatureDate}>
                  {row.at ? `Accepted on ${day(row.at)}` : 'Has not accepted yet'}
                </Text>
              </View>
            </View>
          ))}
          <Text style={s.acceptanceNote}>
            This records that a signed-in party pressed accept, with a time and
            an address. It is not an electronic signature and is not offered as
            one.
          </Text>
        </View>

        <Text style={s.sectionTitle}>History</Text>
        <View style={s.card}>
          {(history ?? []).length === 0 && (
            <Text style={s.signatureDate}>Nothing recorded yet.</Text>
          )}
          {(history ?? []).map((h: any, i: number) => (
            <View key={h.id ?? i} style={[s.signatureRow, i > 0 && { marginTop: spacing.md }]}>
              <View style={[s.signatureIcon, { backgroundColor: alpha(palette.primary, 0.1) }]}>
                <Ionicons name="ellipse" size={8} color={palette.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.signatureName}>
                  {actionLabels[h.action] ?? h.action}
                  {h.user?.name ? ` · ${h.user.name}` : ''}
                </Text>
                <Text style={s.signatureDate}>{day(h.createdAt)}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Bottom Actions */}
      <View style={s.bottomBar}>
        <PressableScale onPress={downloadPdf} disabled={busy} style={s.downloadBtn}>
          {busy ? <Ionicons name="hourglass-outline" size={16} color={palette.textDim} /> : <Ionicons name="download-outline" size={16} color={palette.textDim} />}
          <Text style={s.downloadBtnText}>PDF</Text>
        </PressableScale>
        {/* The two things a party can actually do. "Request Amendment" was
            a `notReady` stub; the real state machine is send → accept. */}
        {isBrand && contract.status === 'DRAFT' && (
          <PressableScale onPress={send} disabled={busy} style={{ flex: 2, borderRadius: radius.lg, overflow: 'hidden' }} accessibilityLabel="Send this contract">
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.primaryBtnGrad}>
              <Ionicons name="paper-plane-outline" size={16} color={palette.onPrimary} />
              <Text style={s.primaryBtnText}>{busy ? 'Sending…' : 'Send for acceptance'}</Text>
            </LinearGradient>
          </PressableScale>
        )}
        {contract.status === 'PENDING_SIGNATURE' && !myAcceptance && (
          <PressableScale onPress={accept} disabled={busy} style={{ flex: 2, borderRadius: radius.lg, overflow: 'hidden' }} accessibilityLabel="Accept this contract">
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.primaryBtnGrad}>
              <Ionicons name="checkmark-outline" size={16} color={palette.onPrimary} />
              <Text style={s.primaryBtnText}>{busy ? 'Recording…' : 'Accept as written'}</Text>
            </LinearGradient>
          </PressableScale>
        )}
        {contract.status === 'PENDING_SIGNATURE' && myAcceptance && !theirAcceptance && (
          <View style={{ flex: 2, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={s.signatureDate}>Waiting for the other party</Text>
          </View>
        )}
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
  clauseCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  clauseHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  clauseNumber: { width: 24, height: 24, borderRadius: 12, backgroundColor: alpha(palette.primary, 0.12), alignItems: 'center', justifyContent: 'center' },
  clauseNumberText: { fontSize: 10, fontWeight: '800', color: palette.primary },
  clauseTitle: { flex: 1, fontSize: 13, fontWeight: '700', color: palette.text },
  clauseContent: { fontSize: 12, color: palette.textDim, lineHeight: 19, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: palette.border },
  signatureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  signatureIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  acceptanceNote: { fontSize: 11, color: palette.textDim, marginTop: spacing.md, lineHeight: 16 },
  signatureName: { fontSize: 14, fontWeight: '600', color: palette.text },
  signatureDate: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  bottomBar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.bg },
  downloadBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderRadius: radius.lg, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  downloadBtnText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  primaryBtnGrad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderRadius: radius.lg },
  primaryBtnText: { fontSize: 14, fontWeight: '700', color: palette.onPrimary },
});
