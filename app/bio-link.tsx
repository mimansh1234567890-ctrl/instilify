import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { copyText } from '@/lib/actions';
import { showToast } from '@/components/Toast';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

function BioLinkScreenContent() {
  const router = useRouter();
  const [links, setLinks] = useState([
    { id: '1', title: 'Book a Collab', url: 'instilify.com/priya/book', icon: 'briefcase', clicks: 1240, active: true },
    { id: '2', title: 'My YouTube Channel', url: 'youtube.com/@priyasharma', icon: 'logo-youtube', clicks: 892, active: true },
    { id: '3', title: 'Latest Reel', url: 'instagram.com/reel/abc123', icon: 'play-circle', clicks: 567, active: true },
    { id: '4', title: 'Fitness Guide (Free)', url: 'instilify.com/priya/guide', icon: 'document-text', clicks: 2310, active: true },
    { id: '5', title: 'Amazon Storefront', url: 'amazon.in/shop/priya', icon: 'cart', clicks: 445, active: false },
  ]);

  const stats = { totalClicks: 5454, uniqueVisitors: 3210, ctr: '12.4%' };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Bio Link</Text>
        <TouchableOpacity onPress={() => showToast('info', 'Preview', 'Opens your bio link page in the browser.')} style={s.backBtn}><Ionicons name="eye-outline" size={18} color={palette.text} /></TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Link Preview */}
        <View style={s.previewCard}>
          <View style={s.previewAvatar}><Text style={s.previewAvatarText}>P</Text></View>
          <Text style={s.previewName}>@priyasharma</Text>
          <Text style={s.previewUrl}>instilify.com/priya</Text>
          <TouchableOpacity onPress={() => copyText('Instilify')} style={s.copyBtn}>
            <Ionicons name="copy-outline" size={14} color={palette.primary} />
            <Text style={s.copyText}>Copy Link</Text>
          </TouchableOpacity>
        </View>

        {/* Stats */}
        <View style={s.statsRow}>
          <View style={s.statCard}><Text style={s.statValue}>{stats.totalClicks.toLocaleString()}</Text><Text style={s.statLabel}>Clicks</Text></View>
          <View style={s.statCard}><Text style={s.statValue}>{stats.uniqueVisitors.toLocaleString()}</Text><Text style={s.statLabel}>Visitors</Text></View>
          <View style={s.statCard}><Text style={s.statValue}>{stats.ctr}</Text><Text style={s.statLabel}>CTR</Text></View>
        </View>

        {/* Links */}
        <Text style={s.sectionTitle}>Your Links</Text>
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {links.map((link, i) => (
            <View key={link.id} style={[s.linkCard, !link.active && s.linkCardInactive]}>
              <TouchableOpacity onPress={() => showToast('info', 'Reorder', 'Long press and drag to reorder links.')} style={s.dragHandle}><Ionicons name="reorder-three" size={18} color={palette.textGhost} /></TouchableOpacity>
              <View style={[s.linkIcon, { backgroundColor: alpha(palette.primary, 0.1) }]}>
                <Ionicons name={link.icon as any} size={16} color={link.active ? palette.primary : palette.textGhost} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.linkTitle, !link.active && { color: palette.textGhost }]}>{link.title}</Text>
                <Text style={s.linkUrl}>{link.url}</Text>
              </View>
              <View style={s.linkStats}>
                <Text style={s.linkClicks}>{link.clicks}</Text>
                <Text style={s.clicksLabel}>clicks</Text>
              </View>
              <TouchableOpacity onPress={() => { const updated = [...links]; updated[i].active = !updated[i].active; setLinks(updated); }}>
                <View style={[s.toggle, link.active && s.toggleActive]}>
                  <View style={[s.toggleDot, link.active && s.toggleDotActive]} />
                </View>
              </TouchableOpacity>
            </View>
          ))}

          <TouchableOpacity onPress={() => showToast('info', 'New Link', 'Tap to add a new link to your bio page.')} style={s.addLinkBtn}>
            <Ionicons name="add-circle-outline" size={20} color={palette.primary} />
            <Text style={s.addLinkText}>Add New Link</Text>
          </TouchableOpacity>
        </View>

        {/* Appearance */}
        <Text style={s.sectionTitle}>Appearance</Text>
        <View style={s.card}>
          {['Dark', 'Light', 'Gradient', 'Custom'].map((theme, i) => (
            <TouchableOpacity onPress={() => showToast('info', 'Theme Applied', 'Theme customization saved.')} key={i} style={[s.themeOption, i === 0 && s.themeOptionActive]}>
              <Text style={[s.themeText, i === 0 && { color: palette.primary }]}>{theme}</Text>
              {i === 0 && <Ionicons name="checkmark-circle" size={16} color={palette.primary} />}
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
  previewCard: { alignItems: 'center', marginHorizontal: spacing.lg, marginBottom: spacing.lg, padding: spacing.xl, backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border },
  previewAvatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: alpha(palette.primary, 0.15), alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  previewAvatarText: { fontSize: 22, fontWeight: '800', color: palette.primary },
  previewName: { fontSize: 16, fontWeight: '700', color: palette.text },
  previewUrl: { fontSize: 12, color: palette.primary, marginTop: 4 },
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.md, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: alpha(palette.primary, 0.08) },
  copyText: { fontSize: 11, fontWeight: '600', color: palette.primary },
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  statCard: { flex: 1, alignItems: 'center', paddingVertical: spacing.md, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border },
  statValue: { fontSize: 16, fontWeight: '800', color: palette.text },
  statLabel: { fontSize: 9, color: palette.textDim, marginTop: 2, textTransform: 'uppercase' },
  sectionTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.sm },
  linkCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  linkCardInactive: { opacity: 0.5 },
  dragHandle: { paddingHorizontal: 2 },
  linkIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  linkTitle: { fontSize: 13, fontWeight: '600', color: palette.text },
  linkUrl: { fontSize: 9, color: palette.textGhost, marginTop: 1 },
  linkStats: { alignItems: 'center' },
  linkClicks: { fontSize: 12, fontWeight: '700', color: palette.textDim },
  clicksLabel: { fontSize: 7, color: palette.textGhost, textTransform: 'uppercase' },
  toggle: { width: 36, height: 20, borderRadius: 10, backgroundColor: palette.surfaceHigh, justifyContent: 'center', paddingHorizontal: 2 },
  toggleActive: { backgroundColor: palette.primary },
  toggleDot: { width: 16, height: 16, borderRadius: 8, backgroundColor: palette.textDim },
  toggleDotActive: { backgroundColor: '#fff', alignSelf: 'flex-end' },
  addLinkBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, borderStyle: 'dashed' },
  addLinkText: { fontSize: 13, color: palette.primary, fontWeight: '600' },
  card: { marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: palette.border },
  themeOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.md, paddingHorizontal: spacing.sm },
  themeOptionActive: {},
  themeText: { fontSize: 14, fontWeight: '600', color: palette.textDim },
});

/**
 * Gated: this screen renders invented data and makes no API call at all.
 * See `lib/features.ts`.
 */

export default function BioLinkScreen() {
  return (
    <FeatureGate feature="bioLink">
      <BioLinkScreenContent />
    </FeatureGate>
  );
}
