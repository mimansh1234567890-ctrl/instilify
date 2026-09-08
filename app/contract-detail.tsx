import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Rule, Sheet } from '@/components/Sheet';
import { PressableScale } from '@/components/motion';
import { alpha, figure, gradients, identity, onPaper, palette, radius, spacing } from '@/constants/theme';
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

  /*
    The same seven states on paper — weight, not tint, and the seal spent once.

    Terminated and disputed are the only two that mean something went wrong
    with an agreement two people made; everything else is the agreement working.
    Colouring "Active" mint every day is how a party learns to stop reading
    this bar.
  */
  const paperStatus: Record<string, { tone: string; heavy: boolean }> = {
    DRAFT: { tone: onPaper.faint, heavy: false },
    PENDING_SIGNATURE: { tone: onPaper.primary, heavy: true },
    SIGNED: { tone: onPaper.secondary, heavy: false },
    ACTIVE: { tone: onPaper.secondary, heavy: false },
    COMPLETED: { tone: onPaper.faint, heavy: false },
    TERMINATED: { tone: identity.seal, heavy: true },
    DISPUTED: { tone: identity.seal, heavy: true },
  };
  const ps = paperStatus[contract.status] ?? paperStatus.DRAFT;

  /** Both parties have accepted — the document is executed, so it is stamped. */
  const executed = !!remote?.brandSignedAt && !!remote?.creatorSignedAt;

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
        {/*
          A contract is ONE SHEET — the same correction the invoice needed.

          It arrived as four cards: overview, agreement, acceptance, history.
          But an agreement whose terms sit on a different piece of paper from
          the names of the people bound by them is not a document, it is a
          filing error. Rules divide the sections now.
        */}
        <Sheet lifted style={s.doc}>
          {/*
            EXECUTED is stamped only when BOTH parties have accepted. Not
            "signed" — the server is explicit that it records who pressed
            accept, with a time and an address, and that this is not an
            electronic signature. The stamp says what is true: this document is
            executed between the two parties. The note further down says what
            that does and does not mean, in full.
          */}
          {executed && (
            <View style={s.stamp} pointerEvents="none">
              <Text style={s.stampText}>EXECUTED</Text>
            </View>
          )}

          <Text style={s.docId}>{contract.id}</Text>
          <Text style={s.contractTitle}>{contract.title}</Text>
          <Text style={[s.statusLine, { color: ps.tone, fontWeight: ps.heavy ? '800' : '600' }]}>
            {statusCfg.label.toUpperCase()}
          </Text>

          <Rule strong style={s.gap} />

          <View style={s.partiesRow}>
            <View style={s.party}>
              <Text style={s.partyLabel}>BRAND</Text>
              <Text style={s.partyName}>{contract.parties.brand}</Text>
            </View>
            <Ionicons name="swap-horizontal" size={16} color={onPaper.faint} />
            <View style={[s.party, { alignItems: 'flex-end' }]}>
              <Text style={s.partyLabel}>CREATOR</Text>
              <Text style={s.partyName}>{contract.parties.creator}</Text>
            </View>
          </View>

          <View style={s.metaGrid}>
            <View style={s.metaItem}><Text style={s.metaLabel}>CREATED</Text><Text style={s.metaValue}>{contract.created}</Text></View>
            <View style={s.metaItem}><Text style={s.metaLabel}>EXPIRES</Text><Text style={s.metaValue}>{contract.expires}</Text></View>
            {/* Ink, not mint. The value of a contract is a term of it, not
                good news — and on a terminated one it is the opposite. */}
            <View style={s.metaItem}><Text style={s.metaLabel}>VALUE</Text><Text style={[s.metaValue, figure]}>{contract.totalValue}</Text></View>
            <View style={s.metaItem}><Text style={s.metaLabel}>CAMPAIGN</Text><Text style={s.metaValue}>{contract.campaign}</Text></View>
          </View>

          <Rule strong style={s.gap} />

          {/* The agreement itself. There is no canned clause list: the
              contract's text is whatever the brand wrote, and the previous nine
              clauses about exclusivity, arbitration and GST were the same
              invented ones for every contract in the app. */}
          <Text style={s.label}>AGREEMENT</Text>
          <Text style={s.clauseContent}>{contract.content || 'No terms recorded.'}</Text>

          <Rule strong style={s.gap} />

          {/* Acceptance, not signature.
              This showed two names under a "Signatures" heading with a
              shield-checkmark beside each. The server is explicit that it
              records who pressed accept, when, and from where — and that this
              is not a legally binding electronic signature. The screen has to
              say the same thing, or the product claims something it cannot do. */}
          <Text style={s.label}>ACCEPTANCE</Text>
          {[
            { who: contract.parties.brand, at: remote?.brandSignedAt },
            { who: contract.parties.creator, at: remote?.creatorSignedAt },
          ].map((row, i) => (
            <View key={i}>
              {i > 0 && <Rule style={s.rowRule} />}
              <View style={s.signatureRow}>
                {/* The tinted puck is gone. Accepted is full ink, waiting
                    recedes — so "who have we not heard from" is answerable at a
                    glance, which is the only question this block is asked. */}
                <Ionicons
                  name={row.at ? 'checkmark-circle' : 'time-outline'}
                  size={17}
                  color={row.at ? onPaper.primary : onPaper.faint}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[s.signatureName, !row.at && { color: onPaper.secondary }]}>{row.who}</Text>
                  <Text style={s.signatureDate}>
                    {row.at ? `Accepted on ${day(row.at)}` : 'Has not accepted yet'}
                  </Text>
                </View>
              </View>
            </View>
          ))}
          <Text style={s.acceptanceNote}>
            This records that a signed-in party pressed accept, with a time and
            an address. It is not an electronic signature and is not offered as
            one.
          </Text>

          <Rule strong style={s.gap} />

          <Text style={s.label}>HISTORY</Text>
          {(history ?? []).length === 0 && (
            <Text style={s.signatureDate}>Nothing recorded yet.</Text>
          )}
          {(history ?? []).map((h: any, i: number) => (
            <View key={h.id ?? i} style={[s.signatureRow, i > 0 && { marginTop: spacing.md }]}>
              <View style={s.historyDot} />
              <View style={{ flex: 1 }}>
                <Text style={s.signatureName}>
                  {actionLabels[h.action] ?? h.action}
                  {h.user?.name ? ` · ${h.user.name}` : ''}
                </Text>
                <Text style={s.signatureDate}>{day(h.createdAt)}</Text>
              </View>
            </View>
          ))}
        </Sheet>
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
  doc: { marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.xl, overflow: 'hidden' },
  gap: { marginVertical: spacing.lg },
  rowRule: { marginVertical: spacing.md },

  stamp: {
    position: 'absolute',
    right: -10,
    top: 52,
    transform: [{ rotate: '-12deg' }],
    borderWidth: 2.5,
    borderColor: alpha(identity.seal, 0.5),
    borderRadius: 4,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  stampText: { fontSize: 16, fontWeight: '900', letterSpacing: 1.8, color: alpha(identity.seal, 0.58) },

  docId: { fontSize: 10.5, fontWeight: '700', letterSpacing: 1.1, color: onPaper.faint, marginBottom: 6 },
  contractTitle: { fontSize: 17, fontWeight: '700', color: onPaper.primary, lineHeight: 23, maxWidth: '78%' },
  statusLine: { fontSize: 9.5, letterSpacing: 1.1, marginTop: 8 },

  label: { fontSize: 9, fontWeight: '800', color: onPaper.faint, letterSpacing: 1.3, marginBottom: 9 },

  partiesRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  party: { flex: 1 },
  partyLabel: { fontSize: 8.5, fontWeight: '800', color: onPaper.faint, letterSpacing: 1.1 },
  partyName: { fontSize: 14, fontWeight: '700', color: onPaper.primary, marginTop: 3 },

  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.lg, gap: spacing.md },
  metaItem: { width: '45%' },
  metaLabel: { fontSize: 8.5, fontWeight: '800', color: onPaper.faint, letterSpacing: 1.1 },
  metaValue: { fontSize: 13, fontWeight: '600', color: onPaper.primary, marginTop: 3 },

  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.md, marginBottom: spacing.sm },
  // The terms themselves get the longest measure and the most air on the page,
  // because they are the only part of this document anyone is bound by.
  clauseContent: { fontSize: 13, color: onPaper.primary, lineHeight: 21 },

  signatureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  historyDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: onPaper.faint, marginLeft: 6, marginRight: 5 },
  acceptanceNote: { fontSize: 11.5, color: onPaper.secondary, marginTop: spacing.md, lineHeight: 17 },
  signatureName: { fontSize: 14, fontWeight: '600', color: onPaper.primary },
  signatureDate: { fontSize: 11, color: onPaper.faint, marginTop: 3 },

  bottomBar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.bg },
  downloadBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderRadius: radius.lg, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  downloadBtnText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  primaryBtnGrad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderRadius: radius.lg },
  primaryBtnText: { fontSize: 14, fontWeight: '700', color: palette.onPrimary },
});
