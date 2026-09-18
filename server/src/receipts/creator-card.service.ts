import { Injectable, NotFoundException } from '@nestjs/common';
import { CampaignStatus, DeliverableStatus, MilestoneStatus } from '@prisma/client';

import { PrismaService } from '../common/prisma.service';
import { ReputationService } from '../reviews/reputation.service';
import { fromMinor } from '../common/money';

/**
 * The page a creator sends a brand on WhatsApp.
 *
 * The media-kit editor in the app is decoration: it composes claims nobody
 * checks. This is the opposite and much smaller — every number on it is
 * derived from deals that settled on Instilify, so a brand reading it is
 * reading the platform's record rather than the creator's pitch. That is the
 * only reason a card like this is worth more than an Instagram screenshot.
 *
 * Public by handle, so it can be forwarded without a login. Which means the
 * question that decides the whole design is what must *not* be on it.
 */

/** Never public: it belongs to the creator or the brand, not to a visitor. */
const WITHHELD = [
  'earnings and payout details',
  'brand names and campaign titles',
  'deliverable files that were not explicitly featured',
  'contact details',
] as const;

@Injectable()
export class CreatorCardService {
  constructor(
    private prisma: PrismaService,
    private reputation: ReputationService,
  ) {}

  async byHandle(handle: string) {
    const user = await this.prisma.user.findFirst({
      where: { handle, deletedAt: null, role: 'CREATOR' },
      select: {
        id: true,
        name: true,
        handle: true,
        avatarUrl: true,
        bio: true,
        verified: true,
        /*
         * The privacy switches, read here for the same reason
         * `findPublicProfile` reads them: what a stranger is shown has to be
         * decided in the same breath as fetching it.
         *
         * This page read none of them. `/users/:id` needs a session and
         * honours both; this one needs nothing at all and honoured neither, so
         * a creator could turn their rate off, watch it disappear from the app,
         * and leave it on the open internet at a URL anybody can guess from
         * their handle.
         *
         * `discoverable` is deliberately not consulted: it governs being
         * *found* in search, and this is a card the creator shares by link —
         * the same reading `/users/:id` takes.
         */
        privacy: { select: { showAudienceSize: true, showRates: true } },
        creatorProfile: {
          select: {
            niche: true,
            category: true,
            platforms: true,
            ratePerPost: true,
            totalFollowers: true,
            locationCity: true,
            instagramHandle: true,
            youtubeHandle: true,
            followerProofUrl: true,
            followersUpdatedAt: true,
          },
        },
        socialAccounts: {
          where: { status: 'CONNECTED' },
          select: {
            platform: true,
            username: true,
            lastSyncedAt: true,
            snapshots: {
              orderBy: { fetchedAt: 'desc' },
              take: 1,
              select: {
                followers: true,
                mediaCount: true,
                totalViews: true,
                fetchedAt: true,
                source: true,
              },
            },
          },
        },
      },
    });
    if (!user) throw new NotFoundException('Creator not found');

    const reputation = await this.reputation.forCreator(user.id);

    /**
     * Only work the creator chose to show, and only from finished campaigns.
     *
     * A deliverable is an asset a brand paid for. Publishing one by default
     * would hand a visitor someone else's campaign material — the same class
     * of leak as the campaign-detail milestone bug — so it takes an explicit
     * opt-in *and* a completed campaign. Approved only, because unapproved
     * work is not a portfolio piece yet.
     */
    const featured = await this.prisma.milestoneDeliverable.findMany({
      where: {
        submittedById: user.id,
        featuredOnProfile: true,
        status: DeliverableStatus.APPROVED,
        milestone: {
          status: { in: [MilestoneStatus.APPROVED, MilestoneStatus.PAID] },
          campaign: { status: CampaignStatus.COMPLETED },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 3,
      select: { id: true, url: true, createdAt: true, milestone: { select: { title: true } } },
    });

    const reviews = await this.prisma.review.findMany({
      where: { revieweeId: user.id, visible: true },
      orderBy: { createdAt: 'desc' },
      take: 3,
      // Deliberately no reviewer name and no campaign: a public card should not
      // reveal which brands a creator has worked with. The rating is the part
      // that helps a stranger decide.
      select: { rating: true, comment: true, createdAt: true },
    });

    return { user, reputation, featured, reviews };
  }

  html(data: Awaited<ReturnType<CreatorCardService['byHandle']>>, baseUrl: string): string {
    const { user, reputation, featured, reviews } = data;
    const p = user.creatorProfile;
    const esc = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const h = reputation.history;

    /**
     * Accounts the creator actually connected, with the last figure the
     * platform returned.
     *
     * The query has always loaded these — connected accounts, their newest
     * snapshot, its `fetchedAt` and its `source` — and the page never rendered
     * one. So a creator who completed a real OAuth connection and had their
     * followers read from Instagram's own API was still presented to brands
     * under the line "this figure is typed in by the creator and is not
     * verified", because that line was written before the sync existed and
     * nothing revisited it. Under-claiming, where everything else found in this
     * area over-claimed.
     */
    /*
     * Absent means default, and the default is to show — the same rule
     * `findPublicProfile` states, for the same reason: a privacy row only
     * exists once somebody has changed something, so reading a missing one as
     * "hide" would blank every existing card the day this shipped.
     */
    const showAudienceSize = user.privacy?.showAudienceSize ?? true;
    const showRates = user.privacy?.showRates ?? true;

    const synced = showAudienceSize
      ? (user.socialAccounts ?? [])
          .map((a) => ({ ...a, latest: a.snapshots[0] }))
          .filter((a) => a.latest !== undefined)
      : [];

    const facts: [string, string][] = [];
    if (h.campaignsCompleted > 0) facts.push(['Campaigns completed', String(h.campaignsCompleted)]);
    if (h.distinctBrands > 0) facts.push(['Brands worked with', String(h.distinctBrands)]);
    if (h.repeatBrands > 0) facts.push(['Brands who booked again', String(h.repeatBrands)]);
    if (h.milestonesDelivered > 0)
      facts.push(['Delivered on time', `${h.milestonesOnTime} of ${h.milestonesDelivered}`]);
    if (h.averageRating != null) facts.push(['Average rating', `${h.averageRating} / 5`]);

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(user.name)} · Instilify</title>
  <meta property="og:title" content="${esc(user.name)} on Instilify" />
  <meta property="og:description" content="${esc(p?.niche ?? 'Creator')}${
    reputation.rated ? ` · ${h.campaignsCompleted} campaigns completed` : ''
  }" />
  <style>
    :root { color-scheme: light; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
           background: #f4f4f7; color: #14142e; margin: 0; padding: 28px 16px; }
    .card { max-width: 560px; margin: 0 auto; background: #fff; border-radius: 16px;
            padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
    .top { display: flex; align-items: center; gap: 16px; }
    .avatar { width: 64px; height: 64px; border-radius: 32px; background: #7c5cfc; color: #fff;
              display: flex; align-items: center; justify-content: center; font-size: 26px; font-weight: 800; }
    .name { font-size: 22px; font-weight: 700; margin: 0; }
    .handle { color: #6b6b8d; font-size: 14px; }
    .bio { font-size: 14px; line-height: 22px; margin-top: 16px; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .chip { background: #f0f0f5; border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 600; }
    h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .9px; color: #6b6b8d;
         margin: 28px 0 10px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 10px 0; border-bottom: 1px solid #ececf2; font-size: 14px; }
    td:last-child { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
    .score { font-size: 40px; font-weight: 800; }
    .scoreNote { color: #6b6b8d; font-size: 12px; }
    .work a { display: block; padding: 12px 14px; background: #f7f7fa; border-radius: 10px;
              margin-bottom: 8px; text-decoration: none; color: #14142e; font-size: 14px; font-weight: 600; }
    .review { border-left: 3px solid #ececf2; padding-left: 14px; margin-bottom: 14px; }
    .stars { color: #ffb347; font-size: 13px; }
    .rev { color: #4a4a68; font-size: 14px; line-height: 21px; margin-top: 4px; }
    .foot { margin-top: 28px; border-top: 1px solid #ececf2; padding-top: 16px;
            color: #6b6b8d; font-size: 12px; line-height: 19px; }
    @media print { body { background: #fff; padding: 0; } .card { box-shadow: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="card">
    <div class="top">
      <div class="avatar">${esc((user.name || '?').charAt(0).toUpperCase())}</div>
      <div>
        <p class="name">${esc(user.name)}${user.verified ? ' ✓' : ''}</p>
        <div class="handle">@${esc(user.handle ?? '')}${p?.locationCity ? ' · ' + esc(p.locationCity) : ''}</div>
      </div>
    </div>

    ${user.bio ? `<p class="bio">${esc(user.bio)}</p>` : ''}

    <div class="chips">
      ${p?.niche ? `<span class="chip">${esc(p.niche)}</span>` : ''}
      ${(p?.platforms ?? []).map((x) => `<span class="chip">${esc(String(x))}</span>`).join('')}
      ${showRates && p?.ratePerPost && p.ratePerPost > 0n ? `<span class="chip">From ₹${fromMinor(p.ratePerPost).toLocaleString('en-IN')} / post</span>` : ''}
    </div>

    ${
      synced.length > 0
        ? `<h2>Reach — read from the platform</h2>
           <table>
             ${synced
               .map(
                 (a) =>
                   `<tr><td>${esc(String(a.platform))}${a.username ? ' · @' + esc(a.username) : ''}</td><td>${a.latest!.followers.toLocaleString('en-IN')}</td></tr>`,
               )
               .join('')}
             <tr><td>Last read</td><td>${new Date(
               Math.max(...synced.map((a) => new Date(a.latest!.fetchedAt).getTime())),
             ).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</td></tr>
           </table>
           <p class="scoreNote">
             This creator connected their account and Instilify read these figures from the
             platform itself. It is a reading taken on that date, not a live number.
           </p>`
        : ''
    }
    ${
      showAudienceSize && p?.totalFollowers
        ? `<h2>Reach — stated by the creator</h2>
           <table>
             <tr><td>Followers${p.instagramHandle ? ' · @' + esc(p.instagramHandle) : ''}</td><td>${p.totalFollowers.toLocaleString('en-IN')}</td></tr>
             ${p.followersUpdatedAt ? `<tr><td>Last updated</td><td>${new Date(p.followersUpdatedAt).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</td></tr>` : ''}
           </table>
           <p class="scoreNote">
             ${
               synced.length > 0
                 ? 'This figure is typed in by the creator, and is separate from the connected figures above.'
                 : 'This creator has not connected an account, so this figure is typed in by them and is <strong>not verified</strong>.'
             }${
               p.followerProofUrl
                 ? ` They have attached <a href="${esc(p.followerProofUrl)}" rel="noopener noreferrer">a screenshot of their analytics</a> — judge it for yourself.`
                 : synced.length > 0
                   ? ''
                   : ' No screenshot attached.'
             }
           </p>`
        : ''
    }

    ${
      reputation.rated
        ? `<h2>Verified on Instilify</h2>
           <div class="score">${reputation.score}<span class="scoreNote"> / 100</span></div>
           <div class="scoreNote">Built from deals that settled on Instilify — not from follower count.</div>
           <table>${facts.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`
        : `<h2>Verified on Instilify</h2>
           <p class="scoreNote">No completed campaigns on Instilify yet, so there is nothing verified to show.
           This card will fill in as deals finish.</p>`
    }

    ${
      featured.length
        ? `<h2>Selected work</h2><div class="work">${featured
            .map(
              (f) =>
                `<a href="${esc(f.url)}" rel="noopener noreferrer">${esc(f.milestone?.title ?? 'Deliverable')}</a>`,
            )
            .join('')}</div>`
        : ''
    }

    ${
      reviews.length
        ? `<h2>What brands said</h2>${reviews
            .map(
              (r) =>
                `<div class="review"><div class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</div>${
                  r.comment ? `<div class="rev">${esc(r.comment)}</div>` : ''
                }</div>`,
            )
            .join('')}`
        : ''
    }

    <div class="foot">
      Every figure here comes from campaigns completed on Instilify, where the payment was held in
      escrow and released against approved work.
      <br /><br />
      Not shown: ${WITHHELD.join(', ')}.
      <br /><br />
      <a href="${esc(baseUrl)}">instilify</a>
    </div>
  </div>
</body>
</html>`;
  }
}
