import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type ContentItem = {
  id: string; type: 'reel' | 'story' | 'post'; creator: string;
  caption: string; status: 'pending' | 'approved' | 'revision';
  submittedAt: string; platform: string; campaign: string;
};

const CONTENT: ContentItem[] = [
  { id: '1', type: 'reel', creator: 'Priya Sharma', caption: 'Get ready with me for the ultimate summer workout! 💪 #NikeSummer #FitnessChallenge', status: 'pending', submittedAt: '2h ago', platform: 'Instagram', campaign: 'Summer Fitness Challenge' },
  { id: '2', type: 'story', creator: 'Priya Sharma', caption: 'Story frame 1/3: Behind the scenes of today\'s shoot...', status: 'pending', submittedAt: '2h ago', platform: 'Instagram', campaign: 'Summer Fitness Challenge' },
  { id: '3', type: 'reel', creator: 'Rahul Tech', caption: 'Galaxy S26 Unboxing — You won\'t believe what\'s inside! 🤯', status: 'approved', submittedAt: '1d ago', platform: 'YouTube', campaign: 'Galaxy S26 Launch' },
  { id: '4', type: 'post', creator: 'Meera Styles', caption: 'Street style lookbook featuring the latest Adidas collection 🔥', status: 'revision', submittedAt: '3d ago', platform: 'Instagram', campaign: 'Street Style Lookbook' },
];

export default function ContentReviewScreen() {
  /**
   * Gated, because every result below is invented.
   *
   * This shipped live with no network request behind it, listing campaigns and
   * companies that do not exist alongside rupee amounts that were never paid.
   * Real brand names attached to fabricated commercial activity is the most
   * damaging thing a trust platform can display, and it was doing it on a
   * screen any user could open.
   */
  return (
    <FeatureGate feature="contentReviewQueue">
      <ContentReviewScreenBody />
    </FeatureGate>
  );
}

function ContentReviewScreenBody() {
  const router = useRouter();
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'revision'>('all');
  const [comment, setComment] = useState('');

  const filtered = filter === 'all' ? CONTENT : CONTENT.filter(c => c.status === filter);
  const statusConfig = {
    pending: { color: palette.amber, icon: 'time', label: 'Pending Review' },
    approved: { color: palette.mint, icon: 'checkmark-circle', label: 'Approved' },
    revision: { color: palette.danger, icon: 'alert-circle', label: 'Needs Revision' },
  };
  const typeIcons = { reel: 'play-circle', story: 'layers', post: 'image' };

  const handleAction = (action: 'approve' | 'revise') => {
    Haptics.notificationAsync(action === 'approve' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Content Review</Text>
        <View style={s.pendingBadge}><Text style={s.pendingText}>{CONTENT.filter(c => c.status === 'pending').length}</Text></View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Filter */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          {(['all', 'pending', 'approved', 'revision'] as const).map(f => (
            <TouchableOpacity key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && s.filterChipActive]}>
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>{f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Content Cards */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.md }}>
          {filtered.map(item => {
            const cfg = statusConfig[item.status];
            return (
              <View key={item.id} style={s.contentCard}>
                {/* Preview Placeholder */}
                <View style={s.preview}>
                  <Ionicons name={typeIcons[item.type] as any} size={32} color={palette.textGhost} />
                  <Text style={s.previewType}>{item.type.toUpperCase()}</Text>
                </View>

                {/* Info */}
                <View style={s.contentInfo}>
                  <View style={s.contentInfoTop}>
                    <View style={[s.statusChip, { backgroundColor: alpha(cfg.color, 0.12) }]}>
                      <Ionicons name={cfg.icon as any} size={10} color={cfg.color} />
                      <Text style={[s.statusChipText, { color: cfg.color }]}>{cfg.label}</Text>
                    </View>
                    <Text style={s.submittedAt}>{item.submittedAt}</Text>
                  </View>
                  <Text style={s.creatorName}>{item.creator}</Text>
                  <Text style={s.campaignName}>{item.campaign} · {item.platform}</Text>
                  <Text style={s.captionText} numberOfLines={2}>{item.caption}</Text>
                </View>

                {/* Actions for pending */}
                {item.status === 'pending' && (
                  <View style={s.actionArea}>
                    <View style={s.commentRow}>
                      <TextInput style={s.commentInput} placeholder="Add feedback..." placeholderTextColor={palette.textGhost} value={comment} onChangeText={setComment} />
                    </View>
                    <View style={s.actionButtons}>
                      <TouchableOpacity onPress={() => handleAction('revise')} style={s.reviseBtn}>
                        <Ionicons name="create-outline" size={14} color={palette.danger} />
                        <Text style={s.reviseBtnText}>Request Changes</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleAction('approve')} style={{ flex: 1, borderRadius: radius.md, overflow: 'hidden' }}>
                        <LinearGradient colors={[palette.mint, '#00b894']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.approveBtn}>
                          <Ionicons name="checkmark" size={14} color="#fff" />
                          <Text style={s.approveBtnText}>Approve</Text>
                        </LinearGradient>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            );
          })}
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
  pendingBadge: { backgroundColor: palette.amber, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pendingText: { fontSize: 11, fontWeight: '800', color: '#000' },
  filterChip: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, marginRight: spacing.sm },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  contentCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border, overflow: 'hidden' },
  preview: { height: 140, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  previewType: { fontSize: 10, fontWeight: '800', color: palette.textGhost, letterSpacing: 1 },
  contentInfo: { padding: spacing.lg },
  contentInfoTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  statusChipText: { fontSize: 9, fontWeight: '700' },
  submittedAt: { fontSize: 10, color: palette.textGhost },
  creatorName: { fontSize: 15, fontWeight: '700', color: palette.text },
  campaignName: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  captionText: { fontSize: 12, color: palette.textMuted, marginTop: spacing.sm, lineHeight: 18 },
  actionArea: { borderTopWidth: 1, borderTopColor: palette.border, padding: spacing.lg },
  commentRow: { marginBottom: spacing.md },
  commentInput: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 8, fontSize: 12, color: palette.text, borderWidth: 1, borderColor: palette.border },
  actionButtons: { flexDirection: 'row', gap: spacing.sm },
  reviseBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 10, borderRadius: radius.md, backgroundColor: alpha(palette.danger, 0.08), borderWidth: 1, borderColor: alpha(palette.danger, 0.15) },
  reviseBtnText: { fontSize: 11, fontWeight: '600', color: palette.danger },
  approveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 10, borderRadius: radius.md },
  approveBtnText: { fontSize: 11, fontWeight: '700', color: '#fff' },
});
