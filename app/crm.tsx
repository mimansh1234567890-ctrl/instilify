import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, TextInput,
  Dimensions, FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { money, moneyShort } from '../lib/money';
import { showToast } from '@/components/Toast';

type Stage = 'LEAD' | 'CONTACTED' | 'NEGOTIATION' | 'CONTRACTED' | 'COMPLETED' | 'LOST';

type Contact = {
  id: string;
  name: string;
  handle: string;
  company: string;
  stage: Stage;
  value: number;
  lastContact: string;
  tags: string[];
};

const MOCK_CONTACTS: Contact[] = [
  { id: '1', name: 'Priya Sharma', handle: '@priya_creates', company: 'Independent', stage: 'CONTRACTED', value: 15000, lastContact: '2h ago', tags: ['Fashion', 'Lifestyle'] },
  { id: '2', name: 'Rahul Tech', handle: '@tech_rahul', company: 'TechBytes', stage: 'NEGOTIATION', value: 25000, lastContact: '1d ago', tags: ['Tech', 'Gaming'] },
  { id: '3', name: 'Aisha Beauty', handle: '@beauty_aisha', company: 'GlamCo', stage: 'LEAD', value: 12000, lastContact: '3d ago', tags: ['Beauty', 'Skincare'] },
  { id: '4', name: 'Arjun Gaming', handle: '@gamer_arjun', company: 'Independent', stage: 'CONTACTED', value: 50000, lastContact: '5h ago', tags: ['Gaming', 'Esports'] },
  { id: '5', name: 'Neha Foodie', handle: '@foodie_neha', company: 'FoodVlog Inc', stage: 'COMPLETED', value: 8000, lastContact: '1w ago', tags: ['Food', 'Travel'] },
  { id: '6', name: 'Vikram Fitness', handle: '@fit_vikram', company: 'FitLife', stage: 'LOST', value: 20000, lastContact: '2w ago', tags: ['Fitness', 'Health'] },
];

const stageConfig: Record<Stage, { label: string; color: string; icon: string }> = {
  LEAD: { label: 'Lead', color: palette.textDim, icon: 'person-add-outline' },
  CONTACTED: { label: 'Contacted', color: palette.blue, icon: 'mail-outline' },
  NEGOTIATION: { label: 'Negotiating', color: palette.amber, icon: 'chatbubble-outline' },
  CONTRACTED: { label: 'Contracted', color: palette.mint, icon: 'document-text-outline' },
  COMPLETED: { label: 'Completed', color: palette.primary, icon: 'checkmark-circle-outline' },
  LOST: { label: 'Lost', color: palette.danger, icon: 'close-circle-outline' },
};

function Pipeline() {
  const stages: Stage[] = ['LEAD', 'CONTACTED', 'NEGOTIATION', 'CONTRACTED', 'COMPLETED'];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
      {stages.map(stage => {
        const config = stageConfig[stage];
        const count = MOCK_CONTACTS.filter(c => c.stage === stage).length;
        const value = MOCK_CONTACTS.filter(c => c.stage === stage).reduce((s, c) => s + c.value, 0);
        return (
          <View key={stage} style={s.pipeCard}>
            <View style={[s.pipeIndicator, { backgroundColor: config.color }]} />
            <Text style={[s.pipeLabel, { color: config.color }]}>{config.label}</Text>
            <Text style={s.pipeCount}>{count}</Text>
            <Text style={s.pipeValue}>{moneyShort(value)}</Text>
          </View>
        );
      })}
    </ScrollView>
  );
}

function ContactRow({ contact }: { contact: Contact }) {
  const router = useRouter();
  const stage = stageConfig[contact.stage];
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      style={s.contactCard}
      onPress={() => router.push({ pathname: '/contact-detail', params: { id: contact.id } })}>
      {/* Avatar */}
      <View style={[s.avatar, { borderColor: alpha(stage.color, 0.4) }]}>
        <Text style={s.avatarText}>{contact.name[0]}</Text>
      </View>

      {/* Info */}
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={s.contactName}>{contact.name}</Text>
          <View style={[s.stageBadge, { backgroundColor: alpha(stage.color, 0.12) }]}>
            <Text style={[s.stageBadgeText, { color: stage.color }]}>{stage.label}</Text>
          </View>
        </View>
        <Text style={s.contactHandle}>{contact.handle} · {contact.company}</Text>
        <View style={s.tagRow}>
          {contact.tags.map(tag => (
            <View key={tag} style={s.tag}>
              <Text style={s.tagText}>{tag}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Value */}
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={s.contactValue}>{money(contact.value)}</Text>
        <Text style={s.contactTime}>{contact.lastContact}</Text>
      </View>
    </TouchableOpacity>
  );
}

function CRMScreenContent() {
  const router = useRouter();
  const [search, setSearch] = useState('');

  const filtered = MOCK_CONTACTS.filter(c =>
    !search || c.name.toLowerCase().includes(search.toLowerCase()) || c.handle.toLowerCase().includes(search.toLowerCase())
  );

  const totalPipeline = MOCK_CONTACTS.filter(c => !['COMPLETED', 'LOST'].includes(c.stage))
    .reduce((sum, c) => sum + c.value, 0);

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>CRM</Text>
        <TouchableOpacity onPress={() => showToast('info', 'Sales Pipeline', 'Filter by deal stage to view your pipeline.')} style={s.addBtn}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.addBtnGrad}>
            <Ionicons name="person-add" size={18} color="#fff" />
          </LinearGradient>
        </TouchableOpacity>
      </View>

      {/* Pipeline Total */}
      <View style={s.pipelineHeader}>
        <Text style={s.sectionLabel}>Sales Pipeline</Text>
        <Text style={s.pipelineTotal}>{moneyShort(totalPipeline)} in pipeline</Text>
      </View>

      {/* Pipeline View */}
      <Pipeline />

      {/* Search */}
      <View style={s.searchWrap}>
        <Ionicons name="search" size={16} color={palette.textGhost} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search contacts..."
          placeholderTextColor={palette.textGhost}
          style={s.searchInput}
        />
        <TouchableOpacity onPress={() => showToast('info', 'Filters', 'Tap on any tag or segment to filter contacts.')}>
          <Ionicons name="filter" size={18} color={palette.textDim} />
        </TouchableOpacity>
      </View>

      {/* Contacts */}
      <FlatList
        data={filtered}
        keyExtractor={item => item.id}
        renderItem={({ item }) => <ContactRow contact={item} />}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={s.empty}>
            <Ionicons name="people-outline" size={48} color={palette.textGhost} />
            <Text style={s.emptyText}>No contacts found</Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  addBtn: {},
  addBtnGrad: {
    width: 36, height: 36, borderRadius: radius.md,
    alignItems: 'center', justifyContent: 'center',
  },
  pipelineHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: spacing.lg, marginBottom: spacing.md,
  },
  sectionLabel: { fontSize: 14, fontWeight: '700', color: palette.textMuted },
  pipelineTotal: { fontSize: 12, color: palette.mint, fontWeight: '600' },
  pipeCard: {
    width: 90, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: palette.border, alignItems: 'center',
  },
  pipeIndicator: { width: 6, height: 6, borderRadius: 3, marginBottom: 6 },
  pipeLabel: { fontSize: 10, fontWeight: '700', marginBottom: 4 },
  pipeCount: { fontSize: 22, fontWeight: '800', color: palette.text },
  pipeValue: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginVertical: spacing.lg,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    paddingHorizontal: spacing.md, paddingVertical: 10,
    borderWidth: 1, borderColor: palette.border,
  },
  searchInput: { flex: 1, color: palette.text, fontSize: 14 },
  contactCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  avatar: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 2,
    backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 17, fontWeight: '700', color: palette.text },
  contactName: { fontSize: 14, fontWeight: '700', color: palette.text },
  contactHandle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  stageBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill },
  stageBadgeText: { fontSize: 9, fontWeight: '700' },
  tagRow: { flexDirection: 'row', gap: 4, marginTop: 6 },
  tag: {
    paddingHorizontal: 6, paddingVertical: 2,
    backgroundColor: alpha(palette.primary, 0.08), borderRadius: radius.sm,
  },
  tagText: { fontSize: 9, color: palette.primaryLight, fontWeight: '600' },
  contactValue: { fontSize: 13, fontWeight: '700', color: palette.mint },
  contactTime: { fontSize: 10, color: palette.textGhost, marginTop: 2 },
  empty: { alignItems: 'center', marginTop: 60 },
  emptyText: { fontSize: 14, color: palette.textGhost, marginTop: spacing.md },
});

/**
 * Gated: mock CRM data. `saved-creators` is the real one.
 */
export default function CRMScreen() {
  return (
    <CRMScreenContent />
  );
}
