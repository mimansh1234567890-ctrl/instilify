import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions, TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { fullDate } from '@/lib/dates';
import Toast from 'react-native-toast-message';
import { useFocusEffect } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { useAuth } from '@/lib/auth';

const { width } = Dimensions.get('window');

/**
 * What `/users/:id/reviews` returns, rather than what this screen invented.
 *
 * `api.getReviews()` pointed at `/content/reviews`, which is a stub returning
 * `{ reviews: [] }` without touching the database — as is `/reviews` beside
 * it, which a comment in api.ts described as "not a route". Both exist and
 * both are empty by construction, so this screen could never show a review
 * anyone had written.
 *
 * The real ones are `findForUser`: visible reviews of a user, with the
 * reviewer and the campaign joined, and the reviewee's single `response`.
 */
type Review = {
  id: string;
  rating: number;
  comment: string;
  response: string;
  createdAt: string;
  reviewer?: { id: string; name?: string | null; handle?: string | null } | null;
  campaign?: { id: string; title?: string | null } | null;
};



function ReviewsScreenContent() {
  const router = useRouter();
  const { user } = useAuth();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const load = React.useCallback(async () => {
    if (!user?.id) return;
    try {
      setLoading(true);
      const res = (await api.getReviewsForUser(user.id)) as unknown as Review[];
      setReviews(Array.isArray(res) ? res : []);
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Failed to load reviews', text2: e.message });
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useFocusEffect(React.useCallback(() => { load(); }, [load]));

  /* One reply, by the person reviewed — the endpoint enforces both, and the
     screen had no way to write one at all. */
  const sendReply = async (reviewId: string) => {
    const body = replyText.trim();
    if (!body) return;
    setSending(true);
    try {
      await api.respondToReview(reviewId, body);
      setReplyingTo(null);
      setReplyText('');
      await load();
      Toast.show({ type: 'success', text1: 'Reply posted' });
    } catch (e: any) {
      Toast.show({ type: 'error', text1: 'Could not reply', text2: e.message });
    } finally {
      setSending(false);
    }
  };

  const filtered = reviews;
  /* '—' rather than '0.0'. The card is hidden when there are no reviews, so
     this is only a guard — but a zero left lying around is how one gets
     rendered again. */
  const avgRating = reviews.length
    ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1)
    : '—';

  const renderStars = (rating: number) => {
    return Array.from({ length: 5 }, (_, i) => (
      <Ionicons key={i} name={i < rating ? 'star' : 'star-outline'} size={12} color={i < rating ? palette.amber : palette.textGhost} />
    ));
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Reviews</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Not drawn until there is something to average.
            With no reviews this rendered "0.0", five empty stars and a full
            five-bar histogram of zeroes above "No Reviews Yet". 0.0 is not
            "unrated" — it is the worst score there is, asserted about a creator
            nobody has reviewed. The server refuses to make exactly this claim:
            reputation.service.ts returns `rated: false` and no number, on the
            grounds that "an unproven creator is unrated, not average". The
            empty state below already says what is true. */}
        {reviews.length > 0 && (
        <View style={s.ratingCard}>
          <LinearGradient colors={gradients.card} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.ratingGrad}>
            <Text style={s.ratingBig}>{avgRating}</Text>
            <View style={s.starsRow}>{renderStars(Math.round(parseFloat(avgRating)))}</View>
            <Text style={s.ratingCount}>{reviews.length} reviews</Text>
            <View style={s.ratingBreakdown}>
              {[5, 4, 3, 2, 1].map(star => {
                const count = reviews.filter(r => r.rating === star).length;
                const pct = reviews.length ? (count / reviews.length) * 100 : 0;
                return (
                  <View key={star} style={s.breakdownRow}>
                    <Text style={s.breakdownLabel}>{star}★</Text>
                    <View style={s.breakdownBar}>
                      <View style={[s.breakdownFill, { width: `${pct}%` }]} />
                    </View>
                    <Text style={s.breakdownCount}>{count}</Text>
                  </View>
                );
              })}
            </View>
          </LinearGradient>
        </View>
        )}

        {/* Reviews */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.map(review => {
            const who = review.reviewer?.name || review.reviewer?.handle || 'Someone';
            return (
            <View key={review.id} style={s.reviewCard}>
              <View style={s.reviewHeader}>
                <View style={[s.reviewAvatar, { backgroundColor: alpha(palette.brand, 0.15) }]}>
                  <Text style={[s.reviewAvatarText, { color: palette.brand }]}>{who.charAt(0).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.reviewerName}>{who}</Text>
                  {!!review.campaign?.title && <Text style={s.reviewCampaign}>{review.campaign.title}</Text>}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <View style={s.starsRow}>{renderStars(review.rating)}</View>
                  <Text style={s.reviewDate}>
                    {fullDate(review.createdAt)}
                  </Text>
                </View>
              </View>

              {!!review.comment && <Text style={s.reviewComment}>{review.comment}</Text>}

              {/* The reply the model has always had a column for. */}
              {!!review.response && (
                <View style={s.replyCard}>
                  <Text style={s.replyLabel}>YOUR REPLY</Text>
                  <Text style={s.replyText}>{review.response}</Text>
                </View>
              )}

              {!review.response && replyingTo !== review.id && (
                <PressableScale onPress={() => { setReplyingTo(review.id); setReplyText(''); }} style={s.replyBtn}>
                  <Ionicons name="arrow-undo-outline" size={13} color={palette.brand} />
                  <Text style={s.replyBtnText}>Reply once</Text>
                </PressableScale>
              )}

              {replyingTo === review.id && (
                <View style={s.replyCompose}>
                  <TextInput
                    value={replyText}
                    onChangeText={setReplyText}
                    placeholder="You get one reply — make it count."
                    placeholderTextColor={palette.textGhost}
                    style={s.replyInput}
                    multiline
                    autoFocus
                  />
                  <View style={s.replyActions}>
                    <PressableScale onPress={() => setReplyingTo(null)} hitSlop={8}>
                      <Text style={s.replyCancel}>Cancel</Text>
                    </PressableScale>
                    <PressableScale onPress={() => sendReply(review.id)} disabled={!replyText.trim() || sending} hitSlop={8}>
                      <Text style={[s.replySend, !replyText.trim() && { color: palette.textGhost }]}>
                        {sending ? 'Posting…' : 'Post reply'}
                      </Text>
                    </PressableScale>
                  </View>
                </View>
              )}
            </View>
            );
          })}
          {filtered.length === 0 && (
            <EmptyState
              icon="star-outline"
              title="No Reviews Yet"
              subtitle="Complete campaigns to receive reviews from brands."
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
  ratingCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  ratingGrad: { padding: spacing.xl, alignItems: 'center' },
  ratingBig: { fontSize: 48, fontWeight: '900', color: '#fff' },
  starsRow: { flexDirection: 'row', gap: 2, marginTop: spacing.xs },
  ratingCount: { fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: spacing.sm },
  ratingBreakdown: { width: '100%', marginTop: spacing.lg, gap: spacing.xs },
  breakdownRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  breakdownLabel: { fontSize: 11, color: 'rgba(255,255,255,0.5)', width: 24 },
  breakdownBar: { flex: 1, height: 6, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 3, overflow: 'hidden' },
  breakdownFill: { height: 6, backgroundColor: palette.amber, borderRadius: 3 },
  breakdownCount: { fontSize: 11, color: 'rgba(255,255,255,0.5)', width: 16, textAlign: 'right' },
  replyCard: {
    marginTop: spacing.sm, padding: spacing.md,
    backgroundColor: palette.surface, borderRadius: radius.md,
    borderLeftWidth: 2, borderLeftColor: palette.brand,
  },
  replyLabel: { color: palette.textDim, fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  replyText: { color: palette.textMuted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  replyBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: spacing.sm, alignSelf: 'flex-start' },
  replyBtnText: { color: palette.brand, fontSize: 12, fontWeight: '700' },
  replyCompose: { marginTop: spacing.sm, gap: spacing.sm },
  replyInput: {
    backgroundColor: palette.surface, borderRadius: radius.md, padding: spacing.md,
    color: palette.text, fontSize: 14, minHeight: 70, textAlignVertical: 'top',
    borderWidth: 1, borderColor: palette.border,
  },
  replyActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.xl },
  replyCancel: { color: palette.textMuted, fontSize: 13, fontWeight: '600' },
  replySend: { color: palette.brand, fontSize: 13, fontWeight: '700' },
  reviewCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  reviewHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  reviewAvatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  reviewAvatarText: { fontSize: 16, fontWeight: '700' },
  reviewerName: { fontSize: 14, fontWeight: '700', color: palette.text },
  reviewCampaign: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  reviewDate: { fontSize: 10, color: palette.textGhost, marginTop: spacing.xs },
  reviewComment: { fontSize: 13, color: palette.textMuted, lineHeight: 20, marginTop: spacing.md },
});

export default function ReviewsScreen() {
  return (
          <ReviewsScreenContent />
  );
}
