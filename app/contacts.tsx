import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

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

const CONTACTS: BrandContact[] = [
  { id: '1', name: 'Ananya Reddy', company: 'Nike India', email: 'ananya@nike.com', phone: '+91 98765 43210', role: 'Marketing Director', avatar: 'A', lastContacted: '2h ago', deals: 3, value: '₹5.2L', tags: ['Enterprise', 'Fashion'] },
  { id: '2', name: 'Vikram Shah', company: 'Samsung', email: 'vikram@samsung.com', phone: '+91 98765 43211', role: 'Brand Manager', avatar: 'V', lastContacted: '1d ago', deals: 2, value: '₹3.8L', tags: ['Tech', 'Premium'] },
  { id: '3', name: 'Meera Joshi', company: "L'Oréal", email: 'meera@loreal.com', phone: '+91 98765 43212', role: 'Influencer Lead', avatar: 'M', lastContacted: '3d ago', deals: 4, value: '₹8.1L', tags: ['Beauty', 'Recurring'] },
  { id: '4', name: 'Arjun Patel', company: 'Swiggy', email: 'arjun@swiggy.com', phone: '+91 98765 43213', role: 'Growth Head', avatar: 'A', lastContacted: '1w ago', deals: 1, value: '₹1.5L', tags: ['Food', 'Startup'] },
  { id: '5', name: 'Priya Kapoor', company: 'Adidas', email: 'priya@adidas.com', phone: '+91 98765 43214', role: 'Sports Marketing', avatar: 'P', lastContacted: '2w ago', deals: 2, value: '₹4.0L', tags: ['Sports', 'Global'] },
];

function ContactsScreenContent() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'value' | 'deals'>('recent');

  const filtered = CONTACTS.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.company.toLowerCase().includes(search.toLowerCase())
  );

  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === 'value') return parseInt(b.value.replace(/[^0-9]/g, '')) - parseInt(a.value.replace(/[^0-9]/g, ''));
    if (sortBy === 'deals') return b.deals - a.deals;
    return 0;
  });

  const totalValue = CONTACTS.reduce((s, c) => s + parseFloat(c.value.replace(/[^0-9.]/g, '')), 0);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Contacts</Text>
        <TouchableOpacity style={s.backBtn} onPress={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)}>
          <Ionicons name="add" size={22} color={palette.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Summary */}
        <View style={s.summaryRow}>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.primary }]}>{CONTACTS.length}</Text>
            <Text style={s.summaryLabel}>Total</Text>
          </View>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.mint }]}>₹{totalValue.toFixed(1)}L</Text>
            <Text style={s.summaryLabel}>Total Value</Text>
          </View>
          <View style={s.summaryCard}>
            <Text style={[s.summaryValue, { color: palette.amber }]}>{CONTACTS.reduce((s, c) => s + c.deals, 0)}</Text>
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
            <TouchableOpacity key={s2} onPress={() => setSortBy(s2)} style={[s.sortChip, sortBy === s2 && s.sortChipActive]}>
              <Text style={[s.sortText, sortBy === s2 && s.sortTextActive]}>
                {s2 === 'recent' ? 'Recent' : s2 === 'value' ? 'Value' : 'Deals'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Contacts */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {sorted.map(contact => (
            <TouchableOpacity
              key={contact.id}
              style={s.contactCard}
              activeOpacity={0.7}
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
                <TouchableOpacity onPress={() => notReady('Call')} style={s.actionBtn}>
                  <Ionicons name="call-outline" size={14} color={palette.mint} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => notReady('Email')} style={s.actionBtn}>
                  <Ionicons name="mail-outline" size={14} color={palette.primary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => notReady('Message')} style={s.actionBtn}>
                  <Ionicons name="chatbubble-outline" size={14} color={palette.amber} />
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          ))}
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
  sortChip: { paddingHorizontal: 16, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border },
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
  contactMetaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  contactMetaText: { fontSize: 11, color: palette.textDim },
  contactTags: { flexDirection: 'row', gap: 4, marginTop: spacing.sm },
  tag: { backgroundColor: alpha(palette.primary, 0.08), paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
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
    <FeatureGate feature="crmContacts">
      <ContactsScreenContent />
    </FeatureGate>
  );
}
