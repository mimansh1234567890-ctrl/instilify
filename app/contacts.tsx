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
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { showToast } from '@/components/Toast';
import { EmptyState } from '@/components/EmptyState';

const { width } = Dimensions.get('window');

type BrandContact = {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  role: string;
  avatar: string;
  lastContacted: string;
  deals: number;
  value: string;
  tags: string[];
};

function ContactsScreenContent() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'value' | 'deals'>('recent');
  const [contacts, setContacts] = useState<BrandContact[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getContacts();
          setContacts(res.contacts || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load contacts', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  const filtered = contacts.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.company.toLowerCase().includes(search.toLowerCase())
  );

  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === 'value') return parseInt(b.value.replace(/[^0-9]/g, '')) - parseInt(a.value.replace(/[^0-9]/g, ''));
    if (sortBy === 'deals') return b.deals - a.deals;
    return 0;
  });

  const totalValue = contacts.reduce((s, c) => s + parseFloat(c.value.replace(/[^0-9.]/g, '')), 0);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale hitSlop={4} onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Contacts</Text>
        <PressableScale hitSlop={4} style={s.backBtn} onPress={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)}>
          <Ionicons name="add" size={22} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Summary */}
        <View style={s.summaryRow}>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.primary }]}>{contacts.length}</Text>
            <Text style={s.summaryLabel}>Total</Text>
          </View>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.mint }]}>₹{totalValue.toFixed(1)}L</Text>
            <Text style={s.summaryLabel}>Total Value</Text>
          </View>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.amber }]}>{contacts.reduce((s, c) => s + c.deals, 0)}</Text>
            <Text style={s.summaryLabel}>Deals</Text>
          </View>
        </View>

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
          {(['recent', 'value', 'deals'] as const).map(s2 => (
            <PressableScale key={s2} onPress={() => setSortBy(s2)} style={[s.sortChip, sortBy === s2 && s.sortChipActive]}>
              <Text style={[s.sortText, sortBy === s2 && s.sortTextActive]}>
                {s2 === 'recent' ? 'Recent' : s2 === 'value' ? 'Value' : 'Deals'}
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
                  <Text style={s.contactAvatarText}>{contact.avatar}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.contactName}>{contact.name}</Text>
                  <Text style={s.contactRole}>{contact.role} · {contact.company}</Text>
                </View>
                <Text style={s.contactTime}>{contact.lastContacted}</Text>
              </View>

              <View style={s.contactMeta}>
                <View style={s.contactMetaItem}>
                  <Ionicons name="briefcase-outline" size={12} color={palette.textDim} />
                  <Text style={s.contactMetaText}>{contact.deals} deals</Text>
                </View>
                <View style={s.contactMetaItem}>
                  <Ionicons name="cash-outline" size={12} color={palette.mint} />
                  <Text style={[s.contactMetaText, { color: palette.mint }]}>{contact.value}</Text>
                </View>
              </View>

              <View style={s.contactTags}>
                {contact.tags.map((tag, i) => (
                  <View key={i} style={s.tag}>
                    <Text style={s.tagText}>{tag}</Text>
                  </View>
                ))}
              </View>

              <View style={s.contactActions}>
                <PressableScale onPress={() => showToast('info', 'Contacts', 'Contact details coming in the next update.')} style={s.actionBtn}>
                  <Ionicons name="call-outline" size={14} color={palette.mint} />
                </PressableScale>
                <PressableScale onPress={() => showToast('info', 'Contacts', 'Contact details coming in the next update.')} style={s.actionBtn}>
                  <Ionicons name="mail-outline" size={14} color={palette.primary} />
                </PressableScale>
                <PressableScale onPress={() => showToast('info', 'Contacts', 'Contact details coming in the next update.')} style={s.actionBtn}>
                  <Ionicons name="chatbubble-outline" size={14} color={palette.amber} />
                </PressableScale>
              </View>
            </PressableScale>
          ))}
          {sorted.length === 0 && (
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
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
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

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function ContactsScreen() {
  return (
          <ContactsScreenContent />
  );
}
