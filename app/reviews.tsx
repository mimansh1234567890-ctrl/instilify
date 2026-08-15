import React, { useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { notReady } from '@/lib/actions';
import { FeatureGate } from '@/components/FeatureGate';

const { width } = Dimensions.get('window');

type Review = {
  id: string;
  reviewer: string;
  role: 'brand' | 'creator';
  campaign: string;
  rating: number;
  comment: string;
  date: string;
  helpful: number;
  tags: string[];
};

const REVIEWS: Review[] = [
  { id: '1', reviewer: 'Nike India', role: 'brand', campaign: 'Summer Fashion', rating: 5, comment: 'Exceptional content quality and creativity. Delivered ahead of schedule with outstanding engagement metrics. Would definitely collaborate again!', date: '2026-08-05', helpful: 24, tags: ['On Time', 'Creative', 'Professional'] },
  { id: '2', reviewer: 'Samsung', role: 'brand', campaign: 'Tech Review', rating: 4, comment: 'Great technical knowledge and authentic review style. Minor delays on revision but final output was excellent.', date: '2026-08-01', helpful: 18, tags: ['Technical', 'Authentic'] },
  { id: '3', reviewer: "L'Oréal", role: 'brand', campaign: 'Beauty Series', rating: 5, comment: 'Perfect understanding of our brand voice. The content performed 3x above benchmark. Highly recommend!', date: '2026-07-28', helpful: 31, tags: ['Brand Aligned', 'High Performance', 'Creative'] },
  { id: '4', reviewer: 'Priya Sharma', role: 'creator', campaign: 'Adidas Fitness', rating: 4, comment: 'Clear brief and responsive team. Payment was processed quickly. Brief could have been more detailed initially.', date: '2026-07-20', helpful: 12, tags: ['Clear Brief', 'Fast Payment'] },
  { id: '5', reviewer: 'Rahul Tech', role: 'creator', campaign: 'Riot Gaming', rating: 3, comment: 'Multiple revision rounds were challenging. Product was great but the review process needs improvement.', date: '2026-07-15', helpful: 8, tags: ['Many Revisions'] },
  { id: '6', reviewer: 'Swiggy', role: 'brand', campaign: 'Food Campaign', rating: 5, comment: 'The food content was mouth-watering! Amazing visual storytelling and engagement was through the roof.', date: '2026-07-10', helpful: 22, tags: ['Visual', 'Engaging', 'On Time'] },
];

function ReviewsScreenContent() {
  const router = useRouter();
  const [filter, setFilter] = useState<'all' | 'brand' | 'creator'>('all');

  const filtered = filter === 'all' ? REVIEWS : REVIEWS.filter(r => r.role === filter);
  const avgRating = (REVIEWS.reduce((sum, r) => sum + r.rating, 0) / REVIEWS.length).toFixed(1);
  const fiveStars = REVIEWS.filter(r => r.rating === 5).length;

  const renderStars = (rating: number) => {
    return Array.from({ length: 5 }, (_, i) => (
      <Ionicons key={i} name={i < rating ? 'star' : 'star-outline'} size={12} color={i < rating ? palette.amber : palette.textGhost} />
    ));
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Reviews</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Rating Summary */}
        <View style={s.ratingCard}>
          <LinearGradient colors={['#1a1a3e', '#2d1b69']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.ratingGrad}>
            <Text style={s.ratingBig}>{avgRating}</Text>
            <View style={s.starsRow}>{renderStars(Math.round(parseFloat(avgRating)))}</View>
            <Text style={s.ratingCount}>{REVIEWS.length} reviews</Text>
            <View style={s.ratingBreakdown}>
              {[5, 4, 3, 2, 1].map(star => {
                const count = REVIEWS.filter(r => r.rating === star).length;
                const pct = (count / REVIEWS.length) * 100;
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

        {/* Filters */}
        <View style={s.filterRow}>
          {[
            { key: 'all' as const, label: 'All Reviews' },
            { key: 'brand' as const, label: 'From Brands' },
            { key: 'creator' as const, label: 'From Creators' },
          ].map(f => (
            <TouchableOpacity key={f.key} onPress={() => setFilter(f.key)} style={[s.filterChip, filter === f.key && s.filterChipActive]}>
              <Text style={[s.filterText, filter === f.key && s.filterTextActive]}>{f.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Reviews */}
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
          {filtered.map(review => (
            <View key={review.id} style={s.reviewCard}>
              <View style={s.reviewHeader}>
                <View style={[s.reviewAvatar, { backgroundColor: alpha(review.role === 'brand' ? palette.primary : palette.pink, 0.15) }]}>
                  <Text style={[s.reviewAvatarText, { color: review.role === 'brand' ? palette.primary : palette.pink }]}>
                    {review.reviewer[0]}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.reviewerName}>{review.reviewer}</Text>
                  <Text style={s.reviewCampaign}>{review.campaign}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <View style={s.starsRow}>{renderStars(review.rating)}</View>
                  <Text style={s.reviewDate}>{review.date}</Text>
                </View>
              </View>
              <Text style={s.reviewComment}>{review.comment}</Text>
              <View style={s.reviewFooter}>
                <View style={s.tagsRow}>
                  {review.tags.map((tag, i) => (
                    <View key={i} style={s.tag}>
                      <Text style={s.tagText}>{tag}</Text>
                    </View>
                  ))}
                </View>
                <TouchableOpacity onPress={() => notReady('Mark helpful')} style={s.helpfulBtn}>
                  <Ionicons name="thumbs-up-outline" size={12} color={palette.textDim} />
                  <Text style={s.helpfulText}>{review.helpful}</Text>
                </TouchableOpacity>
              </View>
            </View>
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
  ratingCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  ratingGrad: { padding: spacing.xl, alignItems: 'center' },
  ratingBig: { fontSize: 48, fontWeight: '900', color: '#fff' },
  starsRow: { flexDirection: 'row', gap: 2, marginTop: 4 },
  ratingCount: { fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: spacing.sm },
  ratingBreakdown: { width: '100%', marginTop: spacing.lg, gap: 4 },
  breakdownRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  breakdownLabel: { fontSize: 11, color: 'rgba(255,255,255,0.5)', width: 24 },
  breakdownBar: { flex: 1, height: 6, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 3, overflow: 'hidden' },
  breakdownFill: { height: 6, backgroundColor: palette.amber, borderRadius: 3 },
  breakdownCount: { fontSize: 11, color: 'rgba(255,255,255,0.5)', width: 16, textAlign: 'right' },
  filterRow: { flexDirection: 'row', paddingHorizontal: spacing.lg, gap: spacing.sm, marginBottom: spacing.lg },
  filterChip: { flex: 1, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: palette.surfaceRaised, alignItems: 'center', borderWidth: 1, borderColor: palette.border },
  filterChipActive: { backgroundColor: alpha(palette.primary, 0.15), borderColor: palette.primary },
  filterText: { fontSize: 12, fontWeight: '600', color: palette.textDim },
  filterTextActive: { color: palette.primary },
  reviewCard: { backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border },
  reviewHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  reviewAvatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  reviewAvatarText: { fontSize: 16, fontWeight: '700' },
  reviewerName: { fontSize: 14, fontWeight: '700', color: palette.text },
  reviewCampaign: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  reviewDate: { fontSize: 10, color: palette.textGhost, marginTop: 4 },
  reviewComment: { fontSize: 13, color: palette.textMuted, lineHeight: 20, marginTop: spacing.md },
  reviewFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.md },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  tag: { backgroundColor: alpha(palette.primary, 0.08), paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  tagText: { fontSize: 9, fontWeight: '600', color: palette.primary },
  helpfulBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4 },
  helpfulText: { fontSize: 11, color: palette.textDim },
});

/**
 * Gated: this screen renders invented figures. See `lib/features.ts`.
 */
export default function ReviewsScreen() {
  return (
    <FeatureGate feature="mockReviews">
      <ReviewsScreenContent />
    </FeatureGate>
  );
}
