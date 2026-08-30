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
import { shortDate } from '@/lib/dates';
import Toast from 'react-native-toast-message';
import { useLocalSearchParams, useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { TextInput } from 'react-native';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

function ContactDetailScreenContent() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tab, setTab] = useState<'overview' | 'deals' | 'history'>('overview');
  const [contact, setContact] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(id === 'new');

  // Form state
  const [form, setForm] = useState({
    name: '', email: '', phone: '', company: '', title: '', stage: 'lead', notes: ''
  });
  const [saving, setSaving] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      if (!id || id === 'new') {
        setLoading(false);
        return;
      }
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getContactDetail(id);
          setContact(res);
          setForm({
            name: res.name || '',
            email: res.email || '',
            phone: res.phone || '',
            company: res.company || '',
            title: res.title || '',
            stage: res.stage || 'lead',
            notes: res.notes || '',
          });
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load contact', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [id])
  );

  const handleSave = async () => {
    if (!form.name.trim()) return Toast.show({ type: 'error', text1: 'Name is required' });
    try {
      setSaving(true);
      if (id === 'new') {
        const res = await api.createContact(form);
        Toast.show({ type: 'success', text1: 'Contact created' });
        router.replace({ pathname: '/contact-detail', params: { id: res.id } });
      } else {
        const res = await api.updateContact(id, form);
        setContact({ ...contact, ...res });
        setIsEditing(false);
        Toast.show({ type: 'success', text1: 'Contact updated' });
      }
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Failed to save', text2: e.message });
    } finally {
      setSaving(false);
    }
  };

  const statusColors: Record<string, string> = { active: palette.mint, won: palette.mint, lost: palette.danger, prospect: palette.amber };

  if (loading) return <SafeAreaView style={s.container}><View style={s.header}><PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale></View></SafeAreaView>;
  /**
   * Something to read, instead of nothing at all.
   *
   * This was `return null`, so both the case where no contact was named and
   * the case where one was named and could not be loaded rendered a blank
   * screen — no header, no message, no way back. A deleted contact, a link
   * from someone else's account, or simply opening the route directly all
   * produced an empty page. Every other detail screen in the app says what
   * happened and offers a way out; this one is now one of them.
   *
   * The two cases are told apart because the answers differ: nothing was
   * named, versus it was named and is not there any more.
   */
  if (!contact && id !== 'new') {
    return (
      <SafeAreaView style={s.container}>
        <View style={s.header}>
          <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={palette.text} />
          </PressableScale>
          <ScreenTitle style={s.headerTitle}>Contact</ScreenTitle>
          {/* The header is space-between and normally holds three things; with
              two the title lands hard against the right edge. */}
          <View style={s.backBtn} />
        </View>
        <View style={s.notFound}>
          <Ionicons name="person-outline" size={34} color={palette.textGhost} />
          <Text style={s.notFoundTitle}>
            {id ? 'This contact is no longer available' : 'No contact was named'}
          </Text>
          <Text style={s.notFoundText}>
            {id
              ? 'It may have been deleted, or it belongs to another account.'
              : 'Open a contact from your CRM list to see it here.'}
          </Text>
          <PressableScale onPress={() => router.back()} style={s.notFoundBtn}>
            <Text style={s.notFoundBtnText}>Go back</Text>
          </PressableScale>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>{id === 'new' ? 'New Contact' : isEditing ? 'Edit Contact' : 'Contact'}</ScreenTitle>
        {isEditing ? (
          <PressableScale onPress={handleSave} style={[s.backBtn, { backgroundColor: alpha(palette.primary, 0.15) }]} disabled={saving} accessibilityLabel="Save this contact">
            <Ionicons name="checkmark" size={18} color={palette.primary} />
          </PressableScale>
        ) : (
          <PressableScale onPress={() => setIsEditing(true)} style={s.backBtn} accessibilityLabel="Edit this contact">
            <Ionicons name="create-outline" size={18} color={palette.text} />
          </PressableScale>
        )}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {isEditing ? (
          <View style={s.formContainer}>
            <View style={s.inputGroup}>
              <Text style={s.inputLabel}>Name *</Text>
              <TextInput style={s.input} value={form.name} onChangeText={(t) => setForm({...form, name: t})} placeholder="John Doe" placeholderTextColor={palette.textGhost} />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.inputLabel}>Email</Text>
              <TextInput style={s.input} value={form.email} onChangeText={(t) => setForm({...form, email: t})} placeholder="john@example.com" autoCapitalize="none" keyboardType="email-address" placeholderTextColor={palette.textGhost} />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.inputLabel}>Phone</Text>
              <TextInput style={s.input} value={form.phone} onChangeText={(t) => setForm({...form, phone: t})} placeholder="+1 234 567 890" keyboardType="phone-pad" placeholderTextColor={palette.textGhost} />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.inputLabel}>Company</Text>
              <TextInput style={s.input} value={form.company} onChangeText={(t) => setForm({...form, company: t})} placeholder="Acme Corp" placeholderTextColor={palette.textGhost} />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.inputLabel}>Title</Text>
              <TextInput style={s.input} value={form.title} onChangeText={(t) => setForm({...form, title: t})} placeholder="Marketing Director" placeholderTextColor={palette.textGhost} />
            </View>
            <View style={s.inputGroup}>
              <Text style={s.inputLabel}>Stage</Text>
              <View style={s.stageSelector}>
                {['lead', 'contacted', 'negotiating', 'active'].map((st) => (
                  <PressableScale key={st} onPress={() => setForm({...form, stage: st})} style={[s.stageBtn, form.stage === st && s.stageBtnActive]}>
                    <Text style={[s.stageText, form.stage === st && s.stageTextActive]}>{st}</Text>
                  </PressableScale>
                ))}
              </View>
            </View>
            <View style={s.inputGroup}>
              <Text style={s.inputLabel}>Notes</Text>
              <TextInput style={[s.input, { height: 80, textAlignVertical: 'top' }]} value={form.notes} onChangeText={(t) => setForm({...form, notes: t})} multiline placeholder="Additional details..." placeholderTextColor={palette.textGhost} />
            </View>
          </View>
        ) : (
          <>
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
                ? shortDate(contact.lastContacted)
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
            {!contact.deals?.length ? (
               <Text style={s.emptyText}>No deals found</Text>
            ) : contact.deals?.map((deal: any, i: number) => (
              <View key={i} style={s.dealCard}>
                <View style={[s.dealDot, { backgroundColor: statusColors[deal.stage] || palette.primary }]} />
                <View style={{ flex: 1 }}>
                  <Text style={s.dealName}>{deal.title}</Text>
                  <Text style={s.dealDate}>{shortDate(deal.updatedAt || deal.createdAt)}</Text>
                </View>
                <Text style={[s.dealValue, { color: deal.stage === 'won' || deal.stage === 'active' ? palette.mint : palette.text }]}>${Number(deal.value)}</Text>
              </View>
            ))}
          </View>
        )}

        {tab === 'history' && (
          <View style={{ paddingHorizontal: spacing.lg }}>
            {!contact.activities?.length ? (
               <Text style={s.emptyText}>No recent activity</Text>
            ) : contact.activities?.map((a: any, i: number) => (
              <View key={i} style={s.historyRow}>
                <View style={s.histTimeline}>
                  <View style={[s.histDot, { backgroundColor: palette.primary }]} />
                  {i < (contact.activities?.length || 0) - 1 && <View style={s.histLine} />}
                </View>
                <View style={s.histContent}>
                  <Text style={s.histAction}>{a.title}</Text>
                  <Text style={s.histDetail}>{a.description || a.type}</Text>
                  <Text style={s.histTime}>{shortDate(a.createdAt)}</Text>
                </View>
              </View>
            ))}
          </View>
        )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  notFound: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  notFoundTitle: { fontSize: 17, fontWeight: '700', color: palette.text, textAlign: 'center' },
  notFoundText: { fontSize: 14, lineHeight: 20, color: palette.textDim, textAlign: 'center' },
  // 44pt, like every other way out of a dead end.
  notFoundBtn: {
    marginTop: spacing.md, minHeight: 44, paddingHorizontal: spacing.lg,
    justifyContent: 'center', borderRadius: radius.md,
    backgroundColor: alpha(palette.textFaint, 0.1),
  },
  notFoundBtnText: { fontSize: 15, fontWeight: '600', color: palette.text },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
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
  formContainer: { paddingHorizontal: spacing.lg, gap: spacing.md, paddingTop: spacing.md },
  inputGroup: { gap: spacing.xs },
  inputLabel: { fontSize: 12, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase' },
  input: { backgroundColor: palette.surfaceRaised, borderRadius: radius.md, padding: spacing.md, color: palette.text, fontSize: 14, borderWidth: 1, borderColor: palette.border },
  stageSelector: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stageBtn: { backgroundColor: palette.surfaceRaised, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.pill, borderWidth: 1, borderColor: palette.border },
  stageBtnActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  stageText: { fontSize: 12, fontWeight: '600', color: palette.textDim, textTransform: 'capitalize' },
  stageTextActive: { color: palette.primary },
  emptyText: { textAlign: 'center', color: palette.textGhost, marginTop: spacing.xl, fontSize: 13 },
});

export default function ContactDetailScreen() {
  return (
          <ContactDetailScreenContent />
  );
}
