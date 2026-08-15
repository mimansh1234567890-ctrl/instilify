import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

function ContactDetailScreenContent() {
  const router = useRouter();
  const [tab, setTab] = useState<'overview' | 'deals' | 'history'>('overview');

  const contact = {
    name: 'Ananya Reddy', role: 'Brand Manager', company: 'Nike India', email: 'ananya.reddy@nike.com',
    phone: '+91 98765 43210', avatar: 'A', rating: 4.8, totalDeals: 5, totalRevenue: '₹6.2L',
    tags: ['Premium', 'Fashion', 'Repeat Client', 'Fast Payer'],
    notes: 'Prefers short Reels (under 30s). Always provides detailed briefs. Quick response on WhatsApp. Payment within 3 days of invoice.',
    deals: [
      { name: 'Summer Fitness Challenge', value: '₹1.18L', status: 'active', date: 'Aug 2026' },
      { name: 'Spring Collection Launch', value: '₹85K', status: 'completed', date: 'May 2026' },
      { name: 'Nike Air Max Day', value: '₹60K', status: 'completed', date: 'Mar 2026' },
      { name: 'New Year Fitness', value: '₹45K', status: 'completed', date: 'Jan 2026' },
      { name: 'Diwali Sport Drop', value: '₹92K', status: 'completed', date: 'Nov 2025' },
    ],
    history: [
      { action: 'Contract signed', detail: 'Summer Fitness Challenge', time: '3d ago', icon: 'document-text', color: palette.mint },
      { action: 'Invoice paid', detail: 'INV-2026-0042 · ₹85,000', time: '2w ago', icon: 'cash', color: palette.mint },
      { action: 'Content approved', detail: 'Spring Collection Reel #2', time: '3w ago', icon: 'checkmark-circle', color: palette.primary },
      { action: 'Meeting scheduled', detail: 'Q3 Campaign Planning', time: '1m ago', icon: 'calendar', color: palette.amber },
      { action: 'First contact', detail: 'Via Instilify Campaign Marketplace', time: '9m ago', icon: 'person-add', color: palette.blue },
    ],
  };

  const statusColors: Record<string, string> = { active: palette.mint, completed: palette.textDim, pending: palette.amber };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Contact</Text>
        <TouchableOpacity onPress={() => notReady('Edit')} style={s.backBtn}><Ionicons name="create-outline" size={18} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Profile Card */}
        <View style={s.profileCard}>
          <View style={s.avatarLg}><Text style={s.avatarText}>{contact.avatar}</Text></View>
          <Text style={s.contactName}>{contact.name}</Text>
          <Text style={s.contactRole}>{contact.role} · {contact.company}</Text>
          <View style={s.ratingRow}>
            {[1,2,3,4,5].map(i => (<Ionicons key={i} name={i <= Math.floor(contact.rating) ? 'star' : 'star-half'} size={14} color={palette.amber} />))}
            <Text style={s.ratingText}>{contact.rating}</Text>
          </View>
          <View style={s.quickActions}>
            <TouchableOpacity onPress={() => notReady('Message')} style={s.quickAction}><Ionicons name="chatbubble" size={16} color={palette.primary} /><Text style={s.quickActionText}>Message</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => notReady('Call')} style={s.quickAction}><Ionicons name="call" size={16} color={palette.mint} /><Text style={s.quickActionText}>Call</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => notReady('Email')} style={s.quickAction}><Ionicons name="mail" size={16} color={palette.amber} /><Text style={s.quickActionText}>Email</Text></TouchableOpacity>
          </View>
        </View>

        {/* Stats */}
        <View style={s.statsRow}>
          <View style={s.statCard}><Text style={s.statValue}>{contact.totalDeals}</Text><Text style={s.statLabel}>Deals</Text></View>
          <View style={s.statCard}><Text style={[s.statValue, { color: palette.mint }]}>{contact.totalRevenue}</Text><Text style={s.statLabel}>Revenue</Text></View>
          <View style={s.statCard}><Text style={[s.statValue, { color: palette.amber }]}>{contact.rating}</Text><Text style={s.statLabel}>Rating</Text></View>
        </View>

        {/* Tags */}
        <View style={s.tagsRow}>
          {contact.tags.map((tag, i) => (<View key={i} style={s.tag}><Text style={s.tagText}>{tag}</Text></View>))}
        </View>

        {/* Tab Switcher */}
        <View style={s.tabRow}>
          {(['overview', 'deals', 'history'] as const).map(t => (
            <TouchableOpacity key={t} onPress={() => setTab(t)} style={[s.tabBtn, tab === t && s.tabBtnActive]}>
              <Text style={[s.tabText, tab === t && s.tabTextActive]}>{t.charAt(0).toUpperCase() + t.slice(1)}</Text>
            </TouchableOpacity>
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
            {contact.deals.map((deal, i) => (
              <View key={i} style={s.dealCard}>
                <View style={[s.dealDot, { backgroundColor: statusColors[deal.status] }]} />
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
            {contact.history.map((h, i) => (
              <View key={i} style={s.historyRow}>
                <View style={s.histTimeline}>
                  <View style={[s.histDot, { backgroundColor: h.color }]} />
                  {i < contact.history.length - 1 && <View style={s.histLine} />}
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
  contactRole: { fontSize: 12, color: palette.textDim, marginTop: 4 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: spacing.sm },
  ratingText: { fontSize: 12, fontWeight: '700', color: palette.amber, marginLeft: 4 },
  quickActions: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.lg },
  quickAction: { alignItems: 'center', gap: 4 },
  quickActionText: { fontSize: 9, color: palette.textDim, fontWeight: '600' },
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.md },
  statCard: { flex: 1, alignItems: 'center', paddingVertical: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  statValue: { fontSize: 18, fontWeight: '800', color: palette.text },
  statLabel: { fontSize: 9, color: palette.textDim, marginTop: 2, textTransform: 'uppercase' },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  tag: { backgroundColor: alpha(palette.primary, 0.08), paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  tagText: { fontSize: 10, color: palette.primary, fontWeight: '600' },
  tabRow: { flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: 3, borderWidth: 1, borderColor: palette.border },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: radius.md, alignItems: 'center' },
  tabBtnActive: { backgroundColor: alpha(palette.primary, 0.15) },
  tabText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  tabTextActive: { color: palette.primary },
  card: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  cardTitle: { fontSize: 14, fontWeight: '700', color: palette.text, marginBottom: spacing.md },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  infoText: { fontSize: 13, color: palette.text },
  notesBox: { padding: spacing.md, backgroundColor: palette.surfaceHigh, borderRadius: radius.md },
  notesLabel: { fontSize: 9, fontWeight: '700', color: palette.textGhost, textTransform: 'uppercase', marginBottom: 4 },
  notesText: { fontSize: 12, color: palette.textDim, lineHeight: 18 },
  dealCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  dealDot: { width: 8, height: 8, borderRadius: 4 },
  dealName: { fontSize: 13, fontWeight: '600', color: palette.text },
  dealDate: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  dealValue: { fontSize: 14, fontWeight: '700' },
  historyRow: { flexDirection: 'row', gap: spacing.md, minHeight: 56 },
  histTimeline: { alignItems: 'center', width: 14 },
  histDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  histLine: { width: 2, flex: 1, backgroundColor: palette.border, marginTop: 4 },
  histContent: { flex: 1, paddingBottom: spacing.md },
  histAction: { fontSize: 12, fontWeight: '700', color: palette.text },
  histDetail: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  histTime: { fontSize: 9, color: palette.textGhost, marginTop: 4 },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */
export default function ContactDetailScreen() {
  return (
    <FeatureGate feature="crmContacts">
      <ContactDetailScreenContent />
    </FeatureGate>
  );
}
