import React, { useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { PressableScale } from '@/components/motion';
import { api, type ReportReason } from '@/lib/api';
import { confirm } from '@/lib/confirm';
import { ReportSheet } from '@/components/ReportSheet';
import { useServerData } from '@/lib/useServerData';
import { fromMinor } from '@/lib/money';
import { showToast } from '@/components/Toast';

/** 1_200_000 -> "1.2M". Follower counts read badly with digit grouping. */
function compactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { moneyShort } from '../lib/money';
import { useRole } from '@/lib/useRole';
import { useAuth } from '@/lib/auth';
import { ScreenTitle } from '@/components/ScreenTitle';

const { width } = Dimensions.get('window');

export default function CreatorDetailScreen() {
  const { canInvite } = useRole();
  const { user } = useAuth();
  const router = useRouter();
  const { id } = useLocalSearchParams();

  /**
   * The creator this screen was asked for.
   *
   * It ignored the route id and rendered Priya Sharma to everyone — the same
   * shape of bug campaign detail had. Counts that the API cannot answer yet
   * are left out rather than invented, so nothing here is a number nobody
   * measured.
   *
   * Response time was on that list and is no longer: the timestamps existed
   * the whole time and nothing read them. See the reliability fetch below.
   */
  const { data: remote } = useServerData(
    () => api.getUser(String(id)) as Promise<any>,
    null as any,
  );
  const p = remote?.creatorProfile;

  /**
   * The reputation and reviews, which are the whole point of a profile.
   *
   * Both are computed from settled deals — a released escrow, an approved
   * milestone, a review that required both. Nothing here can be moved by
   * anything other than work that actually happened.
   */
  const { data: rep } = useServerData(
    () => (id ? api.getReputation(String(id)) : Promise.resolve(null as any)),
    null as any,
  );
  const { data: reviews } = useServerData(
    () => (id ? (api.getReviews(String(id)) as Promise<any[]>) : Promise.resolve([])),
    [] as any[],
  );

  /**
   * What working with them is actually like.
   *
   * The comment above says response time was "a number nobody measured". It
   * was being measured all along — `Offer.createdAt` and `Offer.respondedAt`
   * are both written on every offer — and nothing had ever read the two
   * together. Same for `Milestone.revisionCount`.
   *
   * The on-time figure the endpoint also returns is deliberately not shown
   * here. "Track record" below already answers on-time, from a different
   * definition — it asks whether the brand *approved* by the due date, this
   * asks whether the creator *submitted* by it — and two on-time percentages
   * disagreeing on one profile is worse than one. That definition also carries
   * a quarter of the reputation score, so which of the two is right is a
   * product decision and not a rendering one.
   */
  const { data: reliability } = useServerData(
    () => (id ? api.getReliability(String(id)) : Promise.resolve(null as any)),
    null as any,
  );

  const [savedHere, setSavedHere] = useState(false);
  const toggleSave = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (savedHere) {
        await api.unsaveCreator(String(id));
        setSavedHere(false);
        showToast('info', 'Removed from saved');
      } else {
        await api.saveCreator(String(id));
        setSavedHere(true);
        showToast('success', 'Saved', 'Rebook them from Saved Creators.');
      }
    } catch (err) {
      // Creators get a 403 here; that is the endpoint being brand-only, not a
      // failure worth alarming anyone about.
      showToast('error', 'Could not save', err instanceof Error ? err.message : undefined);
    }
  };

  const creator = {
    id: remote?.id ?? '',
    name: remote?.name ?? '',
    handle: remote?.handle ? `@${remote.handle}` : '',
    bio: remote?.bio ?? '',
    verified: Boolean(remote?.verified),
    totalFollowers: p?.totalFollowers ? compactCount(p.totalFollowers) : '—',
    avgEngagement: p?.avgEngagement != null ? `${p.avgEngagement}%` : '—',
    ratePerPost: p?.ratePerPost != null ? fromMinor(Number(p.ratePerPost)) : 0,
    location: [p?.locationCity, p?.locationCountry].filter(Boolean).join(', ') || '—',
    platforms: [
      p?.instagramHandle && { name: 'Instagram', followers: p.instagramHandle, icon: 'logo-instagram' },
      p?.youtubeHandle && { name: 'YouTube', followers: p.youtubeHandle, icon: 'logo-youtube' },
      p?.tiktokHandle && { name: 'TikTok', followers: p.tiktokHandle, icon: 'logo-tiktok' },
    ].filter(Boolean) as { name: string; followers: string; icon: string }[],
    categories: [p?.niche, p?.category].filter(Boolean) as string[],
  };

  /**
   * Reporting and blocking, behind one control.
   *
   * Two separate buttons in a profile header would put "block" one mis-tap
   * from "save", so both live inside one sheet. Not an action sheet, which is
   * iOS-only — the hole `lib/confirm.ts` was written to close — but the
   * report sheet itself, with blocking offered above the reasons as the
   * faster remedy that needs nobody's approval.
   */
  const [reporting, setReporting] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);

  const openSafety = () => setReporting(true);

  const doBlock = async () => {
    setReporting(false);
    const ok = await confirm({
      title: `Block ${creator.name}?`,
      message:
        'Neither of you will be able to message the other. You can undo this from Privacy settings.',
      confirmLabel: 'Block',
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.blockUser(creator.id);
      showToast('success', 'Blocked', 'Messages between you are turned off.');
    } catch (err) {
      /*
       * The refusal that matters is the escrow one, and its message explains
       * what to do instead. Showing the server's sentence rather than a
       * generic failure is the whole reason it was written carefully.
       */
      showToast(
        'error',
        'Could not block',
        err instanceof Error ? err.message : 'Try again.',
      );
    }
  };

  const sendReport = async (reason: ReportReason, detail: string) => {
    setSendingReport(true);
    try {
      const res = await api.reportUser(creator.id, { reason, detail });
      setReporting(false);
      showToast('success', 'Report sent', res.acknowledgement);
    } catch (err) {
      showToast('error', 'Could not send', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSendingReport(false);
    }
  };

  /** Opens a real conversation with this creator. */
  const message = async () => {
    if (!creator.id) return;
    try {
      const convo: any = await api.createConversation(creator.id);
      router.push({ pathname: '/conversation', params: { id: convo.id, name: creator.name } });
    } catch (err) {
      showToast('error', 'Could not open chat', err instanceof Error ? err.message : 'Try again.');
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      <ScreenTitle hidden>Creator profile</ScreenTitle>
      {/* Header */}
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <View style={s.headerActions}>
          <PressableScale onPress={toggleSave} style={s.backBtn} accessibilityLabel="Save creator" hitSlop={4}>
            <Ionicons name="bookmark-outline" size={20} color={palette.text} />
          </PressableScale>
          {/* Never on your own profile — reporting yourself is refused by the
              server, and offering it would only be a control that fails. */}
          {creator.id && creator.id !== user?.id ? (
            <PressableScale
              onPress={openSafety}
              style={s.backBtn}
              accessibilityLabel="Report or block this account"
              hitSlop={4}
            >
              <Ionicons name="ellipsis-horizontal" size={20} color={palette.text} />
            </PressableScale>
          ) : null}
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Profile Header */}
        <View style={s.profileHeader}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatarGrad}>
            <Text style={s.avatarText}>{creator.name[0]}</Text>
          </LinearGradient>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md }}>
            <Text style={s.profileName}>{creator.name}</Text>
            {!!creator.verified && <Ionicons name="checkmark-circle" size={18} color={palette.mint} />}
          </View>
          <Text style={s.profileHandle}>{creator.handle}</Text>
          <Text style={s.profileBio}>{creator.bio}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 6 }}>
            <Ionicons name="location-outline" size={14} color={palette.textDim} />
            <Text style={s.profileLocation}>{creator.location}</Text>
          </View>
        </View>

        {/* Stats */}
        <View style={s.statsRow}>
          {[
            { value: creator.totalFollowers, label: 'Followers', color: palette.primary },
            { value: creator.avgEngagement, label: 'Engagement', color: palette.mint },
            { value: moneyShort(creator.ratePerPost), label: 'Per Post', color: palette.amber },
          ].map((stat, i) => (
            <View key={i} style={s.statCard}>
              <Text style={[s.statValue, { color: stat.color }]}>{stat.value}</Text>
              <Text style={s.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>

        {/* Action Buttons */}
        <View style={s.actionRow}>
          {/* Only a brand can send one, and only to somebody else.
              `canInvite` existed and was never read, so a creator browsing
              another creator — or their own profile — was offered a button
              whose only possible outcome was a 403. Authorisation is enforced
              server-side either way; this is about not offering an action that
              cannot work. */}
          {canInvite && creator.id !== user?.id ? (
            <PressableScale
              onPress={() =>
                router.push({
                  pathname: '/send-proposal',
                  params: { creatorId: creator.id, creatorName: creator.name },
                })
              }
              style={{ flex: 1 }}>
              <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.primaryBtn}>
                <Ionicons name="send" size={16} color={palette.onPrimary} />
                <Text style={s.primaryBtnText}>Send Offer</Text>
              </LinearGradient>
            </PressableScale>
          ) : null}
          <PressableScale onPress={message} style={canInvite ? s.secondaryBtn : [s.secondaryBtn, { flex: 1 }]} hitSlop={4} accessibilityLabel="Message this creator">
            <Ionicons name="chatbubble-outline" size={18} color={palette.primary} />
          </PressableScale>
        </View>

        {/* Platforms */}
        <Text style={s.sectionTitle}>Platforms</Text>
        <View style={s.platformRow}>
          {creator.platforms.map((p, i) => (
            <View key={i} style={s.platformCard}>
              <Ionicons name={p.icon as any} size={22} color={palette.primary} />
              <Text style={s.platformName}>{p.name}</Text>
              <Text style={s.platformFollowers}>{p.followers}</Text>
            </View>
          ))}
        </View>

        {/* Categories */}
        <Text style={s.sectionTitle}>Categories</Text>
        <View style={s.tagRow}>
          {creator.categories.map(cat => (
            <View key={cat} style={s.tag}>
              <Text style={s.tagText}>{cat}</Text>
            </View>
          ))}
        </View>

        {/* Performance and "Brands Worked With" used to sit here as four
            invented figures — 24 campaigns, 98% completion, 2h response, 4.9
            rating — and five brand chips. Nothing measured any of them, so
            they were removed rather than fabricated. They are back now that
            they are computed from settled deals: every number below has a row
            behind it, and a creator with no history is shown as unrated
            rather than given a midpoint. */}
        {!!rep && (
          <View style={s.repSection}>
            <View style={s.repHead}>
              <Text style={s.sectionTitle}>Track record</Text>
              {!!rep.rated && (
                <PressableScale
                  onPress={() => router.push({ pathname: '/creator-score', params: { userId: creator.id } })}
                  hitSlop={6}>
                  <Text style={s.repScore}>{rep.score}</Text>
                </PressableScale>
              )}
            </View>

            {!rep.rated ? (
              <Text style={s.repUnrated}>
                No completed campaigns on Instilify yet, so there is nothing to score.
              </Text>
            ) : (
              <View style={s.repGrid}>
                <RepFact label="Campaigns completed" value={rep.history.campaignsCompleted} />
                <RepFact label="Brands worked with" value={rep.history.distinctBrands} />
                <RepFact label="Brands who rebooked" value={rep.history.repeatBrands} />
                <RepFact
                  label="Delivered on time"
                  value={
                    rep.history.milestonesDelivered > 0
                      ? `${rep.history.milestonesOnTime}/${rep.history.milestonesDelivered}`
                      : '—'
                  }
                />
                <RepFact label="Average rating" value={rep.history.averageRating ?? '—'} />
                <RepFact label="Disputes" value={rep.history.disputes} />
              </View>
            )}
          </View>
        )}

        {/* Two figures no follower count answers, and the only ones here that
            describe the experience of working with somebody rather than the
            size of their audience. Both are medians over settled records, and
            both say so when there are too few to be typical — a creator with
            one deal is shown as unknown, never as fast or slow. */}
        {!!reliability && (
          <View style={s.repSection}>
            <Text style={s.sectionTitle}>Working with them</Text>
            <View style={s.repGrid}>
              <RepFact
                label={
                  reliability.replyHours.value !== null
                    ? `Typical reply · ${reliability.replyHours.samples} offers`
                    : 'Typical reply'
                }
                value={
                  reliability.replyHours.value !== null
                    ? reliability.replyHours.value < 1
                      ? `${Math.round(reliability.replyHours.value * 60)}m`
                      : `${reliability.replyHours.value}h`
                    : '—'
                }
              />
              <RepFact
                label={
                  reliability.revisions.value !== null
                    ? `Revision rounds · ${reliability.revisions.samples} milestones`
                    : 'Revision rounds'
                }
                value={reliability.revisions.value ?? '—'}
              />
            </View>

            {/* The reason a figure is missing, in the creator's favour: "no
                answered offers yet" is a fact about a new account, not a
                complaint about a slow one. */}
            {reliability.replyHours.reason ? (
              <Text style={s.repUnrated}>{reliability.replyHours.reason}</Text>
            ) : null}
            {reliability.revisions.reason &&
            reliability.revisions.reason !== reliability.replyHours.reason ? (
              <Text style={s.repUnrated}>{reliability.revisions.reason}</Text>
            ) : null}
          </View>
        )}

        {reviews.length > 0 && (
          <View style={s.repSection}>
            <Text style={s.sectionTitle}>What brands said</Text>
            {reviews.map((r: any) => (
              <View key={r.id} style={s.review}>
                <View style={s.reviewHead}>
                  <Text style={s.reviewer}>{r.reviewer?.name ?? 'A brand'}</Text>
                  <View style={s.stars}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Ionicons
                        key={n}
                        name={n <= r.rating ? 'star' : 'star-outline'}
                        size={12}
                        color={n <= r.rating ? palette.amber : palette.textGhost}
                      />
                    ))}
                  </View>
                </View>
                {!!r.campaign?.title && <Text style={s.reviewCampaign}>{r.campaign.title}</Text>}
                {!!r.comment && <Text style={s.reviewText}>{r.comment}</Text>}
                {!!r.response && (
                  <View style={s.reply}>
                    <Text style={s.replyLabel}>Their reply</Text>
                    <Text style={s.reviewText}>{r.response}</Text>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <ReportSheet
        visible={reporting}
        subjectName={creator.name || 'this account'}
        submitting={sendingReport}
        onSubmit={sendReport}
        onBlock={doBlock}
        onCancel={() => setReporting(false)}
      />
    </SafeAreaView>
  );
}

function RepFact({ label, value }: { label: string; value: number | string }) {
  return (
    <View style={s.repFact}>
      <Text style={s.repFactValue}>{value}</Text>
      <Text style={s.repFactLabel}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.bg },
  repSection: { paddingHorizontal: spacing.lg, marginTop: spacing.xl },
  repHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  repScore: { color: palette.mint, fontSize: 22, fontWeight: '800' },
  repUnrated: { color: palette.textDim, fontSize: 13, lineHeight: 20, marginTop: 6 },
  repGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: 10 },
  repFact: { width: '47%', padding: spacing.md, borderRadius: radius.md, backgroundColor: palette.surfaceRaised },
  repFactValue: { color: palette.text, fontSize: 19, fontWeight: '800' },
  repFactLabel: { color: palette.textDim, fontSize: 11, marginTop: 2 },
  review: { padding: 14, borderRadius: radius.md, backgroundColor: palette.surfaceRaised, marginTop: 10 },
  reviewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reviewer: { color: palette.text, fontSize: 14, fontWeight: '700' },
  stars: { flexDirection: 'row', gap: 2 },
  reviewCampaign: { color: palette.textDim, fontSize: 12, marginTop: 2 },
  reviewText: { color: palette.textMuted, fontSize: 13, lineHeight: 20, marginTop: 6 },
  reply: { marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
  replyLabel: { color: palette.textDim, fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  profileHeader: { alignItems: 'center', paddingHorizontal: spacing.lg },
  avatarGrad: {
    width: 80, height: 80, borderRadius: 40,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 32, fontWeight: '800', color: palette.onPrimary },
  profileName: { fontSize: 22, fontWeight: '800', color: palette.text },
  profileHandle: { fontSize: 14, color: palette.textDim, marginTop: 2 },
  profileBio: { fontSize: 13, color: palette.textMuted, textAlign: 'center', lineHeight: 20, marginTop: spacing.sm, paddingHorizontal: spacing.xl },
  profileLocation: { fontSize: 12, color: palette.textDim },
  statsRow: {
    flexDirection: 'row', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginTop: spacing.xl,
  },
  statCard: {
    flex: 1, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.md, alignItems: 'center',
    borderWidth: 1, borderColor: palette.border,
  },
  statValue: { fontSize: 16, fontWeight: '800' },
  statLabel: { fontSize: 10, color: palette.textDim, marginTop: 2 },
  actionRow: {
    flexDirection: 'row', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginTop: spacing.lg,
  },
  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    paddingVertical: 14, borderRadius: radius.lg,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '700', color: palette.onPrimary },
  secondaryBtn: {
    width: 48, height: 48, borderRadius: radius.lg,
    backgroundColor: alpha(palette.primary, 0.12),
    alignItems: 'center', justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.lg, marginTop: spacing.xl, marginBottom: spacing.md,
  },
  platformRow: {
    flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg,
  },
  platformCard: {
    flex: 1, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.md, alignItems: 'center',
    borderWidth: 1, borderColor: palette.border,
  },
  platformName: { fontSize: 11, color: palette.textDim, marginTop: 6 },
  platformFollowers: { fontSize: 14, fontWeight: '700', color: palette.text, marginTop: 2 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
  tag: {
    paddingHorizontal: spacing.md, paddingVertical: 6,
    backgroundColor: alpha(palette.primary, 0.1), borderRadius: radius.pill,
  },
  tagText: { fontSize: 12, fontWeight: '600', color: palette.primaryLight },
  perfGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  perfItem: {
    width: (width - spacing.lg * 2 - spacing.sm) / 2 - 1,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, alignItems: 'center', borderWidth: 1, borderColor: palette.border,
  },
  perfValue: { fontSize: 18, fontWeight: '800', color: palette.text, marginTop: spacing.sm },
  perfLabel: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  brandChip: {
    paddingHorizontal: 14, paddingVertical: spacing.sm,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.pill,
    borderWidth: 1, borderColor: palette.border,
  },
  brandChipText: { fontSize: 12, fontWeight: '600', color: palette.textMuted },
});
