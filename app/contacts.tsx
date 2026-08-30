import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { isInProgress, stageColor, stageLabel } from '@/lib/crmStage';
import { Linking } from 'react-native';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { EmptyState } from '@/components/EmptyState';
import { LoadFailed } from '@/components/LoadFailed';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

/**
 * What `/crm/contacts` returns.
 *
 * The previous shape claimed `role`, `avatar`, `deals` and `value`; the
 * endpoint has none of them, and the two numeric ones were being run through
 * `.replace()` and `parseFloat`, which threw the moment a contact existed.
 * Everything here is nullable because the DTO makes all of it optional except
 * the name.
 */
type BrandContact = {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  title?: string | null;
  stage?: string | null;
  tags?: string[];
  notes?: string | null;
  lastContacted?: string | null;
  createdAt?: string | null;
};

function ContactsScreenContent() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'name'>('recent');
  const [contacts, setContacts] = useState<BrandContact[]>([]);
  const [loading, setLoading] = useState(true);
  /* A failed request and an empty account are different answers, and a
     toast that disappears in four seconds is not a way to tell them
     apart — see components/LoadFailed.tsx. */
  const [failed, setFailed] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      setLoading(true);
      setFailed(false);
      const res = await api.getContacts();
      setContacts(res.contacts || []);
    } catch (e: any) {
      setFailed(true);
      Toast.show({ type: 'error', text1: 'Failed to load contacts', text2: e.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      load();
    }, [load])
  );

  /**
   * `/crm/contacts` returns name, email, phone, company, title, stage, tags,
   * notes and lastContacted. It has never returned `value` or `deals`.
   *
   * This sorted on `b.value.replace(...)` and summed
   * `parseFloat(c.value.replace(...))`, so the screen threw on the first
   * contact anyone created. A sweep of every route missed it because an empty
   * list never runs a reducer — creating one real record is what found it.
   */
  const q = search.trim().toLowerCase();
  const filtered = contacts.filter((c: any) =>
    !q ||
    (c.name ?? '').toLowerCase().includes(q) ||
    (c.company ?? '').toLowerCase().includes(q) ||
    (c.email ?? '').toLowerCase().includes(q)
  );

  /**
   * "Recently contacted" now means recently contacted.
   *
   * This fell back to `createdAt` when `lastContacted` was null, so a contact
   * added today and never spoken to sorted above one contacted last week —
   * three rows reading "Not yet" sat above a row reading "25 Aug" under a chip
   * that says the opposite. Never-contacted rows go last, and among themselves
   * keep the newest first, which is the only ordering they have.
   */
  const sorted = [...filtered].sort((a: any, b: any) => {
    if (sortBy === 'name') return (a.name ?? '').localeCompare(b.name ?? '');
    const at = a.lastContacted ? new Date(a.lastContacted).getTime() : null;
    const bt = b.lastContacted ? new Date(b.lastContacted).getTime() : null;
    if (at == null && bt == null) {
      return new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime();
    }
    if (at == null) return 1;
    if (bt == null) return -1;
    return bt - at;
  });

  const initialsOf = (n?: string) =>
    (n ?? '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

  const when = (iso?: string | null) =>
    iso ? shortDate(iso) : 'Not yet';

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale hitSlop={4} onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle}>Contacts</ScreenTitle>
        <PressableScale hitSlop={4} style={s.backBtn} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push({ pathname: '/contact-detail', params: { id: 'new' } }); }} accessibilityLabel="Add a contact">
          <Ionicons name="add" size={22} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Hidden on failure: "0 Total · 0 In progress · 0 Never contacted"
            over a request that never answered reads as an empty account. */}
        {!failed && (
        <View style={s.summaryRow}>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.primary }]}>{contacts.length}</Text>
            <Text style={s.summaryLabel}>Total</Text>
          </View>
          {/* "Total Value" and "Deals" summed fields the endpoint does not
              send. These count what a contact actually carries. */}
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.mint }]}>
              {/* `stage !== 'LEAD' && stage !== 'LOST'` only excluded the
                  uppercase spellings, and this column is free text holding
                  both cases — so a contact stored as lowercase "lead", or as
                  "churned", was counted as an active deal. */}
              {contacts.filter((c: any) => isInProgress(c.stage)).length}
            </Text>
            <Text style={s.summaryLabel}>In progress</Text>
          </View>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.amber }]}>
              {contacts.filter((c: any) => !c.lastContacted).length}
            </Text>
            <Text style={s.summaryLabel}>Never contacted</Text>
          </View>
        </View>
        )}

        {/* Search */}
        <View style={s.searchRow}>
          <View style={s.searchBox}>
            <Ionicons name="search" size={16} color={palette.textGhost} />
            <TextInput
              style={s.searchInput}
              placeholder="Search contacts..."
              placeholderTextColor={palette.textGhost}
              value={search}
              onChangeText={setSearch}
            />
          </View>
        </View>

        {/* Sort */}
        <View style={s.sortRow}>
          {(['recent', 'name'] as const).map(s2 => (
            <PressableScale key={s2} onPress={() => setSortBy(s2)} style={[s.sortChip, sortBy === s2 && s.sortChipActive]}>
              <Text style={[s.sortText, sortBy === s2 && s.sortTextActive]}>
                {s2 === 'recent' ? 'Recently contacted' : 'Name'}
              </Text>
            </PressableScale>
          ))}
        </View>

        {/* Contacts */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {sorted.map(contact => (
            <PressableScale
              key={contact.id}
              style={s.contactCard}
                scale={false}
              onPress={() => router.push({ pathname: '/contact-detail', params: { id: contact.id } })}>
              <View style={s.contactTop}>
                <View style={[s.contactAvatar, { backgroundColor: alpha(palette.primary, 0.15) }]}>
                  <Text style={s.contactAvatarText}>{initialsOf(contact.name)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.contactName}>{contact.name}</Text>
                  <Text style={s.contactRole} numberOfLines={1}>
                    {[contact.title, contact.company].filter(Boolean).join(' · ') || 'No company'}
                  </Text>
                </View>
                <Text style={s.contactTime}>{when(contact.lastContacted)}</Text>
              </View>

              <View style={s.contactMeta}>
                <View style={s.contactMetaItem}>
                  <Ionicons name="flag-outline" size={12} color={palette.textDim} />
                  {/* Was the raw column value, so a card read "NEGOTIATION"
                      and "LOST" in shouting capitals — a database value, not a
                      word for a person. */}
                  <Text style={[s.contactMetaText, { color: stageColor(contact.stage) }]}>
                    {stageLabel(contact.stage)}
                  </Text>
                </View>
                {!!contact.email && (
                  <View style={s.contactMetaItem}>
                    <Ionicons name="mail-outline" size={12} color={palette.textDim} />
                    <Text style={s.contactMetaText} numberOfLines={1}>{contact.email}</Text>
                  </View>
                )}
              </View>

              <View style={s.contactTags}>
                {(contact.tags ?? []).map((tag, i) => (
                  <View key={i} style={s.tag}>
                    <Text style={s.tagText}>{tag}</Text>
                  </View>
                ))}
              </View>

              <View style={s.contactActions}>
                {/* All three said "Contact details coming in the next update".
                    A contact carries a phone and an email, and the OS can take
                    either — so a button appears only when there is something
                    behind it. The third was an in-app chat with a CRM contact,
                    who is not a user of this platform. */}
                {!!contact.phone && (
                  <PressableScale onPress={() => Linking.openURL(`tel:${contact.phone}`)} style={s.actionBtn} accessibilityLabel="Call this contact">
                    <Ionicons name="call-outline" size={14} color={palette.brand} />
                  </PressableScale>
                )}
                {!!contact.email && (
                  <PressableScale onPress={() => Linking.openURL(`mailto:${contact.email}`)} style={s.actionBtn} accessibilityLabel="Email this contact">
                    <Ionicons name="mail-outline" size={14} color={palette.brand} />
                  </PressableScale>
                )}
                <PressableScale
                  onPress={() => router.push({ pathname: '/contact-detail', params: { id: contact.id } })}
                  style={s.actionBtn} accessibilityLabel="Open this contact">
                  <Ionicons name="open-outline" size={14} color={palette.textMuted} />
                </PressableScale>
              </View>
            </PressableScale>
          ))}
          {failed && <LoadFailed what="your contacts" onRetry={load} />}
          {!failed && sorted.length === 0 && (
            <EmptyState
              icon="people-outline"
              title="No Contacts Yet"
              subtitle="Your CRM contacts will appear here as you connect with creators and brands."
            />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  summaryRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  summaryCard: { flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  summaryValue: { fontSize: 18, fontWeight: '800' },
  summaryLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  searchRow: { paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingVertical: 10, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontSize: 14, color: palette.text },
  sortRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  sortChip: { paddingHorizontal: spacing.lg, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
  sortChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  sortText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  sortTextActive: { color: palette.primary },
  contactCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  contactTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  contactAvatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  contactAvatarText: { fontSize: 16, fontWeight: '700', color: palette.primary },
  contactName: { fontSize: 15, fontWeight: '700', color: palette.text },
  contactRole: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  contactTime: { fontSize: 10, color: palette.textGhost },
  contactMeta: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border },
  contactMetaItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  contactMetaText: { fontSize: 11, color: palette.textDim },
  contactTags: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm },
  tag: { backgroundColor: alpha(palette.primary, 0.08), paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  tagText: { fontSize: 9, fontWeight: '600', color: palette.primary },
  contactActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  actionBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
});

export default function ContactsScreen() {
  return (
          <ContactsScreenContent />
  );
}
