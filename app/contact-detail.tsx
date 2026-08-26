import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { Linking } from 'react-native';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useLocalSearchParams, useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';

const { width } = Dimensions.get('window');

function ContactDetailScreenContent() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tab, setTab] = useState<'overview' | 'deals' | 'history'>('overview');
  const [contact, setContact] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      if (!id) return;
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getContactDetail(id);
          setContact(res);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load contact', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [id])
  );

  const statusColors: Record<string, string> = { active: palette.mint, completed: palette.textDim, pending: palette.amber };

  if (!contact) return null;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <Text style={s.headerTitle}>Contact</Text>
        <PressableScale onPress={() => showToast('info', 'Contact', 'Contact editing coming in the next update.')} style={s.backBtn}><Ionicons name="create-outline" size={18} color={palette.text} /></PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Profile Card */}
        <View style={s.profileCard}>
          {/**
            * `/crm/contacts/:id` returns name, email, phone, company, title,
            * stage, tags, notes and lastContacted. It has never returned
            * `avatar`, `role`, `rating`, `totalDeals` or `totalRevenue`.
            *
            * The avatar rendered as a bare disc, the line under the name
            * opened with a stray "·" where the missing role would have been,
            * and the star row — driven by `Math.floor(undefined)` — drew four
            * and a half amber stars for a contact nobody has ever rated. A CRM
            * contact is someone's phone number, not a reviewed party.
            */}
          <View style={s.avatarLg}>
            <Text style={s.avatarText}>
              {(contact.name ?? '?').trim().split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase()}
            </Text>
          </View>
          <Text style={s.contactName}>{contact.name}</Text>
          {!!(contact.title || contact.company) && (
            <Text style={s.contactRole}>
              {[contact.title, contact.company].filter(Boolean).join(' · ')}
            </Text>
          )}
          <View style={s.quickActions}>
            {/* Message was an in-app chat with someone who is not a user here. Call
                and email are a phone number and an address the OS can take. */}
            {!!contact.phone && (
              <PressableScale onPress={() => Linking.openURL(`tel:${contact.phone}`)} style={s.quickAction}>
                <Ionicons name="call" size={16} color={palette.brand} /><Text style={s.quickActionText}>Call</Text>
              </PressableScale>
            )}
            {!!contact.email && (
              <PressableScale onPress={() => Linking.openURL(`mailto:${contact.email}`)} style={s.quickAction}>
                <Ionicons name="mail" size={16} color={palette.brand} /><Text style={s.quickActionText}>Email</Text>
              </PressableScale>
            )}
          </View>
        </View>

        {/* Stats */}
        {/* Three tiles labelled DEALS, REVENUE and RATING over three empty
            values, because none of those fields exist. What a contact does
            carry is where it came from, what stage it is at, and when it was
            last spoken to. */}
        <View style={s.statsRow}>
          <View style={s.statCard}>
            <Text style={s.statValue}>{contact.stage ?? 'LEAD'}</Text>
            <Text style={s.statLabel}>Stage</Text>
          </View>
          <View style={s.statCard}>
            <Text style={[s.statValue, { color: palette.textMuted }]}>{contact.source ?? 'manual'}</Text>
            <Text style={s.statLabel}>Source</Text>
          </View>
          <View style={s.statCard}>
            <Text style={[s.statValue, { color: palette.textMuted }]}>
              {contact.lastContacted
                ? new Date(contact.lastContacted).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                : 'Never'}
            </Text>
            <Text style={s.statLabel}>Last contact</Text>
          </View>
        </View>

        {/* Tags */}
        <View style={s.tagsRow}>
          {contact.tags?.map((tag: string, i: number) => (<View key={i} style={s.tag}><Text style={s.tagText}>{tag}</Text></View>))}
        </View>

        {/* Tab Switcher */}
        <View style={s.tabRow}>
          {(['overview', 'deals', 'history'] as const).map(t => (
            <PressableScale key={t} onPress={() => setTab(t)} style={[s.tabBtn, tab === t && s.tabBtnActive]}>
              <Text style={[s.tabText, tab === t && s.tabTextActive]}>{t.charAt(0).toUpperCase() + t.slice(1)}</Text>
            </PressableScale>
          ))}
        </View>

        {tab === 'overview' && (
          <View style={s.card}>
            <Text style={s.cardTitle}>Contact Info</Text>
            <View style={s.infoRow}><Ionicons name="mail-outline" size={14} color={palette.textDim} /><Text style={s.infoText}>{contact.email}</Text></View>
            <View style={s.infoRow}><Ionicons name="call-outline" size={14} color={palette.textDim} /><Text style={s.infoText}>{contact.phone}</Text></View>
            <View style={s.infoRow}><Ionicons name="business-outline" size={14} color={palette.textDim} /><Text style={s.infoText}>{contact.company}</Text></View>
            <View style={[s.notesBox, { marginTop: spacing.lg }]}>
              <Text style={s.notesLabel}>Notes</Text>
              <Text style={s.notesText}>{contact.notes}</Text>
            </View>
          </View>
        )}

        {tab === 'deals' && (
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
            {contact.deals?.map((deal: any, i: number) => (
              <View key={i} style={s.dealCard}>
                <View style={[s.dealDot, { backgroundColor: statusColors[deal.status] || palette.primary }]} />
                <View style={{ flex: 1 }}>
                  <Text style={s.dealName}>{deal.name}</Text>
                  <Text style={s.dealDate}>{deal.date}</Text>
                </View>
                <Text style={[s.dealValue, { color: deal.status === 'active' ? palette.mint : palette.text }]}>{deal.value}</Text>
              </View>
            ))}
          </View>
        )}

        {tab === 'history' && (
          <View style={{ paddingHorizontal: spacing.lg }}>
            {contact.history?.map((h: any, i: number) => (
              <View key={i} style={s.historyRow}>
                <View style={s.histTimeline}>
                  <View style={[s.histDot, { backgroundColor: h.color || palette.primary }]} />
                  {i < (contact.history?.length || 0) - 1 && <View style={s.histLine} />}
                </View>
                <View style={s.histContent}>
                  <Text style={s.histAction}>{h.action}</Text>
                  <Text style={s.histDetail}>{h.detail}</Text>
                  <Text style={s.histTime}>{h.time}</Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  profileCard: { alignItems: 'center', paddingVertical: spacing.xl, marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border, marginBottom: spacing.md },
  avatarLg: { width: 72, height: 72, borderRadius: 36, backgroundColor: alpha(palette.primary, 0.15), alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  avatarText: { fontSize: 28, fontWeight: '800', color: palette.primary },
  contactName: { fontSize: 20, fontWeight: '800', color: palette.text },
  contactRole: { fontSize: 12, color: palette.textDim, marginTop: spacing.xs },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: spacing.sm },
  ratingText: { fontSize: 12, fontWeight: '700', color: palette.amber, marginLeft: spacing.xs },
  quickActions: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.lg },
  quickAction: { alignItems: 'center', gap: spacing.xs },
  quickActionText: { fontSize: 9, color: palette.textDim, fontWeight: '600' },
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.md },
  statCard: { flex: 1, alignItems: 'center', paddingVertical: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  statValue: { fontSize: 18, fontWeight: '800', color: palette.text },
  statLabel: { fontSize: 9, color: palette.textDim, marginTop: 2, textTransform: 'uppercase' },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  tag: { backgroundColor: alpha(palette.primary, 0.08), paddingHorizontal: 10, paddingVertical: spacing.xs, borderRadius: radius.pill },
  tagText: { fontSize: 10, color: palette.primary, fontWeight: '600' },
  tabRow: { flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: 3, borderWidth: 1, borderColor: palette.border },
  tabBtn: { flex: 1, paddingVertical: spacing.sm, borderRadius: radius.md, alignItems: 'center' },
  tabBtnActive: { backgroundColor: alpha(palette.primary, 0.15) },
  tabText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  tabTextActive: { color: palette.primary },
  card: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  cardTitle: { fontSize: 14, fontWeight: '700', color: palette.text, marginBottom: spacing.md },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  infoText: { fontSize: 13, color: palette.text },
  notesBox: { padding: spacing.md, backgroundColor: palette.surfaceHigh, borderRadius: radius.md },
  notesLabel: { fontSize: 9, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', marginBottom: spacing.xs },
  notesText: { fontSize: 12, color: palette.textDim, lineHeight: 18 },
  dealCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  dealDot: { width: 8, height: 8, borderRadius: 4 },
  dealName: { fontSize: 13, fontWeight: '600', color: palette.text },
  dealDate: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  dealValue: { fontSize: 14, fontWeight: '700' },
  historyRow: { flexDirection: 'row', gap: spacing.md, minHeight: 56 },
  histTimeline: { alignItems: 'center', width: 14 },
  histDot: { width: 10, height: 10, borderRadius: 5, marginTop: spacing.xs },
  histLine: { width: 2, flex: 1, backgroundColor: palette.border, marginTop: spacing.xs },
  histContent: { flex: 1, paddingBottom: spacing.md },
  histAction: { fontSize: 12, fontWeight: '700', color: palette.text },
  histDetail: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  histTime: { fontSize: 9, color: palette.textGhost, marginTop: spacing.xs },
});

export default function ContactDetailScreen() {
  return (
          <ContactDetailScreenContent />
  );
}
