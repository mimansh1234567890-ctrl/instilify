import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TextInput,
  Dimensions, FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Appear, PressableScale, SkeletonList } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { money, moneyShort } from '../lib/money';
import { showToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { useServerData } from '@/lib/useServerData';
import { fromMinor } from '@/lib/money';
import Toast from 'react-native-toast-message';

type Stage = 'LEAD' | 'CONTACTED' | 'NEGOTIATION' | 'CONTRACTED' | 'COMPLETED' | 'LOST';

/**
 * A CRM contact, as `/crm/contacts` returns it.
 *
 * `handle` and `value` were normalised from `c.handle ?? c.username` and
 * `c.value ?? c.dealValue`, and the endpoint sends none of those four — so the
 * handle line rendered as a bare "·" and the pipeline read ₹0 however many
 * deals were open. Value belongs to a deal; it is summed from `/crm/deals`.
 */
type Contact = {
  id: string;
  name: string;
  title: string;
  company: string;
  stage: Stage;
  lastContact: string;
  tags: string[];
};

// MOCK_CONTACTS removed — now fetched from GET /crm/contacts

const stageConfig: Record<Stage, { label: string; color: string; icon: string }> = {
  LEAD: { label: 'Lead', color: palette.textDim, icon: 'person-add-outline' },
  CONTACTED: { label: 'Contacted', color: palette.blue, icon: 'mail-outline' },
  NEGOTIATION: { label: 'Negotiating', color: palette.amber, icon: 'chatbubble-outline' },
  CONTRACTED: { label: 'Contracted', color: palette.mint, icon: 'document-text-outline' },
  COMPLETED: { label: 'Completed', color: palette.primary, icon: 'checkmark-circle-outline' },
  LOST: { label: 'Lost', color: palette.danger, icon: 'close-circle-outline' },
};

function Pipeline({ contacts, valueByStage }: { contacts: Contact[]; valueByStage: Record<string, number> }) {
  const stages: Stage[] = ['LEAD', 'CONTACTED', 'NEGOTIATION', 'CONTRACTED', 'COMPLETED'];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm, alignItems: 'flex-start' }}>
      {stages.map(stage => {
        const config = stageConfig[stage];
        const count = contacts.filter(c => c.stage === stage).length;
        /* Deals carry the money, not contacts. */
        const value = valueByStage[stage] ?? 0;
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
    <PressableScale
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
        {!!(contact.title || contact.company) && (
          <Text style={s.contactHandle}>{[contact.title, contact.company].filter(Boolean).join(' · ')}</Text>
        )}
        <View style={s.tagRow}>
          {contact.tags.map(tag => (
            <View key={tag} style={s.tag}>
              <Text style={s.tagText}>{tag}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Was `money(contact.value)`, which was always ₹0: a contact has no
          value on this endpoint. What it has is when it was last spoken to. */}
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={s.contactTime}>
          {contact.lastContact
            ? new Date(contact.lastContact).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
            : 'Not yet'}
        </Text>
      </View>
    </PressableScale>
  );
}

function CRMScreenContent() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);

  /* Above the `if (loading) return` below, because hooks run in order and a
     hook after an early return is only called on some renders. React counts
     them and throws "Rendered more hooks than during the previous render",
     the error boundary catches it, and the router sends the screen home —
     which reads as a routing problem rather than a hook problem. */
  /* `/crm/deals` is where value lives, in BigInt paise, with its own stage
     vocabulary. Summing contacts gave ₹0 in pipeline however many deals were
     open — a headline figure that could not move. */
  const { data: dealPage } = useServerData(
    () => api.getDeals() as Promise<{ deals: any[] }>,
    { deals: [] },
  );
  const openDeals = (dealPage?.deals ?? []).filter(
    (d: any) => !['won', 'lost'].includes(String(d?.stage ?? '').toLowerCase()),
  );
  const totalPipeline = openDeals.reduce((sum: number, d: any) => sum + fromMinor(Number(d?.value ?? 0)), 0);

  /* Deal stages are prospect/proposal/negotiation/won/lost; contact stages are
     LEAD/CONTACTED/NEGOTIATION/CONTRACTED/COMPLETED/LOST. Only negotiation
     names the same moment in both, so that is the only one mapped. */
  const valueByStage: Record<string, number> = {};
  for (const d of openDeals) {
    if (String(d?.stage ?? '').toLowerCase() === 'negotiation') {
      valueByStage.NEGOTIATION = (valueByStage.NEGOTIATION ?? 0) + fromMinor(Number(d?.value ?? 0));
    }
  }


  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getContacts();
          const list = res?.contacts ?? (Array.isArray(res) ? res : []);
          setContacts(list.map((c: any) => ({
            id: c.id ?? c._id ?? String(Math.random()),
            name: c.name ?? c.fullName ?? 'Unknown',
            title: c.title ?? '',
            company: c.company ?? '',
            stage: (c.stage ?? 'LEAD') as Stage,
            lastContact: c.lastContacted ?? c.updatedAt ?? '',
            tags: c.tags ?? [],
          })));
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load contacts', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );

  if (loading) {
    return (
      <SafeAreaView style={s.container} edges={['top']}>
        {/* The geometry is the contact row's own: a 44pt circular avatar, a
            14pt name, an 11pt handle under it. A skeleton of the wrong shape is
            worse than a spinner, because the screen then rearranges itself
            under the reader's eye when the real rows land. */}
        <SkeletonList
          rows={6}
          avatar={44}
          lines={[14, 11]}
          style={{ marginHorizontal: spacing.lg }}
        />
      </SafeAreaView>
    );
  }

  const filtered = contacts.filter(c =>
    !search || c.name.toLowerCase().includes(search.toLowerCase()) || c.company.toLowerCase().includes(search.toLowerCase())
  );


  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>CRM</Text>
        <PressableScale onPress={() => router.push('/deal-tracker')} style={s.addBtn}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.addBtnGrad}>
            <Ionicons name="person-add" size={18} color={palette.onPrimary} />
          </LinearGradient>
        </PressableScale>
      </View>

      {/* Pipeline Total */}
      <View style={s.pipelineHeader}>
        <Text style={s.sectionLabel}>Sales Pipeline</Text>
        <Text style={s.pipelineTotal}>{moneyShort(totalPipeline)} in pipeline</Text>
      </View>

      {/* Pipeline View */}
      <Pipeline contacts={contacts} valueByStage={valueByStage} />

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
        <PressableScale onPress={() => router.push('/tags-segments')}>
          <Ionicons name="filter" size={18} color={palette.textDim} />
        </PressableScale>
      </View>

      {/* Contacts */}
      <FlatList
        data={filtered}
        keyExtractor={item => item.id}
        // A row is a self-contained unit, so wrapping it cannot animate a
        // fragment of the screen the way wrapping a layout can. Appear caps
        // the stagger, so a long list does not become a queue.
        renderItem={({ item, index }) => (
          <Appear index={index}>
            <ContactRow contact={item} />
          </Appear>
        )}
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
  pipeLabel: { fontSize: 10, fontWeight: '700', marginBottom: spacing.xs },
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
  tagRow: { flexDirection: 'row', gap: spacing.xs, marginTop: 6 },
  tag: {
    paddingHorizontal: 6, paddingVertical: 2,
    backgroundColor: alpha(palette.primary, 0.08), borderRadius: radius.sm,
  },
  tagText: { fontSize: 9, color: palette.primaryLight, fontWeight: '600' },
  contactTime: { fontSize: 10, color: palette.textGhost, marginTop: 2 },
  empty: { alignItems: 'center', marginTop: 60 },
  emptyText: { fontSize: 14, color: palette.textGhost, marginTop: spacing.md },
});

export default function CRMScreen() {
  return (
    <CRMScreenContent />
  );
}
