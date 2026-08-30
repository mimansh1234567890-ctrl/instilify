import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Dimensions, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, alpha, radius, spacing, gradients } from '@/constants/theme';
import { api } from '@/lib/api';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

type ContentItem = {
  id: string; type: 'reel' | 'story' | 'post'; creator: string;
  caption: string; status: 'pending' | 'approved' | 'revision';
  submittedAt: string; platform: string; campaign: string;
};

export default function ContentReviewScreen() {
  return (
    <ContentReviewScreenBody />
  );
}

function ContentReviewScreenBody() {
  const router = useRouter();
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'revision'>('all');
  const [comment, setComment] = useState('');
  const [content, setContent] = useState<ContentItem[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    React.useCallback(() => {
      const load = async () => {
        try {
          setLoading(true);
          const res = await api.getContentReviews();
          setContent(res.reviews || []);
        } catch (e: any) {
          Toast.show({ type: 'error', text1: 'Failed to load reviews', text2: e.message });
        } finally {
          setLoading(false);
        }
      };
      load();
    }, [])
  );


  const filtered = filter === 'all' ? content : content.filter(c => c.status === filter);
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
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back"><Ionicons name="arrow-back" size={22} color={palette.text} /></PressableScale>
        <ScreenTitle style={s.headerTitle}>Content Review</ScreenTitle>
        <View style={s.pendingBadge}><Text style={s.pendingText}>{content.filter(c => c.status === 'pending').length}</Text></View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Filter */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, marginBottom: spacing.lg }}>
          {(['all', 'pending', 'approved', 'revision'] as const).map(f => (
            <PressableScale key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && s.filterChipActive]}>
              <Text style={[s.filterText, filter === f && s.filterTextActive]}>{f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}</Text>
            </PressableScale>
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
                      <PressableScale onPress={() => handleAction('revise')} style={s.reviseBtn}>
                        <Ionicons name="create-outline" size={14} color={palette.danger} />
                        <Text style={s.reviseBtnText}>Request Changes</Text>
                      </PressableScale>
                      <PressableScale onPress={() => handleAction('approve')} style={{ flex: 1, borderRadius: radius.md, overflow: 'hidden' }}>
                        <LinearGradient colors={gradients.mint} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.approveBtn}>
                          <Ionicons name="checkmark" size={14} color="#fff" />
                          <Text style={s.approveBtnText}>Approve</Text>
                        </LinearGradient>
                      </PressableScale>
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
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text },
  pendingBadge: { backgroundColor: palette.amber, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pendingText: { fontSize: 11, fontWeight: '800', color: '#000' },
  filterChip: { paddingHorizontal: spacing.lg, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, borderWidth: 1, borderColor: palette.border, marginRight: spacing.sm },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  contentCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.xl, borderWidth: 1, borderColor: palette.border, overflow: 'hidden' },
  preview: { height: 140, backgroundColor: palette.surfaceHigh, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  previewType: { fontSize: 10, fontWeight: '800', color: palette.textGhost, letterSpacing: 1 },
  contentInfo: { padding: spacing.lg },
  contentInfoTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill },
  statusChipText: { fontSize: 9, fontWeight: '700' },
  submittedAt: { fontSize: 10, color: palette.textGhost },
  creatorName: { fontSize: 15, fontWeight: '700', color: palette.text },
  campaignName: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  captionText: { fontSize: 12, color: palette.textMuted, marginTop: spacing.sm, lineHeight: 18 },
  actionArea: { borderTopWidth: 1, borderTopColor: palette.border, padding: spacing.lg },
  commentRow: { marginBottom: spacing.md },
  commentInput: { backgroundColor: palette.surfaceHigh, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 12, color: palette.text, borderWidth: 1, borderColor: palette.border },
  actionButtons: { flexDirection: 'row', gap: spacing.sm },
  reviseBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingVertical: 10, borderRadius: radius.md, backgroundColor: alpha(palette.danger, 0.08), borderWidth: 1, borderColor: alpha(palette.danger, 0.15) },
  reviseBtnText: { fontSize: 11, fontWeight: '600', color: palette.danger },
  approveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingVertical: 10, borderRadius: radius.md },
  approveBtnText: { fontSize: 11, fontWeight: '700', color: '#fff' },
});
