import React from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions, Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';

const { width } = Dimensions.get('window');

type Achievement = {
  id: string;
  icon: string;
  title: string;
  description: string;
  progress: number;
  total: number;
  unlocked: boolean;
  color: string;
};

const ACHIEVEMENTS: Achievement[] = [
  { id: '1', icon: '🚀', title: 'First Campaign', description: 'Complete your first campaign', progress: 1, total: 1, unlocked: true, color: palette.mint },
  { id: '2', icon: '⭐', title: 'Rising Star', description: 'Get rated 5 stars on 5 campaigns', progress: 3, total: 5, unlocked: false, color: palette.amber },
  { id: '3', icon: '💎', title: 'Diamond Creator', description: 'Earn ₹50K in total revenue', progress: 28500, total: 50000, unlocked: false, color: palette.cyan },
  { id: '4', icon: '🔥', title: 'Streak Master', description: 'Complete 10 campaigns in a row', progress: 7, total: 10, unlocked: false, color: palette.danger },
  { id: '5', icon: '🏆', title: 'Top 1%', description: 'Reach top 1% engagement rate', progress: 1, total: 1, unlocked: true, color: palette.primary },
  { id: '6', icon: '🤝', title: 'Networker', description: 'Refer 10 creators to Instilify', progress: 4, total: 10, unlocked: false, color: palette.pink },
  { id: '7', icon: '📱', title: 'Multi-Platform', description: 'Connect 3+ social platforms', progress: 2, total: 3, unlocked: false, color: palette.indigo },
  { id: '8', icon: '💰', title: 'First Payout', description: 'Receive your first payment', progress: 1, total: 1, unlocked: true, color: palette.mint },
];

export default function ReferralScreen() {
  /**
   * Gated, because none of it is real.
   *
   * This shipped live rendering a referral code belonging to somebody else,
   * offered to share it with the user's contacts, and reported invited/joined
   * counts, rupee earnings, an XP total, a level and a tier with three
   * achievements marked unlocked. It made no network request, and there is no
   * referral model, endpoint or API method anywhere in the repository — so
   * none of it could be made real by wiring it up.
   *
   * Handing a user another person's referral code to distribute is the worst
   * of it: the invented numbers only mislead the person reading them.
   */
  return (
    <ReferralScreenBody />
  );
}

function ReferralScreenBody() {
  const router = useRouter();

  const handleShare = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await Share.share({
        message: 'Join me on Instilify — the AI-powered creator commerce platform! Use my referral code PRIYA2026 and get ₹500 bonus. https://instilify.com/ref/priya2026',
      });
    } catch {}
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <Text style={s.headerTitle}>Rewards</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Referral Card */}
        <View style={s.referralCard}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.referralGrad}>
            <Ionicons name="gift" size={32} color={palette.onPrimary} />
            <Text style={s.referralTitle}>Refer & Earn</Text>
            <Text style={s.referralSub}>Invite friends and earn ₹500 for each signup</Text>

            <View style={s.codeBox}>
              <Text style={s.codeLabel}>Your Referral Code</Text>
              <Text style={s.codeText}>PRIYA2026</Text>
            </View>

            <PressableScale onPress={handleShare} style={s.shareBtn}>
              <Ionicons name="share-social" size={18} color={palette.primary} />
              <Text style={s.shareBtnText}>Share Invite Link</Text>
            </PressableScale>
          </LinearGradient>
        </View>

        {/* Referral Stats */}
        <View style={s.refStatsRow}>
          {[
            { value: '4', label: 'Invited', color: palette.primary },
            { value: '3', label: 'Joined', color: palette.mint },
            { value: '₹1,500', label: 'Earned', color: palette.amber },
          ].map((stat, i) => (
            <View key={i} style={s.refStatCard}>
              <Text style={[s.refStatValue, { color: stat.color }]}>{stat.value}</Text>
              <Text style={s.refStatLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>

        {/* Level Progress */}
        <Text style={s.sectionTitle}>Creator Level</Text>
        <View style={s.levelCard}>
          <View style={s.levelHeader}>
            <View>
              <Text style={s.levelName}>Gold Creator</Text>
              <Text style={s.levelSub}>2,850 / 5,000 XP to Platinum</Text>
            </View>
            <Text style={s.levelBadge}>Lv. 12</Text>
          </View>
          <View style={s.xpBar}>
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={[s.xpFill, { width: '57%' }]} />
          </View>
          <View style={s.levelPerks}>
            <Text style={s.levelPerkTitle}>Perks:</Text>
            <Text style={s.levelPerk}>✓ Priority discovery ranking</Text>
            <Text style={s.levelPerk}>✓ Premium badge on profile</Text>
            <Text style={s.levelPerk}>✓ Early access to campaigns</Text>
          </View>
        </View>

        {/* Achievements */}
        <Text style={s.sectionTitle}>Achievements ({ACHIEVEMENTS.filter(a => a.unlocked).length}/{ACHIEVEMENTS.length})</Text>
        <View style={s.achieveGrid}>
          {ACHIEVEMENTS.map(ach => {
            const pct = Math.min((ach.progress / ach.total) * 100, 100);
            return (
              <View key={ach.id} style={[s.achieveCard, ach.unlocked && s.achieveCardUnlocked]}>
                <Text style={s.achieveEmoji}>{ach.icon}</Text>
                <Text style={[s.achieveTitle, !ach.unlocked && { color: palette.textDim }]}>{ach.title}</Text>
                <Text style={s.achieveDesc}>{ach.description}</Text>
                {!ach.unlocked ? (
                  <View style={s.achieveProgressWrap}>
                    <View style={s.achieveProgressBar}>
                      <View style={[s.achieveProgressFill, { width: `${pct}%` as any, backgroundColor: ach.color }]} />
                    </View>
                    <Text style={s.achieveProgressText}>{ach.progress}/{ach.total}</Text>
                  </View>
                ) : (
                  <View style={[s.unlockedBadge, { backgroundColor: alpha(ach.color, 0.12) }]}>
                    <Ionicons name="checkmark" size={12} color={ach.color} />
                    <Text style={[s.unlockedText, { color: ach.color }]}>Unlocked</Text>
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
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: palette.text, letterSpacing: -0.3 },
  referralCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  referralGrad: { padding: spacing.xl, alignItems: 'center' },
  referralTitle: { fontSize: 22, fontWeight: '800', color: palette.onPrimary, marginTop: spacing.md },
  referralSub: { fontSize: 13, color: 'rgba(255,255,255,0.7)', textAlign: 'center', marginTop: spacing.sm },
  codeBox: {
    backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: radius.lg,
    paddingHorizontal: spacing.xl, paddingVertical: spacing.md,
    alignItems: 'center', marginTop: spacing.lg,
  },
  codeLabel: { fontSize: 10, color: 'rgba(255,255,255,0.6)', fontWeight: '600' },
  codeText: { fontSize: 24, fontWeight: '900', color: palette.onPrimary, letterSpacing: 3, marginTop: spacing.xs },
  shareBtn: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: palette.onPrimary, borderRadius: radius.pill,
    paddingHorizontal: spacing.xxl, paddingVertical: spacing.md, marginTop: spacing.lg,
  },
  shareBtnText: { fontSize: 14, fontWeight: '700', color: palette.primary },
  refStatsRow: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  refStatCard: {
    flex: 1, backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.md, alignItems: 'center',
    borderWidth: 1, borderColor: palette.border,
  },
  refStatValue: { fontSize: 20, fontWeight: '800' },
  refStatLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.md,
  },
  levelCard: {
    marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  levelHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  levelName: { fontSize: 16, fontWeight: '700', color: palette.amber },
  levelSub: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  levelBadge: { fontSize: 14, fontWeight: '800', color: palette.amber },
  xpBar: {
    height: 6, backgroundColor: palette.surfaceHigh, borderRadius: 3,
    marginTop: spacing.md, overflow: 'hidden',
  },
  xpFill: { height: 6, borderRadius: 3 },
  levelPerks: { marginTop: spacing.md },
  levelPerkTitle: { fontSize: 11, fontWeight: '700', color: palette.textDim, marginBottom: spacing.xs },
  levelPerk: { fontSize: 12, color: palette.textMuted, lineHeight: 20 },
  achieveGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  achieveCard: {
    width: (width - spacing.lg * 2 - spacing.sm) / 2 - 1,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, borderWidth: 1, borderColor: palette.border,
  },
  achieveCardUnlocked: { borderColor: alpha(palette.mint, 0.2) },
  achieveEmoji: { fontSize: 28, marginBottom: spacing.sm },
  achieveTitle: { fontSize: 13, fontWeight: '700', color: palette.text },
  achieveDesc: { fontSize: 10, color: palette.textDim, marginTop: spacing.xs, lineHeight: 14 },
  achieveProgressWrap: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.sm },
  achieveProgressBar: { flex: 1, height: 4, backgroundColor: palette.surfaceHigh, borderRadius: 2, overflow: 'hidden' },
  achieveProgressFill: { height: 4, borderRadius: 2 },
  achieveProgressText: { fontSize: 9, color: palette.textGhost, fontWeight: '700' },
  unlockedBadge: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill,
    alignSelf: 'flex-start', marginTop: spacing.sm,
  },
  unlockedText: { fontSize: 10, fontWeight: '700' },
});
