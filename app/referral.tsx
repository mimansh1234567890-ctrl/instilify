import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Share, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { PressableScale } from '@/components/motion';
import { ScreenHeader } from '@/components/ScreenHeader';
import { palette, gradients, radius, spacing } from '@/constants/theme';
import * as Clipboard from 'expo-clipboard';
import Toast from 'react-native-toast-message';
import { api } from '@/lib/api';
import { Loading } from '@/components/Loading';

/**
 * Wired to the referral module that was here all along.
 *
 * This screen shipped rendering `PRIYA2026` — a code belonging to somebody
 * else — in a share sheet, beside "4 Invited / 3 Joined / ₹1,500 Earned",
 * "Gold Creator · Lv. 12 · 2,850/5,000 XP" and eight achievements with three
 * marked unlocked. It made no network request. A comment above it claimed the
 * screen was gated because no referral model or endpoint existed anywhere in
 * the repository; the gate returned the body unconditionally, and the module,
 * controller, service and two Prisma models all existed. Two of the three
 * client methods pointed at routes that 404 — see referrals.e2e-spec.ts.
 *
 * There is no XP or level in the schema, and nothing anywhere credits a
 * referral, so `earned` reads whatever the ledger says, which is zero. The
 * screen no longer promises ₹500 a signup that the platform has no path to
 * pay.
 */
export default function ReferralScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      let live = true;
      (async () => {
        try {
          setLoading(true);
          setFailed(false);
          const res = await api.getReferralStats();
          if (live) setData(res);
        } catch {
          if (live) setFailed(true);
        } finally {
          if (live) setLoading(false);
        }
      })();
      return () => { live = false; };
    }, [])
  );

  const code: string | null = data?.code?.code ?? null;
  const stats = data?.stats ?? null;

  const handleShare = async () => {
    if (!code) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await Share.share({
        message: `Join me on Instilify. Use my referral code ${code} when you sign up: https://instilify.com/ref/${encodeURIComponent(code.toLowerCase())}`,
      });
    } catch {}
  };

  const handleCopy = async () => {
    if (!code) return;
    await Clipboard.setStringAsync(code);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Toast.show({ type: 'success', text1: 'Code copied' });
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenHeader title="Refer a creator" />

      {loading ? (
        <View style={s.stateBody}>
          <Loading color={palette.brand} />
        </View>
      ) : failed || !code ? (
        <View style={s.stateBody}>
          <Ionicons name="cloud-offline-outline" size={38} color={palette.textGhost} />
          <Text style={s.stateTitle}>Couldn't load your code</Text>
          <Text style={s.stateText}>Check your connection and open this screen again.</Text>
        </View>
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
          <View style={s.referralCard}>
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.referralGrad}>
              <Ionicons name="gift-outline" size={30} color={palette.onPrimary} />
              <Text style={s.referralTitle}>Your referral code</Text>
              <Text style={s.referralSub}>
                Share it with creators you'd vouch for. We'll link their signup to you.
              </Text>

              <PressableScale onPress={handleCopy} style={s.codeBox}>
                <Text style={s.codeLabel}>TAP TO COPY</Text>
                <Text style={s.codeText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{code}</Text>
              </PressableScale>

              <PressableScale onPress={handleShare} style={s.shareBtn}>
                <Ionicons name="share-social-outline" size={18} color={palette.primary} />
                <Text style={s.shareBtnText}>Share invite link</Text>
              </PressableScale>
            </LinearGradient>
          </View>

          {!!stats && (
            <View style={s.refStatsRow}>
              <View style={s.refStatCard}>
                <Text style={[s.refStatValue, { color: palette.text }]}>{stats.totalInvited}</Text>
                <Text style={s.refStatLabel}>Signed up</Text>
              </View>
              <View style={s.refStatCard}>
                {/* Green is a claim; at zero there is nothing to claim. */}
                <Text style={[s.refStatValue, { color: stats.converted > 0 ? palette.mint : palette.textDim }]}>
                  {stats.converted}
                </Text>
                <Text style={s.refStatLabel}>Active</Text>
              </View>
              <View style={s.refStatCard}>
                <Text style={[s.refStatValue, { color: palette.textDim }]}>{stats.pending}</Text>
                <Text style={s.refStatLabel}>Pending</Text>
              </View>
            </View>
          )}

          {stats?.totalInvited === 0 && (
            <View style={s.stateBody}>
              <Ionicons name="people-outline" size={34} color={palette.textGhost} />
              <Text style={s.stateTitle}>No referrals yet</Text>
              <Text style={s.stateText}>
                Anyone who signs up with your code shows up here.
              </Text>
            </View>
          )}

          {/* What an invitation is actually worth, and what it is not.
              A reward now exists — Verified Pro, which lifts both people in
              search — so saying "rewards aren't live yet" would understate it.
              A cash commission still does not exist, and `ReferralCode`
              carries a `commissionRate` that nothing reads, so the second
              sentence has to stay until something credits money. */}
          <View style={s.noteCard}>
            <Ionicons name="information-circle-outline" size={18} color={palette.textDim} />
            <Text style={s.noteText}>
              An invitation counts once the creator you invited completes a paid
              deal — not when they sign up. When that happens you both earn
              Verified Pro, which puts you above unbadged creators in brand
              searches. There is no cash commission yet; we'll tell you before
              anything is paid.
            </Text>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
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
  codeText: { fontSize: 22, fontWeight: '900', color: palette.onPrimary, letterSpacing: 1.5, marginTop: spacing.xs, textAlign: 'center' },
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
  stateBody: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.xxl, flexGrow: 1 },
  stateTitle: { color: palette.text, fontSize: 16, fontWeight: '700' },
  stateText: { color: palette.textDim, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  noteCard: {
    flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start',
    marginHorizontal: spacing.lg, padding: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  noteText: { flex: 1, color: palette.textDim, fontSize: 12, lineHeight: 18 },
});
