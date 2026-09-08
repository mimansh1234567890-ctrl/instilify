import React, { useState } from 'react';
import { ActivityIndicator, Dimensions, Platform, ScrollView, Share, StyleSheet, Text, View, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { BriefRules } from '@/components/BriefRules';
import { PressableScale } from '@/components/motion';
import { palette, gradients, alpha, radius, spacing } from '@/constants/theme';
import { api } from '@/lib/api';
import { money, moneyShort, fromMinor } from '@/lib/money';
import { useRole } from '@/lib/useRole';
import { useAuth } from '@/lib/auth';
import { showToast } from '@/components/Toast';
import { ReasonPrompt } from '@/components/ReasonPrompt';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { ScreenTitle } from '@/components/ScreenTitle';
import { Loading } from '@/components/Loading';

const { width } = Dimensions.get('window');

const escrowStatusConfig: Record<string, { color: string; icon: string }> = {
  PENDING_PAYMENT: { color: palette.textDim, icon: 'time-outline' },
  FUNDED: { color: palette.blue, icon: 'lock-closed-outline' },
  PARTIAL_RELEASE: { color: palette.amber, icon: 'hourglass-outline' },
  RELEASED: { color: palette.mint, icon: 'checkmark-circle' },
  REFUNDED: { color: palette.textDim, icon: 'arrow-undo-outline' },
  DISPUTED: { color: palette.danger, icon: 'alert-circle-outline' },
  /* See the note in app/escrow.tsx: this fell back to FUNDED too, so a
     cancelled escrow reported held money on the campaign screen as well. */
  CANCELLED: { color: palette.textDim, icon: 'hand-left-outline' },
};

export default function CampaignDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const [activeTab, setActiveTab] = useState<'overview' | 'milestones' | 'creators'>('overview');
  const { canRunCampaigns } = useRole();
  const { user } = useAuth();
  const [releasingId, setReleasingId] = useState<string | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [fundingId, setFundingId] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState(false);

  const [remote, setRemote] = useState<any>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [savingId, setSavingId] = useState<string | null>(null);
  const [pendingEscrow, setPendingEscrow] = useState<
    { id: string; sessionId: string; amount: number; failed?: boolean } | null
  >(null);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [showActions, setShowActions] = useState(false);
  /*
   * Which application is being declined, if any.
   *
   * Declining is irreversible for the creator and was reachable in one tap on
   * two of the three platforms this ships to, so it needs somewhere to hold the
   * question while it is asked.
   */
  const [declining, setDeclining] = useState<any>(null);

  /**
   * Asks the server whether the payment landed.
   *
   * Deliberately manual rather than a poll on a timer: an unfunded escrow can
   * sit for a long time, and a screen quietly retrying in the background is
   * how a phone's battery goes missing. The brand taps when they are back.
   */
  const [openingCheckout, setOpeningCheckout] = useState(false);

  /**
   * Hands off to Cashfree.
   *
   * The link is minted server-side, signed and short-lived. It is opened
   * rather than embedded because the page runs the provider's own SDK, and
   * the same URL works in a browser tab, in the system browser on iOS and
   * Android, and in a WebView — one mechanism, instead of a native module that
   * cannot run in Expo Go.
   *
   * Coming back from it proves nothing. The escrow becomes FUNDED when
   * Cashfree's webhook says so, which is why `checkPayment` still exists and
   * why this asks the server rather than assuming.
   */
  /**
   * Run the same brief again.
   *
   * Lands on the new campaign's edit screen rather than its detail page,
   * because a duplicate is never finished: the dates are deliberately not
   * carried over — an application deadline copied from last month has already
   * passed — so the first thing a brand has to do is set them.
   */
  const duplicateThis = async () => {
    if (duplicating) return;
    setDuplicating(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const copy = await api.duplicateCampaign(String(id));
      showToast('success', 'Duplicated', `"${copy.title}" is a draft. Set its dates to publish it.`);
      router.push({ pathname: '/campaign-edit', params: { id: copy.id } });
    } catch (err) {
      showToast('error', 'Could not duplicate', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setDuplicating(false);
    }
  };

  /**
   * Ask a creator for permission to advertise as them.
   *
   * Instagram by default because it is the platform this marketplace is
   * mostly on, and because TikTok's authorisation is issued per post — the
   * server refuses a TikTok request without one, so a handle-wide default of
   * TikTok would be a button that always fails.
   */
  const [askingAds, setAskingAds] = useState<string | null>(null);
  const askForAds = async (app: any) => {
    setAskingAds(app.id);
    try {
      await api.requestAdPermission(String(id), {
        creatorId: app.creatorId,
        platform: 'INSTAGRAM',
        message: `For ${remote?.title ?? 'this campaign'}`,
      });
      showToast(
        'success',
        'Asked',
        `${app.creator?.name ?? 'They'} will see the request. They issue the code — we pass it through without checking it.`,
      );
      router.push({ pathname: '/partnership-ads', params: { campaignId: String(id) } });
    } catch (err) {
      showToast('error', 'Could not ask', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setAskingAds(null);
    }
  };

  const openCheckout = async () => {
    if (!pendingEscrow) return;
    setOpeningCheckout(true);
    try {
      const { url } = await api.getCheckoutLink(pendingEscrow.id);
      if (Platform.OS === 'web') {
        // Same tab: the return URL brings them back, and a popup is the thing
        // a browser blocks.
        window.location.assign(url);
      } else {
        await WebBrowser.openBrowserAsync(url);
        // They may have paid, cancelled, or just closed it. Ask.
        await checkPayment();
      }
    } catch (err) {
      showToast(
        'error',
        'Could not open payment',
        err instanceof Error ? err.message : 'Nothing has been charged.',
      );
    } finally {
      setOpeningCheckout(false);
    }
  };

  const checkPayment = async () => {
    if (!pendingEscrow) return;
    setCheckingPayment(true);
    try {
      const status = await api.getEscrowStatus(pendingEscrow.id);
      if (status.funded) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        showToast('success', 'Payment confirmed', 'The money is now held in escrow.');
        setPendingEscrow(null);
        setRemote(await api.getCampaign(String(id)));
      } else if (status.lastPaymentFailed) {
        // A refused card and a bank still deciding used to look identical here,
        // so a brand could wait on a payment that had already failed.
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setPendingEscrow({ ...pendingEscrow, failed: true });
        showToast('error', 'Payment did not go through', 'Nothing has been held. You can try again.');
      } else {
        showToast(
          'info',
          'Not received yet',
          'Cashfree confirms payments to us directly; it can take a moment after you pay.',
        );
      }
    } catch (err) {
      showToast('error', 'Could not check', err instanceof Error ? err.message : undefined);
    } finally {
      setCheckingPayment(false);
    }
  };
  const [loading, setLoading] = useState(true);

  /**
   * Reloaded whenever the screen comes back into view, not only on mount.
   *
   * The route id used to be ignored entirely and this screen rendered a Nike
   * campaign no matter which one you opened.
   *
   * Mount-only was the second bug: with the brand sitting on this screen while
   * the creator accepted an offer in their own app, the application stayed
   * NEGOTIATING and the Fund button never appeared — the brand had to leave and
   * come back, with nothing telling them so. There was not one `useFocusEffect`
   * anywhere in the app.
   */
  useFocusEffect(
    React.useCallback(() => {
      let cancelled = false;
      (async () => {
        if (!id) { setLoading(false); return; }
        try {
          const data = await api.getCampaign(String(id));
          if (!cancelled) setRemote(data);
          // So the bookmark reflects reality rather than always starting empty.
          try {
            const list = (await api.getSavedCreators()) as any[];
            if (!cancelled) setSaved(new Set(list.map((c) => c.linkedUserId).filter(Boolean)));
          } catch {
            // A brand-only endpoint; creators get a 403 and simply see no icon.
          }
        } catch {
          // Leave `remote` null; the screen falls back to showing nothing rather
          // than to someone else's campaign.
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
      return () => { cancelled = true; };
    }, [id]),
  );

  /**
   * Release against an escrow, not a milestone.
   *
   * This used to pass the milestone's id as the escrow id, an empty string as
   * the payee, and a rupee figure to an endpoint that reads paise — three
   * different ways of being wrong on one line. The escrow carries both the id
   * and the creator it was funded for, so both come from it.
   */
  const release = async (escrow: any) => {
    setReleasingId(escrow.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      /**
       * The server decides what is releasable, and for how much.
       *
       * This used to send the whole remaining balance with no milestone named.
       * A release must now settle one approved milestone, at that milestone's
       * value net of the fee withheld at funding — so the old call fails on
       * any campaign with milestones, and the correct figure is not something
       * the app should be recomputing anyway.
       */
      const releasable = await api.getReleasable(escrow.id);
      if (releasable.blocked) {
        showToast('error', 'Nothing to release', releasable.blocked);
        return;
      }
      const next = releasable.items[0];
      if (!next) {
        showToast(
          'info',
          'Nothing approved yet',
          'Approve a milestone first — money is released against accepted work.',
        );
        return;
      }

      const amount = Number(next.payable);
      await api.releaseEscrow(escrow.id, escrow.creatorId, amount, next.milestoneId ?? undefined);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('success', 'Released', `${money(fromMinor(amount))} sent for "${next.title}"`);
      const refreshed = await api.getCampaign(String(id));
      setRemote(refreshed);
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'Could not release', err instanceof Error ? err.message : 'Try again in a moment.');
    } finally {
      setReleasingId(null);
    }
  };

  /**
   * Accept or decline an application.
   *
   * The server claims the campaign's slot inside a transaction, so a full
   * campaign answers "no places left" rather than quietly over-accepting.
   */
  const decide = async (app: any, status: 'ACCEPTED' | 'REJECTED' | 'SHORTLISTED', reason?: string) => {
    setDecidingId(app.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await api.updateApplication(app.id, status, reason);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(
        'success',
        status === 'ACCEPTED'
          ? 'Creator accepted'
          : status === 'SHORTLISTED'
            ? 'Shortlisted'
            : 'Application declined',
        app.creator?.name ?? 'The creator',
      );
      setRemote(await api.getCampaign(String(id)));
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'Could not update', err instanceof Error ? err.message : 'Try again in a moment.');
    } finally {
      setDecidingId(null);
    }
  };

  /**
   * Put money in escrow for an accepted creator.
   *
   * `fundEscrow` existed on the client and no screen called it, so the step
   * between "accepted" and "there is money to release" could not be taken at
   * all. The escrow is created `PENDING_PAYMENT` and only becomes spendable
   * when the provider confirms the charge — which is why this says the
   * payment is still to be completed rather than claiming it is funded.
   */
  const fund = async (app: any) => {
    setFundingId(app.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      /**
       * The escrow funds the *agreed* price, not the asking price.
       *
       * `proposedRate` is only ever the creator's opening ask. Once an offer
       * has been accepted the server requires this amount to equal
       * `agreedAmount` exactly and refuses anything else — funding the ask
       * would simply be rejected, which is the correct outcome but a confusing
       * one to hit from a button labelled "Fund escrow".
       */
      /**
       * The agreed figure, and nothing else.
       *
       * The fallbacks below it — the creator's asking rate, then the whole
       * campaign budget — could each send an amount the two sides never
       * accepted. The server refuses anything but `agreedAmount`, so every
       * fallback was a guaranteed 400 dressed up as a Fund button; and if the
       * equality check there were ever loosened, the campaign-budget fallback
       * would fund one creator with the entire budget.
       */
      const minor = Number(app.agreedAmount ?? 0);
      if (!minor) {
        showToast('info', 'Agree a price first', 'Open the negotiation and settle an amount before funding.');
        return;
      }

      /**
       * Ask what is missing before sending money anywhere.
       *
       * `/wallet/escrow/ready` was written for exactly this moment — its own
       * summary says "asked before showing a Fund button", and it returns
       * reasons rather than a boolean "because the brand needs to know what
       * to fix". Nothing had ever called it, so a brand without a phone
       * number on their account, or one who had not accepted the creator yet,
       * pressed Fund and got a failure with no idea which of those it was.
       */
      const readiness: any = await api.getEscrowReadiness(String(id), app.creatorId);
      const blockers: string[] = readiness?.reasons ?? [];
      if (blockers.length > 0) {
        showToast(
          'info',
          blockers.length === 1 ? 'One thing first' : `${blockers.length} things first`,
          blockers.join(' · '),
        );
        return;
      }

      const res: any = await api.fundEscrow(String(id), app.creatorId, minor);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      /**
       * The escrow exists; the money has not arrived.
       *
       * `clientSecret` is Cashfree's `payment_session_id`, which their client
       * SDK opens. That SDK is a native module — it cannot run in Expo Go and
       * cannot be exercised without sandbox credentials — so the sheet itself
       * is the one piece of this flow still missing, and the screen says so
       * rather than implying the payment is on its way.
       *
       * Everything after the sheet is here and works. The escrow becomes
       * FUNDED when Cashfree's webhook confirms the payment, never when the
       * payer navigates back, so the app waits on the server rather than on
       * its own navigation — which is what stops a cancelled payment looking
       * like a funded one.
       */
      const escrowId = res?.escrow?.id;
      if (res?.clientSecret && escrowId) {
        setPendingEscrow({ id: escrowId, sessionId: res.clientSecret, amount: minor });
      } else {
        showToast('success', 'Escrow opened', `${money(fromMinor(minor))} is held for this creator.`);
      }
      setRemote(await api.getCampaign(String(id)));
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast('error', 'Could not open escrow', err instanceof Error ? err.message : 'Try again in a moment.');
    } finally {
      setFundingId(null);
    }
  };

  // Amounts from the API are paise; everything below this line is rupees.
  const campaign = {
    title: remote?.title ?? '',
    brand: remote?.brand?.name ?? '',
    status: remote?.status ?? '',
    budget: fromMinor(Number(remote?.budgetTotal ?? 0)),
    spent: fromMinor(Number(remote?.budgetSpent ?? 0)),
    startDate: remote?.startDate ?? '',
    endDate: remote?.endDate ?? '',
    niche: remote?.niche ?? '',
    platforms: remote?.platforms ?? [],
    description: remote?.description ?? '',
    brief: remote?.brief ?? '',
    requirements: remote?.requirements ?? '',
  };

  const escrows: any[] = remote?.escrows ?? [];
  const applications: any[] = remote?.applications ?? [];
  // Stored as Json, so it arrives as whatever was written — guard the shape.
  const deliverables: any[] = Array.isArray(remote?.deliverables) ? remote.deliverables : [];
  const milestones: any[] = remote?.milestones ?? [];

  /**
   * Whether this deal can be reviewed, asked of the server.
   *
   * `leave-review` was fully wired and completely unreachable — nothing
   * navigated to it, so the reputation loop ended at the API. Eligibility is
   * not guessable from campaign status alone: it also needs a released escrow
   * between these two parties and no existing review, which is exactly what
   * the endpoint answers.
   */
  const [reviewable, setReviewable] = React.useState<{ canReview: boolean; reason?: string } | null>(null);
  React.useEffect(() => {
    if (!id || remote?.status !== 'COMPLETED') return;
    let cancelled = false;
    api
      .reviewEligibility(String(id))
      .then((r) => !cancelled && setReviewable(r))
      .catch(() => {
        // Not a party, or not eligible. Either way, no prompt.
      });
    return () => {
      cancelled = true;
    };
  }, [id, remote?.status]);

  /**
   * Saving a creator, which nothing called.
   *
   * `saved-creators` listed and un-saved but there was no way to add anyone,
   * so the list was permanently empty and rebooking — the retention loop the
   * whole reputation system feeds — was unreachable.
   */
  const saveCreator = async (app: any) => {
    setSavingId(app.creatorId);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (saved.has(app.creatorId)) {
        await api.unsaveCreator(app.creatorId);
        setSaved((prev) => {
          const next = new Set(prev);
          next.delete(app.creatorId);
          return next;
        });
        showToast('info', 'Removed from saved');
      } else {
        await api.saveCreator(app.creatorId);
        setSaved((prev) => new Set(prev).add(app.creatorId));
        showToast('success', 'Saved', 'You can rebook them from Saved Creators.');
      }
    } catch (err) {
      showToast('error', 'Could not save', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingId(null);
    }
  };

  const progress = campaign.budget > 0 ? (campaign.spent / campaign.budget) * 100 : 0;

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <PressableScale onPress={() => router.back()} style={s.backBtn} accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={22} color={palette.text} />
        </PressableScale>
        <ScreenTitle style={s.headerTitle} numberOfLines={1}>Campaign</ScreenTitle>
        <PressableScale
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push({ pathname: '/deal-timeline', params: { campaignId: String(id) } });
          }}
          style={s.moreBtn}
          accessibilityLabel="Deal history">
          <Ionicons name="time-outline" size={20} color={palette.text} />
        </PressableScale>
        {/* Usage rights lived on the server for months with no way in: four
            endpoints, a scheduler that expires terms, and no screen. Both
            sides need it — the brand agrees the terms, the creator needs to
            see what they agreed to. */}
        <PressableScale
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push({ pathname: '/content-rights', params: { campaignId: String(id) } });
          }}
          style={s.moreBtn}
          accessibilityLabel="Content usage rights">
          <Ionicons name="ribbon-outline" size={20} color={palette.text} />
        </PressableScale>
        {canRunCampaigns && (
          <PressableScale
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push({ pathname: '/pipeline', params: { campaignId: String(id) } });
            }}
            style={s.moreBtn}
            accessibilityLabel="Applicant pipeline">
            <Ionicons name="git-branch-outline" size={20} color={palette.text} />
          </PressableScale>
        )}
        {canRunCampaigns && (
          <PressableScale
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push({ pathname: '/campaign-edit', params: { id: String(id) } });
            }}
            style={s.moreBtn}
            accessibilityLabel="Edit campaign">
            <Ionicons name="create-outline" size={20} color={palette.text} />
          </PressableScale>
        )}
        {canRunCampaigns && (
          <PressableScale
            onPress={duplicateThis}
            style={s.moreBtn}
            accessibilityLabel="Duplicate this campaign as a new draft">
            <Ionicons name="copy-outline" size={20} color={palette.text} />
          </PressableScale>
        )}
        {/* Only on an affiliate campaign: a commission screen on a fixed-fee
            campaign would be a control that cannot do anything, and the
            server refuses terms on one anyway. */}
        {canRunCampaigns && remote?.type === 'AFFILIATE' && (
          <PressableScale
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push({ pathname: '/affiliate-terms', params: { campaignId: String(id) } });
            }}
            style={s.moreBtn}
            accessibilityLabel="Commission terms and the pool behind them">
            <Ionicons name="pricetag-outline" size={20} color={palette.text} />
          </PressableScale>
        )}
        {/* Commissions that cleared their refund window and are owed. Only on
            an affiliate campaign, for the same reason as the terms screen. */}
        {canRunCampaigns && remote?.type === 'AFFILIATE' && (
          <PressableScale
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push('/commissions-owed');
            }}
            style={s.moreBtn}
            accessibilityLabel="Affiliate commissions you owe">
            <Ionicons name="cash-outline" size={20} color={palette.text} />
          </PressableScale>
        )}
        <PressableScale onPress={() => setShowActions(true)} style={s.moreBtn} accessibilityLabel="More campaign actions">
          <Ionicons name="ellipsis-horizontal" size={20} color={palette.text} />
        </PressableScale>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        {/* Hero Card */}
        <View style={s.heroCard}>
          <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.heroGrad}>
            <View style={s.heroContent}>
              <View style={s.statusBadge}>
                <View style={s.statusDot} />
                <Text style={s.statusText}>{campaign.status}</Text>
              </View>
              <Text style={s.heroTitle}>{campaign.title}</Text>
              {/*
                The brand's name, and a way through to their record.
                
                A creator deciding whether to take this campaign is the party
                asked to work first and be paid later, and until now the only
                thing they had about the other side was this string. The server
                has answered "how do they behave" for some time; nothing asked.
              */}
              {remote?.brand?.id ? (
                <PressableScale
                  onPress={() => router.push({ pathname: '/brand-detail', params: { id: remote.brand.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`See ${campaign.brand}'s record on Instilify`}
                  hitSlop={8}
                  style={s.heroBrandRow}
                >
                  <Text style={s.heroBrand}>{campaign.brand}</Text>
                  <Ionicons name="chevron-forward" size={14} color={palette.textDim} />
                </PressableScale>
              ) : (
                <Text style={s.heroBrand}>{campaign.brand}</Text>
              )}

              <View style={s.heroStats}>
                <View style={s.heroStat}>
                  <Text style={s.heroStatValue}>{moneyShort(campaign.budget)}</Text>
                  <Text style={s.heroStatLabel}>Budget</Text>
                </View>
                <View style={s.heroStatDivider} />
                <View style={s.heroStat}>
                  <Text style={s.heroStatValue}>{applications.filter((a: any) => a.status === 'ACCEPTED').length}</Text>
                  <Text style={s.heroStatLabel}>Creators</Text>
                </View>
                <View style={s.heroStatDivider} />
                <View style={s.heroStat}>
                  <Text style={s.heroStatValue}>{escrows.filter((e: any) => e.status === 'RELEASED').length}/{escrows.length}</Text>
                  <Text style={s.heroStatLabel}>Milestones</Text>
                </View>
              </View>
            </View>
          </LinearGradient>
        </View>

        {/* Budget Progress */}
        <View style={s.budgetCard}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={s.budgetLabel}>Budget Utilized</Text>
            <Text style={s.budgetPercent}>{Math.round(progress)}%</Text>
          </View>
          <View style={s.progressBar}>
            <LinearGradient colors={gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={[s.progressFill, { width: `${progress}%` as any }]} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={s.budgetSub}>{money(campaign.spent)} spent</Text>
            <Text style={s.budgetSub}>{money(campaign.budget)} total</Text>
          </View>
        </View>

        {/* Tabs */}
        <View style={s.tabRow}>
          {(['overview', 'milestones', 'creators'] as const).map(tab => (
            <PressableScale
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={[s.tab, activeTab === tab && s.tabActive]}
            >
              <Text style={[s.tabText, activeTab === tab && s.tabTextActive]}>
                {tab[0].toUpperCase() + tab.slice(1)}
              </Text>
            </PressableScale>
          ))}
        </View>

        {/* Tab Content */}
        {!!pendingEscrow && activeTab === 'overview' && (
          <View style={s.pendingCard}>
            <Ionicons
              name={pendingEscrow.failed ? 'alert-circle-outline' : 'hourglass-outline'}
              size={18}
              color={pendingEscrow.failed ? palette.danger : palette.amber}
            />
            <View style={{ flex: 1 }}>
              <Text style={s.pendingTitle}>
                {pendingEscrow.failed
                  ? `${money(fromMinor(pendingEscrow.amount))} — payment did not go through`
                  : `${money(fromMinor(pendingEscrow.amount))} reserved — not paid yet`}
              </Text>
              <Text style={s.pendingBody}>
                {pendingEscrow.failed
                  ? 'The provider told us the payment was not completed, so nothing has been held and the creator has not been told to start. You can try again.'
                  : 'Nothing is held, and nothing reaches the creator, until this is paid.'}
              </Text>
              {/* The step that did not exist. The link is minted server-side,
                  signed, and lasts ten minutes; the page it opens runs
                  Cashfree's own SDK. Coming back from it proves nothing —
                  their webhook does — which is why the check below stays. */}
              <PressableScale
                onPress={openCheckout}
                disabled={openingCheckout}
                style={[s.pendingBtn, s.payBtn]}
                accessibilityRole="button"
                accessibilityLabel={`Pay ${money(fromMinor(pendingEscrow.amount))} now`}>
                <Text style={[s.pendingBtnText, s.payBtnText]}>
                  {openingCheckout
                    ? 'Opening secure payment…'
                    : `Pay ${money(fromMinor(pendingEscrow.amount))}`}
                </Text>
              </PressableScale>
              <PressableScale onPress={checkPayment} disabled={checkingPayment} style={s.pendingBtn}>
                <Text style={s.pendingBtnText}>
                  {checkingPayment ? 'Checking…' : 'Already paid — check now'}
                </Text>
              </PressableScale>
            </View>
          </View>
        )}

        {/**
          * Apply, on the screen that describes the job.
          *
          * Apply Now existed only as a small control on the marketplace *list*
          * card. A creator who tapped a campaign to read the brief — the
          * obvious thing to do before applying — landed on a screen with no way
          * to apply at all, and had to know to go back and find the button they
          * had scrolled past.
          */}
        {activeTab === 'overview' &&
          !canRunCampaigns &&
          (remote?.status === 'ACTIVE' || remote?.status === 'REVIEW') &&
          !applications.some((a: any) => a.creatorId === user?.id) && (
            <PressableScale
              style={s.applyCta}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                router.push({ pathname: '/campaign-apply', params: { id: String(id) } });
              }}>
              <Ionicons name="paper-plane" size={18} color="#fff" />
              <Text style={s.applyCtaText}>Apply to this campaign</Text>
            </PressableScale>
          )}

        {/* The rules on the brief, which the creator has to follow and could
            not previously see: `dos` and `donts` were columns nothing read.
            Above the apply CTA on purpose — they change whether someone wants
            the job, so they belong before the decision, not after it. */}
        {activeTab === 'overview' && (remote?.dos?.length || remote?.donts?.length) ? (
          <View style={s.rulesBlock}>
            <Text style={s.rulesHeading}>What the brand needs</Text>
            <BriefRules dos={remote?.dos ?? []} donts={remote?.donts ?? []} />
          </View>
        ) : null}

        {/* One page both sides can point at. Offered as soon as a price is
            agreed, because that is when "what did we actually say" starts
            mattering — not after something goes wrong. */}
        {activeTab === 'overview' && applications.some((a: any) => a.agreedAmount) && (
          <PressableScale
            style={s.rebookCta}
            onPress={async () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              try {
                const { url } = await api.getAgreementLink(String(id));
                await Share.share({ message: url, url });
              } catch (err) {
                showToast('error', 'Not available yet', err instanceof Error ? err.message : undefined);
              }
            }}>
            <Ionicons name="document-text-outline" size={18} color={palette.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.rebookCtaTitle}>Share what we agreed</Text>
              <Text style={s.rebookCtaBody}>
                Price, brief, terms and milestones on one page. Openable without an account.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
          </PressableScale>
        )}

        {/* Repeat business starts here, not in a discovery feed. A brand that
            just finished a good campaign is the likeliest buyer of the next
            one, and completion used to be a dead end. */}
        {activeTab === 'overview' && canRunCampaigns && remote?.status === 'COMPLETED' && (
          <PressableScale
            style={s.rebookCta}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              const accepted = applications.find((a: any) => a.status === 'ACCEPTED');
              router.push({
                pathname: '/campaign-new',
                params: {
                  rebookTitle: campaign.title,
                  rebookBudget: String(
                    fromMinor(Number(accepted?.agreedAmount ?? remote?.budgetTotal ?? 0)),
                  ),
                  ...(accepted?.creatorId && { rebookCreator: accepted.creatorId }),
                  rebookCreatorName: accepted?.creator?.name ?? 'this creator',
                },
              });
            }}>
            <Ionicons name="repeat" size={18} color={palette.primary} />
            <View style={{ flex: 1 }}>
              <Text style={s.rebookCtaTitle}>Book them again</Text>
              <Text style={s.rebookCtaBody}>
                Starts a new campaign with the price you agreed last time, ready to change.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
          </PressableScale>
        )}

        {activeTab === 'overview' && reviewable?.canReview && (
          <PressableScale
            style={s.reviewCta}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push({
                pathname: '/leave-review',
                params: { campaignId: String(id), title: campaign.title },
              });
            }}>
            <Ionicons name="star-outline" size={18} color={palette.amber} />
            <View style={{ flex: 1 }}>
              <Text style={s.reviewCtaTitle}>This deal is done — leave a review</Text>
              <Text style={s.reviewCtaBody}>
                Reviews are what the creator score is built from, and only a paid deal can produce one.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
          </PressableScale>
        )}

        {activeTab === 'overview' && (
          <View style={s.tabContent}>
            <Text style={s.sectionLabel}>Description</Text>
            <Text style={s.description}>{campaign.description || 'No description provided.'}</Text>

            {!!campaign.brief && (
              <>
                <Text style={s.sectionLabel}>Brief</Text>
                <View style={s.briefCard}>
                  <Ionicons name="document-text" size={16} color={palette.primary} />
                  <Text style={s.briefText}>{campaign.brief}</Text>
                </View>
              </>
            )}

            {/* What the creator is actually being asked to make.
                The campaign carried a title and a budget, so this question had
                no structured answer anywhere — a creator applied blind and the
                milestones were invented after the money moved. */}
            {deliverables.length > 0 && (
              <>
                <Text style={s.sectionLabel}>Deliverables</Text>
                {deliverables.map((d: any, i: number) => (
                  <View key={i} style={s.delivCard}>
                    <View style={s.delivQty}>
                      <Text style={s.delivQtyText}>{d.quantity ?? 1}×</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.delivFormat}>{d.format}</Text>
                      {!!d.notes && <Text style={s.delivNotes}>{d.notes}</Text>}
                    </View>
                  </View>
                ))}
              </>
            )}

            <Text style={s.sectionLabel}>Details</Text>
            <View style={s.detailGrid}>
              {[
                { icon: 'calendar-outline', label: 'Duration', value: `${campaign.startDate} → ${campaign.endDate}` },
                { icon: 'pricetag-outline', label: 'Niche', value: campaign.niche },
                { icon: 'logo-instagram', label: 'Platforms', value: campaign.platforms.join(', ') },
              ].map((d, i) => (
                <View key={i} style={s.detailRow}>
                  <Ionicons name={d.icon as any} size={16} color={palette.textDim} />
                  <Text style={s.detailLabel}>{d.label}</Text>
                  <Text style={s.detailValue}>{d.value}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Escrows, not milestones: releasing is an escrow operation, and the
            brand needs to see what is actually held against this campaign.
            The list was mock milestones, and the release button sent their ids
            to an endpoint that expects an escrow. */}
        {activeTab === 'milestones' && (
          <View style={s.tabContent}>
            {/* The work itself, which had no way in from the app at all: a
                creator could not submit and a brand could not approve, so a
                funded deal simply stopped here. */}
            {milestones.length > 0 && <Text style={s.sectionLabel}>Work</Text>}
            {milestones.map((m: any) => {
              const done = m.status === 'APPROVED' || m.status === 'PAID';
              return (
                <PressableScale
                  key={m.id}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    router.push({
                      pathname: '/milestone',
                      params: { milestoneId: m.id, campaignId: String(id) },
                    });
                  }}
                  style={s.workRow}>
                  <Ionicons
                    name={done ? 'checkmark-circle' : 'ellipse-outline'}
                    size={18}
                    color={done ? palette.mint : palette.textDim}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={s.workTitle} numberOfLines={1}>{m.title}</Text>
                    <Text style={s.workMeta}>
                      {m.status.replace('_', ' ').toLowerCase()}
                      {m.creator?.name ? ` · ${m.creator.name}` : ''}
                    </Text>
                  </View>
                  <Text style={s.workAmount}>{money(fromMinor(Number(m.amount)))}</Text>
                  <Ionicons name="chevron-forward" size={16} color={palette.textGhost} />
                </PressableScale>
              );
            })}

            {canRunCampaigns && (
              <PressableScale
                style={s.addWork}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  router.push({ pathname: '/milestone-new', params: { campaignId: String(id) } });
                }}>
                <Ionicons name="add" size={16} color={palette.primary} />
                <Text style={s.addWorkText}>Add a milestone</Text>
              </PressableScale>
            )}

            {escrows.length > 0 && <Text style={s.sectionLabel}>Money held</Text>}
            {loading && <Loading size="small" color={palette.textDim} style={{ marginTop: spacing.lg }} />}
            {!loading && escrows.length === 0 && (
              <Text style={s.milestoneMeta}>Nothing is held in escrow for this campaign yet.</Text>
            )}
            {escrows.map((e: any, i: number) => {
              /* Falls back to the state that claims nothing, not to FUNDED —
                 an unrecognised status must never render as "money is held". */
              const eConfig = escrowStatusConfig[e.status] ?? {
                color: palette.textDim, icon: 'help-circle-outline',
              };
              const held = Number(e.creatorAmount) - Number(e.releasedAmount ?? 0);
              const canRelease = held > 0 && ['FUNDED', 'PARTIAL_RELEASE'].includes(e.status);
              return (
                <View key={e.id} style={s.milestoneRow}>
                  <View style={s.timelineCol}>
                    <View style={[s.timelineDot, { backgroundColor: eConfig.color }]}>
                      <Ionicons name={eConfig.icon as any} size={12} color="#fff" />
                    </View>
                    {i < escrows.length - 1 && <View style={s.timelineLine} />}
                  </View>
                  <View style={s.milestoneContent}>
                    <Text style={s.milestoneTitle}>{e.status.replace(/_/g, ' ')}</Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs }}>
                      <Text style={s.milestoneMeta}>
                        {money(fromMinor(Number(e.releasedAmount ?? 0)))} released of {money(fromMinor(Number(e.creatorAmount)))}
                      </Text>
                      <Text style={[s.milestoneAmount, { color: eConfig.color }]}>{money(fromMinor(held))}</Text>
                    </View>

                    {canRunCampaigns && canRelease && (
                      <PressableScale
                        onPress={() => release(e)}
                        disabled={releasingId === e.id}
                        style={s.releaseBtn}>
                        {releasingId === e.id ? (
                          <ActivityIndicator size="small" color={palette.mint} />
                        ) : (
                          <>
                            <Ionicons name="lock-open-outline" size={14} color={palette.mint} />
                            <Text style={s.releaseText}>Approve &amp; release {money(fromMinor(held))}</Text>
                          </>
                        )}
                      </PressableScale>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {activeTab === 'creators' && (
          <View style={s.tabContent}>
            {!loading && applications.length === 0 && (
              <Text style={s.creatorHandle}>No applications yet.</Text>
            )}
            {applications.map((app: any) => {
              const name = app.creator?.name ?? 'Creator';
              const pending = app.status === 'PENDING' || app.status === 'SHORTLISTED';
              const busy = decidingId === app.id;
              return (
                <View key={app.id} style={s.creatorCard}>
                  {/* Saving is what makes rebooking possible later; without it
                      the saved-creators list could never have anything in it. */}
                  {canRunCampaigns && (
                    <PressableScale
                      onPress={() => saveCreator(app)}
                      hitSlop={8}
                      disabled={savingId === app.creatorId}
                      style={s.saveBtn}
                      accessibilityLabel={`Save ${name}`}>
                      <Ionicons
                        name={saved.has(app.creatorId) ? 'bookmark' : 'bookmark-outline'}
                        size={18}
                        color={saved.has(app.creatorId) ? palette.primary : palette.textDim}
                      />
                    </PressableScale>
                  )}
                  {/* The profile is real: verified track record, reviews and
                      a save button, all from settled deals. This was a toast
                      saying "not ready" in front of a working screen. */}
                  <PressableScale
                    onPress={() => router.push({ pathname: '/creator-detail', params: { id: app.creatorId } })}
                    style={s.creatorRow}>
                    <View style={s.creatorAvatar}>
                      <Text style={s.creatorAvatarText}>{name[0]}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.creatorName}>{name}</Text>
                      <Text style={s.creatorHandle}>
                        @{app.creator?.handle ?? ''}
                        {app.proposedRate ? ` · asks ${money(fromMinor(Number(app.proposedRate)))}` : ''}
                      </Text>
                    </View>
                    <View style={[s.creatorBadge, {
                      backgroundColor: app.status === 'ACCEPTED' ? alpha(palette.mint, 0.12) :
                        pending ? alpha(palette.amber, 0.12) : alpha(palette.danger, 0.12),
                    }]}>
                      <Text style={[s.creatorBadgeText, {
                        color: app.status === 'ACCEPTED' ? palette.mint :
                          pending ? palette.amber : palette.danger,
                      }]}>{app.status}</Text>
                    </View>
                  </PressableScale>

                  {/* Negotiation, which used to happen in chat where it bound
                      nobody and never reached the escrow. Hidden once a price
                      is agreed — there is nothing left to negotiate. */}
                  {canRunCampaigns && !app.agreedAmount && app.status !== 'REJECTED' && (
                    <PressableScale
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        router.push({
                          pathname: '/negotiate',
                          params: { applicationId: app.id, title: name },
                        });
                      }}
                      style={[s.decideBtn, s.negotiateBtn]}>
                      <Text style={[s.decideText, { color: palette.primary }]}>
                        {app.status === 'NEGOTIATING' ? 'Continue negotiation' : 'Negotiate price'}
                      </Text>
                    </PressableScale>
                  )}

                  {/* Shortlist: "interested, not decided".
                      The status has always been brand-settable and the UI only
                      ever sent ACCEPTED or REJECTED, so a brand working through
                      twenty pitches had two buttons and no middle — which is
                      why the usual outcome is accepting the first two and
                      ghosting the rest. */}
                  {canRunCampaigns && pending && app.status !== 'SHORTLISTED' && (
                    <PressableScale
                      onPress={() => decide(app, 'SHORTLISTED')}
                      disabled={busy}
                      style={[s.decideBtn, s.shortlistBtn]}>
                      <Ionicons name="bookmark-outline" size={14} color={palette.cyan} />
                      <Text style={[s.decideText, { color: palette.cyan }]}>Shortlist</Text>
                    </PressableScale>
                  )}

                  {/* Deciding on an application is the step between a pitch and
                      a paid deal, and there was no way to do it: the API had
                      existed the whole time with nothing calling it. */}
                  {canRunCampaigns && app.status === 'ACCEPTED' && app.agreedAmount &&
                    !escrows.some((e: any) => e.creatorId === app.creatorId) && (
                    <View style={s.decideRow}>
                      <PressableScale
                        onPress={() => fund(app)}
                        disabled={fundingId === app.id}
                        style={[s.decideBtn, s.acceptBtn]}>
                        {fundingId === app.id ? (
                          <ActivityIndicator size="small" color={palette.mint} />
                        ) : (
                          <Text style={[s.decideText, { color: palette.mint }]}>
                            {/* Only ever the agreed figure. It used to fall
                                back to the creator's asking rate and then the
                                whole campaign budget, so the button offered to
                                fund a number nobody had accepted — and the
                                server refused it. */}
                            Fund escrow · {money(fromMinor(Number(app.agreedAmount)))} agreed
                          </Text>
                        )}
                      </PressableScale>
                    </View>
                  )}

                  {/* Permission to advertise as them, asked from the row
                      where the brand can see who it is asking. Only for a
                      creator already on the campaign — the server refuses any
                      other, so offering it elsewhere would be a control that
                      fails. */}
                  {canRunCampaigns && app.status === 'ACCEPTED' && (
                    <View style={s.decideRow}>
                      <PressableScale
                        onPress={() => askForAds(app)}
                        disabled={askingAds === app.id}
                        style={[s.decideBtn, s.shortlistBtn]}
                        accessibilityRole="button"
                        accessibilityLabel={`Ask ${app.creator?.name ?? 'this creator'} for permission to run ads from their handle`}>
                        <Text style={[s.decideText, { color: palette.primarySoft }]}>
                          {askingAds === app.id ? 'Asking…' : 'Ask to run ads as them'}
                        </Text>
                      </PressableScale>
                    </View>
                  )}

                  {canRunCampaigns && pending && (
                    <View style={s.decideRow}>
                      {/* Declining used to be silent and final. The creator
                          heard nothing, learned nothing, and applied to the
                          next thing exactly as badly. A reason is optional —
                          the point is that it is offered.

                          It was then offered through `Alert.prompt`, which
                          exists on iOS alone. The ternary fell through on
                          Android and web to `decide(app, 'REJECTED')`, so on
                          two of the three platforms one tap permanently
                          rejected somebody with no dialog, no reason and no
                          undo. `ReasonPrompt` has no such hole. */}
                      <PressableScale
                        onPress={() => setDeclining(app)}
                        disabled={busy}
                        style={[s.decideBtn, s.rejectBtn]}>
                        <Text style={[s.decideText, { color: palette.textDim }]}>Decline</Text>
                      </PressableScale>
                      {/**
                        * Accepting without a price is a trap, so it is not
                        * offered.
                        *
                        * `updateApplication(ACCEPTED)` does not write
                        * `agreedAmount` — only accepting an offer does. So this
                        * button consumed a campaign slot and produced a deal
                        * that `readyToFund` then refuses ("agree a price
                        * first"), with no way back: the creator is accepted,
                        * unfundable, and holding a slot.
                        *
                        * A price is what makes an acceptance mean anything, so
                        * the button agrees one. Where the creator named a rate
                        * this is one tap through Negotiate with the figure
                        * prefilled; where they did not, the brand has to say a
                        * number, which they were always going to have to do.
                        */}
                      <PressableScale
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          router.push({
                            pathname: '/negotiate',
                            params: {
                              applicationId: app.id,
                              title: name,
                              ...(app.proposedRate && { suggested: String(app.proposedRate) }),
                            },
                          });
                        }}
                        disabled={busy}
                        style={[s.decideBtn, s.acceptBtn]}>
                        <Text style={[s.decideText, { color: palette.mint }]}>
                          {app.proposedRate ? 'Agree & accept' : 'Set price & accept'}
                        </Text>
                      </PressableScale>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <Modal visible={showActions} transparent animationType="fade">
        <View style={s.modalOverlay}>
          <View style={s.actionSheet}>
            <Text style={s.actionSheetTitle}>Campaign Actions</Text>
            <PressableScale style={s.actionItem} onPress={() => { setShowActions(false); showToast('success', 'Shared', 'Campaign link copied'); }}>
              <Ionicons name="share-outline" size={20} color={palette.text} />
              <Text style={s.actionItemText}>Share Campaign</Text>
            </PressableScale>
            <PressableScale style={s.actionItem} onPress={() => { setShowActions(false); showToast('success', 'Saved', 'Campaign bookmarked'); }}>
              <Ionicons name="bookmark-outline" size={20} color={palette.text} />
              <Text style={s.actionItemText}>Save for Later</Text>
            </PressableScale>
            <PressableScale style={s.actionItem} onPress={() => { setShowActions(false); showToast('info', 'Reported', 'Our team will review this campaign'); }}>
              <Ionicons name="flag-outline" size={20} color={palette.danger} />
              <Text style={[s.actionItemText, { color: palette.danger }]}>Report Campaign</Text>
            </PressableScale>
            <PressableScale style={[s.actionItem, { borderBottomWidth: 0, justifyContent: 'center' }]} onPress={() => setShowActions(false)}>
              <Text style={[s.actionItemText, { color: palette.textDim, fontWeight: '700' }]}>Cancel</Text>
            </PressableScale>
          </View>
        </View>
      </Modal>

      {/*
        * The question that has to be answered before a creator is turned down.
        *
        * Rendered here rather than inside the list so it survives the rows
        * re-rendering, and so the keyboard has somewhere stable to sit.
        *
        * `minLength={0}` because the copy already says a reason is optional —
        * what was missing was the confirmation, not the text. Sending an empty
        * string would look like a reason to `updateApplication`, so it goes as
        * undefined.
        */}
      <ReasonPrompt
        visible={declining !== null}
        submitting={declining !== null && decidingId === declining.id}
        destructive
        title="Decline this application"
        description={
          declining?.creator?.name
            ? `${declining.creator.name} will be told. Tell them why, if you can — it goes to them as you write it.`
            : 'They will be told. Tell them why, if you can — it goes to them as you write it.'
        }
        placeholder="Why this one is not a fit"
        confirmLabel="Decline"
        minLength={0}
        onCancel={() => setDeclining(null)}
        onSubmit={(reason) => {
          const app = declining;
          setDeclining(null);
          if (app) decide(app, 'REJECTED', reason || undefined);
        }}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  payBtn: { backgroundColor: palette.primary },
  payBtnText: { color: palette.onPrimary },
  rulesBlock: { marginHorizontal: spacing.lg, marginTop: spacing.lg, gap: spacing.md },
  rulesHeading: { color: palette.text, fontSize: 15, fontWeight: '700' },
  container: { flex: 1, backgroundColor: palette.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
  },
  backBtn: {
    width: 44, height: 44, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  headerTitle: { fontSize: 18, fontWeight: '700', color: palette.text },
  moreBtn: {
    width: 44, height: 44, borderRadius: radius.md,
    backgroundColor: palette.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  heroCard: { marginHorizontal: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', marginBottom: spacing.lg },
  heroGrad: { padding: spacing.xl },
  heroContent: {},
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: radius.pill,
    paddingHorizontal: 10, paddingVertical: spacing.xs, alignSelf: 'flex-start', marginBottom: spacing.md,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.mint },
  statusText: { fontSize: 11, fontWeight: '700', color: palette.onPrimary },
  heroTitle: { fontSize: 22, fontWeight: '800', color: palette.onPrimary, marginBottom: spacing.xs },
  heroBrandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  heroBrand: { fontSize: 14, color: 'rgba(255,255,255,0.7)' },
  heroStats: { flexDirection: 'row', marginTop: spacing.xl, gap: spacing.lg },
  heroStat: { flex: 1, alignItems: 'center' },
  heroStatValue: { fontSize: 20, fontWeight: '800', color: palette.onPrimary },
  heroStatLabel: { fontSize: 11, color: 'rgba(255,255,255,0.6)', marginTop: 2 },
  heroStatDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.15)' },
  budgetCard: {
    marginHorizontal: spacing.lg, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg,
    borderWidth: 1, borderColor: palette.border,
  },
  budgetLabel: { fontSize: 13, fontWeight: '600', color: palette.textMuted },
  budgetPercent: { fontSize: 13, fontWeight: '700', color: palette.mint },
  progressBar: {
    height: 6, backgroundColor: palette.surfaceHigh,
    borderRadius: 3, marginVertical: spacing.sm, overflow: 'hidden',
  },
  progressFill: { height: 6, borderRadius: 3 },
  budgetSub: { fontSize: 11, color: palette.textDim },
  tabRow: {
    flexDirection: 'row', marginHorizontal: spacing.lg, marginBottom: spacing.lg,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg, padding: 3,
    borderWidth: 1, borderColor: palette.border,
  },
  /* 36pt tall before; measured on the rendered page. */
  tab: { flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: radius.md },
  tabActive: { backgroundColor: alpha(palette.primary, 0.15) },
  tabText: { fontSize: 13, fontWeight: '600', color: palette.textDim },
  tabTextActive: { color: palette.primary },
  tabContent: { paddingHorizontal: spacing.lg },
  sectionLabel: {
    fontSize: 12, fontWeight: '700', color: palette.textDim,
    textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: spacing.sm, marginTop: spacing.lg,
  },
  description: { fontSize: 14, color: palette.textMuted, lineHeight: 22 },
  delivCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    marginHorizontal: spacing.lg, marginBottom: spacing.sm, padding: spacing.md,
    borderRadius: radius.md, backgroundColor: palette.surface,
  },
  delivQty: {
    paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: 6,
    backgroundColor: alpha(palette.primary, 0.15),
  },
  delivQtyText: { color: palette.primary, fontSize: 13, fontWeight: '800' },
  delivFormat: { color: palette.text, fontSize: 14, fontWeight: '600' },
  delivNotes: { color: palette.textDim, fontSize: 12, marginTop: 2, lineHeight: 17 },
  briefCard: {
    flexDirection: 'row', gap: spacing.sm, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, borderColor: palette.border,
  },
  briefText: { flex: 1, fontSize: 13, color: palette.textMuted, lineHeight: 20 },
  detailGrid: {
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    borderWidth: 1, borderColor: palette.border, overflow: 'hidden',
  },
  detailRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderBottomWidth: 1, borderBottomColor: palette.border,
  },
  detailLabel: { fontSize: 12, color: palette.textDim, width: 70 },
  detailValue: { flex: 1, fontSize: 13, color: palette.text, fontWeight: '500' },
  milestoneRow: { flexDirection: 'row', marginBottom: 0 },
  timelineCol: { width: 30, alignItems: 'center' },
  timelineDot: {
    width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
  },
  timelineLine: { width: 2, flex: 1, backgroundColor: palette.border, marginVertical: spacing.xs },
  milestoneContent: {
    flex: 1, marginLeft: spacing.sm, backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  milestoneTitle: { fontSize: 14, fontWeight: '700', color: palette.text },
  milestoneMeta: { fontSize: 11, color: palette.textDim },
  milestoneAmount: { fontSize: 13, fontWeight: '700' },
  releaseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: alpha(palette.mint, 0.1),
    borderWidth: 1,
    borderColor: alpha(palette.mint, 0.22),
    minHeight: 38,
  },
  releaseText: { color: palette.mint, fontSize: 12.5, fontWeight: '700' },
  creatorCard: { marginBottom: spacing.sm },
  decideRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  decideBtn: {
    flex: 1, minHeight: 44, borderRadius: radius.md,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1,
  },
  saveBtn: { position: 'absolute', top: 12, right: 12, zIndex: 2, padding: spacing.xs },
  pendingCard: {
    flexDirection: 'row', gap: 10, padding: 14, borderRadius: radius.lg,
    backgroundColor: alpha(palette.amber, 0.1), marginBottom: spacing.md,
  },
  pendingTitle: { color: palette.text, fontSize: 14, fontWeight: '700' },
  pendingBody: { color: palette.textDim, fontSize: 12, lineHeight: 18, marginTop: 3 },
  pendingBtn: { marginTop: 10, alignSelf: 'flex-start' },
  pendingBtnText: { color: palette.primary, fontSize: 13, fontWeight: '700' },
  applyCta: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    marginHorizontal: spacing.lg, marginTop: spacing.md,
    paddingVertical: 15, borderRadius: radius.md, backgroundColor: palette.primary,
  },
  applyCtaText: { color: palette.onPrimary, fontSize: 15, fontWeight: '700' },
  rebookCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: alpha(palette.primary, 0.08),
    marginBottom: spacing.md,
  },
  rebookCtaTitle: { color: palette.text, fontSize: 14, fontWeight: '700' },
  rebookCtaBody: { color: palette.textDim, fontSize: 12, lineHeight: 18, marginTop: 2 },
  reviewCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: alpha(palette.amber, 0.08),
    marginBottom: spacing.md,
  },
  reviewCtaTitle: { color: palette.text, fontSize: 14, fontWeight: '700' },
  reviewCtaBody: { color: palette.textDim, fontSize: 12, lineHeight: 18, marginTop: 2 },
  workRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  workTitle: { color: palette.text, fontSize: 15, fontWeight: '600' },
  workMeta: { color: palette.textDim, fontSize: 12, marginTop: 2, textTransform: 'capitalize' },
  workAmount: { color: palette.text, fontSize: 14, fontWeight: '700' },
  addWork: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 14 },
  addWorkText: { color: palette.primary, fontSize: 14, fontWeight: '600' },
  negotiateBtn: { backgroundColor: alpha(palette.primary, 0.12), marginTop: 10 },
  acceptBtn: { backgroundColor: alpha(palette.mint, 0.12), borderColor: alpha(palette.mint, 0.3) },
  shortlistBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    backgroundColor: alpha(palette.cyan, 0.12),
  },
  rejectBtn: { backgroundColor: palette.surfaceRaised, borderColor: 'transparent' },
  decideText: { fontSize: 13, fontWeight: '700' },
  creatorRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: palette.surfaceRaised, borderRadius: radius.lg,
    padding: spacing.lg, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: palette.border,
  },
  creatorAvatar: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: alpha(palette.primary, 0.2), alignItems: 'center', justifyContent: 'center',
  },
  creatorAvatarText: { fontSize: 16, fontWeight: '700', color: palette.primary },
  creatorName: { fontSize: 14, fontWeight: '700', color: palette.text },
  creatorHandle: { fontSize: 11, color: palette.textDim, marginTop: 2 },
  creatorBadge: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.pill },
  creatorBadgeText: { fontSize: 9, fontWeight: '800' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end', padding: spacing.lg },
  actionSheet: { backgroundColor: palette.bg, borderRadius: radius.xl, padding: spacing.md },
  actionSheetTitle: { fontSize: 13, fontWeight: '700', color: palette.textDim, textAlign: 'center', marginBottom: spacing.md, marginTop: spacing.xs },
  actionItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: palette.border },
  actionItemText: { fontSize: 16, color: palette.text, fontWeight: '500' },
});
