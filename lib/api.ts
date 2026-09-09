import type { Cancellation, RefundView } from './resolution';
import { getItem, setItem, removeItem } from './storage';

/**
 * Where the API lives.
 *
 * The production host was hardcoded with no way to override it, so a staging
 * or preview build pointed at production — there was no way to run the app
 * against anything else without editing this file.
 *
 * `EXPO_PUBLIC_*` is inlined at build time, which is what makes it usable in
 * an EAS profile per environment.
 */
const HOST = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '')
  || (__DEV__ ? 'http://localhost:3001' : 'https://api.instilify.com');

const API_BASE = `${HOST}/api`;

/**
 * The host without the `/api` prefix, for the one link people share.
 *
 * A tracking link is pasted into a bio or a WhatsApp message, so it is served
 * outside the prefix — `main.ts` excludes `GET t/:code` for exactly that. The
 * screen that copies it used to hardcode `https://api.instilify.com/t/<code>`,
 * which was wrong twice over: it pointed at production from every environment,
 * and at a path that answered 404 until the exclusion existed.
 */
export const PUBLIC_HOST = HOST;
const WS_BASE = HOST;

const TOKEN_KEY = 'instilify.accessToken';
const REFRESH_KEY = 'instilify.refreshToken';

/**
 * Carries the HTTP status so callers can tell an expired session (401) from a
 * dead network (status 0). Treating those the same is what silently signed
 * users out whenever the app opened offline.
 */

/**
 * What signing in produced. A discriminated result rather than a token object
 * with a flag, so a caller cannot read tokens that are not there.
 */
export type LoginResult =
  | { twoFactorRequired: true; pendingToken: string; expiresIn: number }
  | { twoFactorRequired: false };

export type TwoFactorStatus = {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesRemaining: number;
};

/** Only what the server will disclose — never a token or a hash. */
export type AuthSession = {
  id: string;
  device: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
};

/**
 * The actions the server will mint a proof for. Mirrors the server-side enum;
 * anything else is refused there, so this cannot widen what is possible.
 */
/**
 * The agency views, all scoped to an organisation.
 *
 * Every money field is a string of paise, matching the server. They arrive as
 * strings because a rupee total in an agency's range overflows the precision a
 * JavaScript number keeps for integers, and because the server has no business
 * deciding how the app formats currency.
 */
/**
 * Whether the marketplace is working.
 *
 * `value` is null when there is nothing to divide, and `of` is the denominator
 * so a rate over three campaigns cannot pass as a trend.
 */
export type MetricRate = { value: number | null; of: number; reason: string | null };
export type MetricDuration = { medianHours: number | null; samples: number; reason: string | null };

export type ProductMetrics = {
  /** Slots filled over slots asked for, weighted by campaign size. */
  fillRate: MetricRate;
  fullyFilled: MetricRate;
  timeToFirstMatch: MetricDuration;
  /** Brands that funded an escrow, over brands that signed up. */
  brandActivation: MetricRate;
  /** Creators accepted onto a campaign, over creators that signed up. */
  creatorActivation: MetricRate;
  caveats: string[];
};

/** What a brand owes one creator on one campaign, in confirmed commissions. */
export type CommissionsOwed = {
  creator: { id: string; name: string; handle: string | null; avatarUrl: string | null };
  campaign: { id: string; title: string };
  /** Paise, as a string. */
  totalMinor: string;
  oldestPayableAt: string | null;
  count: number;
};

/**
 * A brand advertising as a creator — Meta Partnership Ads, TikTok Spark Ads.
 *
 * `verified` is always false and that is the design, not a placeholder. The
 * creator generates the code in their own account and pastes it in; nothing
 * checks it, because checking needs Meta app review and TikTok's marketing
 * API. A status that implied a check nobody made would be worse than none.
 */
export type AdPermissionPlatform = 'INSTAGRAM' | 'FACEBOOK' | 'TIKTOK';
export type AdPermissionStatus = 'REQUESTED' | 'GRANTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED';

export type AdPermission = {
  id: string;
  status: AdPermissionStatus;
  platform: AdPermissionPlatform;
  contentId: string | null;
  message: string;
  durationDays: number;
  requestedAt: string;
  grantedAt: string | null;
  expiresAt: string | null;
  revokedReason: string;
  /** Always false. See the note above. */
  verified: false;
  creator?: { id: string; name: string; handle: string | null; avatarUrl: string | null };
  brand?: { id: string; name: string; handle: string | null; avatarUrl: string | null };
  campaign?: { id: string; title: string };
};

/** Only ever returned to the brand a permission was granted to, while it is live. */
export type AdPermissionWithCode = AdPermission & {
  authorizationCode: string | null;
  /** The stored code would not decrypt — ask again rather than keep waiting. */
  codeUnreadable: boolean;
};

/**
 * Which categories of push a person will accept.
 *
 * There is no `pushPayment` or `pushEscrow`, and that is the design rather
 * than an oversight: this platform holds people's money, and the notification
 * that money moved is the one that lets somebody notice a release they did not
 * agree to. The server has no column for them either, so a request carrying
 * one is refused rather than quietly ignored.
 */
export type PushPreferences = {
  pushCampaign: boolean;
  pushApplication: boolean;
  pushMessage: boolean;
  pushContract: boolean;
  pushReview: boolean;
  pushMilestone: boolean;
  pushSystem: boolean;
};

/**
 * Why somebody is being reported.
 *
 * A closed list because staff sort a queue by it, and because the reason
 * decides what happens next: money taken off-platform is a policy matter,
 * harassment is an urgent one.
 */
export type ReportReason =
  | 'HARASSMENT'
  | 'SPAM'
  | 'SCAM'
  | 'IMPERSONATION'
  | 'OFF_PLATFORM_PAYMENT'
  | 'INAPPROPRIATE_CONTENT'
  | 'OTHER';

export type ReportStatus = 'OPEN' | 'REVIEWING' | 'UPHELD' | 'DISMISSED';

type BriefAccount = {
  id: string;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
};

export type MyReport = {
  id: string;
  reason: ReportReason;
  status: ReportStatus;
  createdAt: string;
  subject: BriefAccount;
  /** Never the staff resolution — that is a note about a third party's account. */
};

export type BlockedAccount = {
  id: string;
  reason: string;
  createdAt: string;
  blocked: BriefAccount;
};

/** Staff only. `urgency` is derived per request, never stored. */
export type ReportQueueEntry = {
  id: string;
  reason: ReportReason;
  detail: string;
  status: ReportStatus;
  createdAt: string;
  conversationId: string | null;
  campaignId: string | null;
  urgency: 'urgent' | 'elevated' | 'normal';
  /** How many reports about this person staff have already upheld. */
  priorUpheld: number;
  reporter: { id: string; name: string; handle: string | null };
  subject: { id: string; name: string; handle: string | null; suspendedAt: string | null };
};

/**
 * What a creator has been like to work with.
 *
 * Every figure is nullable and carries its own reason when it is null — a new
 * creator has no record, and a zero would read as a bad one. The server's
 * `reliability.ts` holds the rules; this is only their shape.
 */
export type ReliabilityFigure = {
  value: number | null;
  samples: number;
  /** Present exactly when `value` is null. */
  reason: string | null;
};

export type Reliability = {
  /** Typical hours to answer an offer. */
  replyHours: ReliabilityFigure;
  /** Share of deadlines met, 0–1. */
  onTimeRate: ReliabilityFigure;
  /** Typical revision rounds per approved milestone. */
  revisions: ReliabilityFigure;
  caveats: string[];
};

export type AgencyOverview = {
  /**
   * Null when the caller's role in the organisation does not include
   * financials — not zero, and not an error.
   *
   * Owners and admins see the figures; everyone below sees the work without
   * them. `AgencyDashboard.financialsVisible` says which of the two happened,
   * because a withheld number and an absent one are the same on screen and
   * only one of them is worth explaining to the person looking.
   */
  budgetCommitted: string | null;
  budgetSpent: string | null;
  campaignsTotal: number;
  campaignsLive: number;
  rosterSize: number;
  deliverablesAwaitingReview: number;
};

export type AgencyDashboard = {
  overview: AgencyOverview;
  /** False for a member below admin. See `AgencyOverview.budgetCommitted`. */
  financialsVisible: boolean;
  scope: string;
};

export type AgencyClient = {
  id: string;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
  companyName: string | null;
  industry: string | null;
  campaignsTotal: number;
  campaignsLive: number;
  /** Null unless the caller's org role includes financials. */
  budgetCommitted: string | null;
};

export type AgencyRosterEntry = {
  id: string;
  status: 'PENDING' | 'ACTIVE' | 'REVOKED' | 'EXPIRED';
  /** Delegation is the creator's to grant, so this is not the same as status. */
  approvedByCreator: boolean;
  scope: string[];
  validFrom: string;
  validUntil: string | null;
  managedBy: { id: string; name: string };
  creator: {
    id: string; name: string; handle: string | null; avatarUrl: string | null;
    niche: string | null; category: string | null;
  };
};

export type AgencyInvoice = {
  id: string; number: string; status: string; total: string; currency: string;
  dueDate: string | null; paidAt: string | null; createdAt: string;
  direction: 'outgoing' | 'incoming';
  fromUser: { id: string; name: string };
  toUser: { id: string; name: string };
};

export type AgencyBilling = {
  totalBilled: string;
  outstandingReceivable: string;
  invoices: AgencyInvoice[];
  scope: string;
};

export type Organization = {
  id: string; name: string; slug: string; logoUrl: string | null;
  industry: string | null; website: string | null; size: string | null;
  tier: string; createdAt: string;
  memberCount: number;
  yourRole: string | null;
  joinedAt: string | null;
};

export type OrgMember = {
  id: string; role: string; joinedAt: string;
  user: { id: string; name: string; email: string; avatarUrl: string | null };
};

export type PrivacySettings = {
  /** Whether this creator appears in brand-facing search. */
  discoverable: boolean;
  /** Whether follower counts and engagement show on the public profile. */
  showAudienceSize: boolean;
  /** Whether the advertised rate per post shows on the public profile. */
  showRates: boolean;
  /** Whether someone with no existing deal can open a conversation. */
  allowDirectMessages: boolean;
};

export type StepUpAction =
  | 'DISABLE_TWO_FACTOR'
  | 'REGENERATE_RECOVERY_CODES'
  | 'CHANGE_PAYOUT_ACCOUNT'
  | 'DELETE_ACCOUNT'
  | 'EXPORT_DATA';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** The server rejected the session, as opposed to never being reached. */
  get isAuthFailure() {
    return this.status === 401 || this.status === 403;
  }
}

export type UploadedFile = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  folder: string;
  /** Time-limited. Do not persist it — call refreshFileUrl when it expires. */
  url: string;
  expiresIn: number;
  createdAt: string;
};

export type OfferStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'COUNTERED' | 'WITHDRAWN' | 'EXPIRED';

export type Offer = {
  id: string;
  applicationId: string;
  proposedById: string;
  /** Paise. */
  amount: string;
  deliverables: string;
  message: string;
  deadline: string | null;
  revisionLimit: number | null;
  usageRights: string;
  exclusivityDays: number | null;
  status: OfferStatus;
  expiresAt: string | null;
  respondedAt: string | null;
  createdAt: string;
  proposedBy?: { id: string; name: string; handle: string; avatarUrl: string | null };
};

export type MilestoneStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'SUBMITTED'
  | 'REVISION_REQUESTED'
  | 'APPROVED'
  | 'PAID';

export type Milestone = {
  id: string;
  campaignId: string;
  creatorId: string | null;
  title: string;
  description: string | null;
  /** Paise. The deal value; a release pays this net of the platform fee. */
  amount: string;
  status: MilestoneStatus;
  dueDate: string | null;
  deliverableUrl: string | null;
  revisionNotes: string;
  revisionCount: number;
  submittedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  creator?: { id: string; name: string; handle: string; avatarUrl: string | null };
};

export type DeliverableVersion = {
  id: string;
  version: number;
  url: string;
  note: string;
  status: 'SUBMITTED' | 'APPROVED' | 'REVISION_REQUESTED';
  reviewComments: string;
  reviewedAt: string | null;
  createdAt: string;
  submittedBy?: { id: string; name: string; handle: string };
};

/**
 * A brand's record, as the platform observed it.
 *
 * The `known: false` variants are deliberate and must be rendered as such: a
 * ratio below its threshold is not zero, and showing zero would hand a brand a
 * clean record they have not earned.
 */
export type BrandTrust = {
  id: string;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
  industry: string | null;
  website: string | null;
  /** Identity checked by Instilify. Not a quality judgement. */
  verified: boolean;
  memberSince: string;
  standing: 'new' | 'established';
  note: string | null;
  history: {
    campaignsCompleted: number;
    dealsFunded: number;
    dealsSettled: number;
    creatorsWorkedWith: number;
  };
  payment:
    | { known: false; payments: number; reason: 'no-payments' | 'not-enough-payments' }
    | { known: true; payments: number; medianHours: number; slowestHours: number; summary: string };
  cancellationRate: { known: false } | { known: true; percent: number; of: number };
  disputeRate: { known: false } | { known: true; percent: number; of: number };
  reviews: { known: false; count: number } | { known: true; count: number; average: number };
  /** The thresholds behind the figures, so a reader can check rather than trust. */
  basis: { payment: string; rates: string; reviews: string; withheld: string[] };
};

/** A signed statement of what a creator was actually paid, over a closed period. */
export type EarningsProof = {
  id: string;
  periodStart: string;
  periodEnd: string;
  dealCount: number;
  brandCount: number;
  grossPaise: string | number;
  issuedAt: string;
  revokedAt: string | null;
  /** Already signed by the server. Never built on the client. */
  sharePath: string;
};

export type ReputationFactor = {
  name: string;
  /** 0–100, or null when there was nothing to measure. */
  value: number | null;
  weight: number;
  counted: boolean;
  detail: string;
};

export type Reputation = {
  creatorId: string;
  rated: boolean;
  score: number | null;
  reason?: string;
  weights: Record<string, number>;
  factors: ReputationFactor[];
  history: {
    campaignsCompleted: number;
    distinctBrands: number;
    repeatBrands: number;
    milestonesDelivered: number;
    milestonesOnTime: number;
    disputes: number;
    reviewCount: number;
    averageRating: number | null;
  };
};

export type TimelineEvent = {
  at: string;
  action: string;
  label: string;
  actor: { id: string; name: string; handle: string; avatarUrl: string | null } | null;
  resourceType: string;
  resourceId: string | null;
};

type RequestOptions = {
  method?: string;
  body?: any;
  headers?: Record<string, string>;
};

class ApiClient {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private refreshPromise: Promise<void> | null = null;

  async init() {
    this.accessToken = await getItem(TOKEN_KEY);
    this.refreshToken = await getItem(REFRESH_KEY);
  }

  async setTokens(access: string, refresh: string) {
    this.accessToken = access;
    this.refreshToken = refresh;
    await setItem(TOKEN_KEY, access);
    await setItem(REFRESH_KEY, refresh);
  }

  async clearTokens() {
    this.accessToken = null;
    this.refreshToken = null;
    await removeItem(TOKEN_KEY);
    await removeItem(REFRESH_KEY);
  }

  getAccessToken() {
    return this.accessToken;
  }

  /**
   * Whether there is anything left to authenticate with.
   *
   * An expired access token alongside a live refresh token is still a session —
   * the next request renews it. Neither is not, and the caller needs to be able
   * to tell that apart from "the access token happens to be missing right now".
   */
  hasSession() {
    return Boolean(this.accessToken || this.refreshToken);
  }

  getWsBase() {
    return WS_BASE;
  }

  private async refreshAccessToken(): Promise<void> {
    if (!this.refreshToken) throw new Error('No refresh token');
    
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: this.refreshToken }),
    });

    if (!res.ok) {
      await this.clearTokens();
      throw new Error('Token refresh failed');
    }

    const data = await res.json();
    await this.setTokens(data.accessToken, data.refreshToken);
  }

  async request<T = any>(path: string, options: RequestOptions = {}): Promise<T> {
    const { method = 'GET', body, headers = {} } = options;

    const doFetch = async () => {
      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        ...headers,
      };

      if (this.accessToken) {
        reqHeaders['Authorization'] = `Bearer ${this.accessToken}`;
      }

      try {
        return await fetch(`${API_BASE}${path}`, {
          method,
          headers: reqHeaders,
          ...(body && { body: JSON.stringify(body) }),
        });
      } catch {
        throw new ApiError(0, 'Cannot reach the server. Check your connection.');
      }
    };

    let res = await doFetch();

    // Auto-refresh on 401
    if (res.status === 401 && this.refreshToken) {
      if (!this.refreshPromise) {
        this.refreshPromise = this.refreshAccessToken().finally(() => {
          this.refreshPromise = null;
        });
      }
      await this.refreshPromise;
      res = await doFetch();
    }

    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new ApiError(res.status, error.message || `API error ${res.status}`);
    }

    return res.json();
  }

  // ── Auth ──

  async register(name: string, email: string, password: string, role: 'CREATOR' | 'BRAND') {
    const data = await this.request('/auth/register', {
      method: 'POST',
      body: { name, email, password, role },
    });
    await this.setTokens(data.accessToken, data.refreshToken);
    return data;
  }

  /**
   * A correct password is no longer the whole of signing in.
   *
   * When the account has two-factor on, the server returns a pending ticket and
   * *no* tokens. This used to call `setTokens(data.accessToken, ...)`
   * regardless, storing `undefined` under the access-token key — so turning on
   * two-factor left the app believing it was signed in while holding nothing it
   * could authenticate with.
   *
   * Tokens are stored only when the server actually issued them.
   */
  async login(email: string, password: string): Promise<LoginResult> {
    const data = await this.request('/auth/login', {
      method: 'POST',
      body: { email, password },
    });

    if (data.twoFactorRequired) {
      return { twoFactorRequired: true, pendingToken: data.pendingToken, expiresIn: data.expiresIn };
    }

    await this.setTokens(data.accessToken, data.refreshToken);
    return { twoFactorRequired: false };
  }

  /**
   * Exchanges the pending ticket and a second factor for a real session.
   *
   * The ticket is passed through and never stored: it is not a credential the
   * app can use for anything, and keeping it would only widen the window in
   * which a captured one is useful.
   */
  async completeTwoFactor(
    pendingToken: string,
    proof: { code?: string; recoveryCode?: string },
  ): Promise<void> {
    const data = await this.request('/auth/2fa/complete', {
      method: 'POST',
      body: { pendingToken, ...proof },
    });
    await this.setTokens(data.accessToken, data.refreshToken);
  }

  // ── Account security ───────────────────────────────────────────────────

  twoFactorStatus(): Promise<TwoFactorStatus> {
    return this.request('/auth/2fa');
  }

  /** Returns the secret once. It is never retrievable again. */
  beginTwoFactorEnrolment(): Promise<{ secret: string; uri: string }> {
    return this.request('/auth/2fa/enroll', { method: 'POST' });
  }

  /** Turns the factor on, and returns the recovery codes once. */
  confirmTwoFactorEnrolment(code: string): Promise<{ recoveryCodes: string[] }> {
    return this.request('/auth/2fa/verify-enrollment', { method: 'POST', body: { code } });
  }

  /**
   * Re-authenticates for one specific action.
   *
   * The action is part of the proof: one obtained to disable two-factor cannot
   * move a payout account, because the person only agreed to the first.
   */
  stepUp(
    action: StepUpAction,
    proof: { code?: string; recoveryCode?: string; password?: string },
  ): Promise<{ stepUpToken: string; expiresAt: string }> {
    return this.request('/auth/step-up', { method: 'POST', body: { action, ...proof } });
  }

  disableTwoFactor(stepUpToken: string): Promise<{ message: string }> {
    return this.request('/auth/2fa/disable', { method: 'POST', body: { stepUpToken } });
  }

  regenerateRecoveryCodes(stepUpToken: string): Promise<{ success: boolean; recoveryCodes: string[] }> {
    return this.request('/auth/2fa/recovery-codes/regenerate', {
      method: 'POST',
      body: { stepUpToken },
    });
  }

  sessions(refreshToken?: string): Promise<AuthSession[]> {
    // The current device is identified by the token it holds, not by position.
    return this.request('/auth/sessions', {
      method: 'POST',
      body: refreshToken ? { refreshToken } : {},
    });
  }

  revokeSession(id: string): Promise<{ message: string }> {
    return this.request(`/auth/sessions/${id}/revoke`, { method: 'POST' });
  }

  revokeOtherSessions(refreshToken?: string): Promise<{ revoked: number }> {
    return this.request('/auth/sessions/revoke-others', {
      method: 'POST',
      body: refreshToken ? { refreshToken } : {},
    });
  }

  /** The refresh token, so the current session can be identified server-side. */
  currentRefreshToken(): string | null {
    return this.refreshToken;
  }

  /** Google proves identity; it does not satisfy a configured second factor. */
  async googleAuth(idToken: string): Promise<LoginResult & { isNew?: boolean }> {
    const data = await this.request('/auth/google', {
      method: 'POST',
      body: { idToken },
    });

    if (data.twoFactorRequired) {
      return {
        twoFactorRequired: true,
        pendingToken: data.pendingToken,
        expiresIn: data.expiresIn,
        isNew: data.isNew,
      };
    }

    await this.setTokens(data.accessToken, data.refreshToken);
    return { twoFactorRequired: false, isNew: data.isNew };
  }

  // ── Password reset ──

  forgotPassword(email: string) {
    return this.request('/auth/forgot-password', { method: 'POST', body: { email } });
  }
  /** OTP is exactly 6 characters server-side. */
  verifyOtp(email: string, otp: string) {
    return this.request<{ valid: boolean }>('/auth/verify-otp', { method: 'POST', body: { email, otp } });
  }
  /**
   * Change your password while signed in.
   *
   * Every other session is signed out server-side, which is the point — so the
   * caller keeps its own tokens and everything else has to log in again.
   */
  changePassword(currentPassword: string, newPassword: string) {
    return this.request('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
  }

  resetPassword(email: string, otp: string, newPassword: string) {
    return this.request('/auth/reset-password', { method: 'POST', body: { email, otp, newPassword } });
  }

  async logout() {
    if (this.refreshToken) {
      // Deliberately swallowed. Telling the server to revoke the token is the
      // preferred outcome, but signing out locally must happen either way — a
      // user on a dead network who taps Log out has to end up logged out, not
      // stuck in a session because the request failed. The token is revoked
      // server-side on next use anyway, since rotation detects a replay.
      await this.request('/auth/logout', {
        method: 'POST',
        body: { refreshToken: this.refreshToken },
      }).catch(() => {});
    }
    await this.clearTokens();
  }

  // ── Users ──

  getMe() { return this.request('/users/me'); }
  /** Somebody else's public profile — no email, push token or provider ids. */
  getUser(id: string) { return this.request(`/users/${id}`); }
  updateMe(data: any) { return this.request('/users/me', { method: 'PUT', body: data }); }
  /** A brand's company details. Nothing wrote to BrandProfile before this. */
  updateBrandProfile(data: { companyName?: string; industry?: string; website?: string }) {
    return this.request('/users/me/brand-profile', { method: 'PUT', body: data });
  }

  updateCreatorProfile(data: any) { return this.request('/users/me/creator-profile', { method: 'PUT', body: data }); }
  updatePushToken(pushToken: string) { return this.request('/users/me/push-token', { method: 'PUT', body: { pushToken } }); }

  // ── Global Search ──
  searchGlobal(query: string, filter?: string) {
    const params = new URLSearchParams({ q: query });
    if (filter && filter !== 'all') params.append('filter', filter);
    return this.request(`/search?${params.toString()}`);
  }

  // ── Discover & Market ──
  getCreators(filters: any) {
    const params = new URLSearchParams(Object.entries(filters).filter(([_, v]) => v !== undefined) as any);
    return this.request(`/discover/creators?${params.toString()}`);
  }
  getLeaderboard(category: string) {
    return this.request(`/discover/leaderboard?category=${category}`);
  }
  getHashtagAnalytics(hashtag: string) {
    return this.request(`/discover/hashtags/${encodeURIComponent(hashtag)}`);
  }
  getCollabSuggestions() {
    return this.request('/discover/collab-suggestions');
  }
  getPlatformBreakdown() {
    return this.request('/discover/platform-breakdown');
  }

  // ── Campaigns ──

  /**
   * Open campaigns, filtered by the server.
   *
   * `minBudget` and `maxBudget` are paise. Filtering a downloaded page on the
   * client meant "campaigns over ₹20,000" really meant "the ones on this page
   * over ₹20,000", which looks like a filter and behaves like a coincidence.
   */
  getCampaigns(params?: {
    status?: string;
    niche?: string;
    minBudget?: number;
    maxBudget?: number;
    page?: number;
  }) {
    const qs = new URLSearchParams(params as any).toString();
    return this.request(`/campaigns${qs ? `?${qs}` : ''}`);
  }
  getMyCampaigns(page?: number) { return this.request(`/campaigns/mine${page ? `?page=${page}` : ''}`); }
  getCampaign(id: string) { return this.request(`/campaigns/${id}`); }
  createCampaign(data: any) { return this.request('/campaigns', { method: 'POST', body: data }); }
  generateAICampaign(prompt: string) { return this.request('/campaigns/ai/generate', { method: 'POST', body: { prompt } }); }
  updateCampaign(id: string, data: any) { return this.request(`/campaigns/${id}`, { method: 'PUT', body: data }); }

  /**
   * Run the same brief again.
   *
   * Comes back as a DRAFT with no dates: the brief carries over, the old
   * campaign's spend, applicant counts and deadlines do not.
   */
  duplicateCampaign(id: string): Promise<{ id: string; title: string; status: string }> {
    return this.request(`/campaigns/${id}/duplicate`, { method: 'POST' });
  }
  applyCampaign(id: string, pitch: string, rate?: number) {
    return this.request(`/campaigns/${id}/apply`, { method: 'POST', body: { pitch, proposedRate: rate } });
  }
  /** The brand's private note on an applicant. */
  setApplicationNote(appId: string, note: string) {
    return this.request(`/campaigns/applications/${appId}/note`, { method: 'PUT', body: { note } });
  }

  /**
   * `reason` is the brand's own words, sent to the creator with a rejection.
   *
   * A creator who is turned down silently learns nothing and remembers the
   * platform as the place that ignored them.
   */
  updateApplication(appId: string, status: string, reason?: string) {
    return this.request(`/campaigns/applications/${appId}`, {
      method: 'PUT',
      body: { status, ...(reason ? { reason } : {}) },
    });
  }

  // ── Chat ──

  getConversations() { return this.request('/chat/conversations'); }
  createConversation(userId: string) { return this.request('/chat/conversations', { method: 'POST', body: { userId } }); }
  /**
   * Sends over HTTP, for when the socket is not there.
   *
   * The websocket is the fast path and stays the default; this is what makes a
   * dropped connection a slower send rather than no send at all.
   */
  sendMessageHttp(conversationId: string, text: string, attachmentUrl?: string) {
    return this.request(`/chat/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: { text, ...(attachmentUrl && { attachmentUrl }) },
    });
  }

  getMessages(conversationId: string, cursor?: string) {
    return this.request(`/chat/conversations/${conversationId}/messages${cursor ? `?cursor=${cursor}` : ''}`);
  }

  // ── Wallet ──

  getBalance() { return this.request('/wallet/balance'); }
  /** Escrows the caller is party to, either side. */
  getEscrows() { return this.request('/wallet/escrows'); }
  getTransactions(page?: number) { return this.request(`/wallet/transactions${page ? `?page=${page}` : ''}`); }
  fundEscrow(campaignId: string, creatorUserId: string, amount: number) {
    return this.request('/wallet/escrow/fund', {
      method: 'POST',
      body: { campaignId, creatorUserId, amount },
    });
  }
  /**
   * Releases against one named milestone.
   *
   * `milestoneId` is required on any campaign that uses milestones — the
   * server refuses a release that does not say what it is paying for. `amount`
   * is the milestone's value **net of the platform fee** withheld at funding,
   * not its gross amount.
   */
  releaseEscrow(escrowId: string, creatorUserId: string, amount: number, milestoneId?: string) {
    return this.request('/wallet/escrow/release', {
      method: 'POST',
      body: { escrowId, creatorUserId, amount, ...(milestoneId && { milestoneId }) },
    });
  }
  /**
   * What this escrow can pay out right now, and the exact figure for each.
   *
   * The amount is net of the platform fee withheld at funding, and the server
   * is the only thing that computes it — working it out on the client would be
   * the same money arithmetic in two places.
   */
  /**
   * Whether an escrow has actually been paid for.
   *
   * The app cannot answer this itself. A payer returning from checkout proves
   * they came back, not that the payment settled — they may have cancelled, or
   * the bank may still be deciding. The escrow becomes FUNDED when the
   * provider's webhook confirms it, so this is what the app waits on.
   */
  getEscrowStatus(escrowId: string): Promise<{
    escrowId: string;
    campaignId: string;
    status: string;
    funded: boolean;
    /** The last attempt was refused. Still not funded, but retrying is the fix. */
    lastPaymentFailed: boolean;
    amount: string;
  }> {
    return this.request(`/wallet/escrow/${escrowId}/status`);
  }

  /**
   * A link the brand can open to pay this escrow.
   *
   * Signed and short-lived — the page it opens carries no bearer token, so
   * the signature on the URL is what authorises it. Refused once the escrow
   * is funded, because a second payment is money that has to be given back.
   */
  // ── The nine features built on 9 Sep 2026 ──
  //
  // Every one of these had a working server route and no way in from the app,
  // which `serverReach.test.ts` catches by design: "a route waiting for a
  // screen belongs in the failure list, not the allowlist." These are the way
  // in. Screens still have to be built on top of them.

  /** Your organisation's contract templates, plus the platform defaults. */
  listContractTemplates() {
    return this.request('/contracts/templates');
  }

  getContractTemplate(id: string) {
    return this.request(`/contracts/templates/${id}`);
  }

  createContractTemplate(body: { name: string; content: string; description?: string; category?: string; variables?: unknown[] }) {
    return this.request('/contracts/templates', { method: 'POST', body });
  }

  updateContractTemplate(id: string, body: Record<string, unknown>) {
    return this.request(`/contracts/templates/${id}`, { method: 'PATCH', body });
  }

  deleteContractTemplate(id: string) {
    return this.request(`/contracts/templates/${id}`, { method: 'DELETE' });
  }

  /** Fill a template's placeholders in and get the contract body back. */
  renderContractTemplate(id: string, values: Record<string, string | number>) {
    return this.request(`/contracts/templates/${id}/render`, { method: 'POST', body: { values } });
  }

  /** Copies of your own data. Built in the background; the link expires. */
  listDataExports() {
    return this.request('/account/exports');
  }

  getDataExport(id: string) {
    return this.request(`/account/exports/${id}`);
  }

  requestDataExport(type: 'contacts' | 'campaigns' | 'transactions') {
    return this.request('/account/exports', { method: 'POST', body: { type } });
  }

  /**
   * The plans, with prices as they actually stand.
   *
   * Every paid tier reads "Pricing not announced yet" — no rate is published,
   * and a screen must not render that as ₹0.
   */
  listPlans() {
    return this.request('/account/subscription/plans');
  }

  getSubscription() {
    return this.request('/account/subscription');
  }

  startPlanTrial(tier: string) {
    return this.request('/account/subscription/trial', { method: 'POST', body: { tier } });
  }

  cancelSubscription() {
    return this.request('/account/subscription/cancel', { method: 'POST' });
  }

  /**
   * A campaign's measured numbers, day by day.
   *
   * `totals.impressions` is summed over publications at each one's own latest
   * reading — never by adding the daily figures, which double-counts.
   */
  getCampaignSeries(campaignId: string, days = 30) {
    return this.request(`/analytics/campaigns/${campaignId}/series?days=${days}`);
  }

  listSavedReports() {
    return this.request('/analytics/reports');
  }

  getSavedReport(id: string) {
    return this.request(`/analytics/reports/${id}`);
  }

  createSavedReport(body: { name: string; type: string; filters?: Record<string, unknown>; columns?: string[]; schedule?: string | null; recipients?: string[] }) {
    return this.request('/analytics/reports', { method: 'POST', body });
  }

  updateSavedReport(id: string, body: Record<string, unknown>) {
    return this.request(`/analytics/reports/${id}`, { method: 'PATCH', body });
  }

  deleteSavedReport(id: string) {
    return this.request(`/analytics/reports/${id}`, { method: 'DELETE' });
  }

  runSavedReport(id: string) {
    return this.request(`/analytics/reports/${id}/run`, { method: 'POST' });
  }

  /** What a rule may listen for and do. Served, so the two cannot drift. */
  getAutomationVocabulary() {
    return this.request('/automations/vocabulary');
  }

  listAutomations() {
    return this.request('/automations');
  }

  getAutomation(id: string) {
    return this.request(`/automations/${id}`);
  }

  createAutomation(body: { name: string; triggerType: string; actions: unknown[]; description?: string; enabled?: boolean }) {
    return this.request('/automations', { method: 'POST', body });
  }

  updateAutomation(id: string, body: Record<string, unknown>) {
    return this.request(`/automations/${id}`, { method: 'PATCH', body });
  }

  deleteAutomation(id: string) {
    return this.request(`/automations/${id}`, { method: 'DELETE' });
  }

  /** Email a one-time sign-in link. Answers the same way for any address. */
  requestMagicLink(email: string) {
    return this.request('/auth/magic-link', { method: 'POST', body: { email } });
  }

  /**
   * The token arrives in the URL FRAGMENT, so the landing page reads it and
   * posts it here — a query string would reach history, logs and Referer.
   */
  consumeMagicLink(token: string) {
    return this.request('/auth/magic-link/consume', { method: 'POST', body: { token } });
  }

  listPasskeys() {
    return this.request('/auth/passkeys');
  }

  /** Enrolling adds a standing credential, so it needs a fresh step-up proof. */
  startPasskeyRegistration(stepUpToken: string) {
    return this.request('/auth/passkeys/register/start', { method: 'POST', body: { stepUpToken } });
  }

  finishPasskeyRegistration(response: unknown, deviceName?: string) {
    return this.request('/auth/passkeys/register/finish', { method: 'POST', body: { response, deviceName } });
  }

  removePasskey(id: string, stepUpToken: string) {
    return this.request(`/auth/passkeys/${id}/remove`, { method: 'POST', body: { stepUpToken } });
  }

  startPasskeyLogin(email: string) {
    return this.request('/auth/passkeys/login/start', { method: 'POST', body: { email } });
  }

  finishPasskeyLogin(email: string, response: unknown) {
    return this.request('/auth/passkeys/login/finish', { method: 'POST', body: { email, response } });
  }

  /** Settings an operator may change. Staff only; the server enforces it. */
  opsListConfig() {
    return this.request('/ops/config');
  }

  opsSetConfig(key: string, value: unknown) {
    return this.request(`/ops/config/${key}`, { method: 'PUT', body: { value } });
  }

  opsResetConfig(key: string) {
    return this.request(`/ops/config/${key}`, { method: 'DELETE' });
  }

  getCheckoutLink(escrowId: string) {
    return this.request(`/wallet/escrow/${escrowId}/checkout`) as Promise<{
      url: string;
      expiresAt: string;
      amountMinor: string;
      currency: string;
    }>;
  }

  /**
   * Whether this deal can be funded, and what is missing if not.
   *
   * Reasons rather than a boolean, because a brand needs to know what to fix:
   * a missing phone number, a creator who has not been accepted, a milestone
   * total that does not match. The endpoint was written to be asked before a
   * Fund button is offered and nothing had ever called it, so every one of
   * those arrived as a failed request instead.
   */
  getEscrowReadiness(campaignId: string, creatorUserId: string) {
    const q = new URLSearchParams({ campaignId, creatorUserId }).toString();
    return this.request(`/wallet/escrow/ready?${q}`);
  }

  getReleasable(escrowId: string): Promise<{
    escrowId: string;
    /** Paise still held for the creator. */
    remaining: string;
    /** Why nothing can be released, if that is the case. */
    blocked: string | null;
    usesMilestones: boolean;
    items: { milestoneId: string | null; title: string; payable: string }[];
  }> {
    return this.request(`/wallet/escrow/${escrowId}/releasable`);
  }

  /**
   * A shareable receipt for money that actually moved.
   *
   * Signed and time-limited, so a brand can forward it to an accountant who
   * has no Instilify login without it becoming a permanent public record of
   * someone's earnings.
   */
  getReceiptLink(escrowId: string): Promise<{ url: string; expiresAt: string }> {
    return this.request(`/wallet/escrow/${escrowId}/receipt`);
  }

  /**
   * A shareable one-pager of what the two sides agreed.
   *
   * Not a contract — nobody has signed anything and the page says so. It is
   * the single place the price, brief, terms and milestones appear together,
   * which is what neither party could point at before.
   */
  getAgreementLink(campaignId: string): Promise<{ url: string; expiresAt: string }> {
    return this.request(`/campaigns/${campaignId}/agreement`);
  }

  /** Whether the creator has a connected account payouts can reach. */
  payoutStatus() { return this.request('/wallet/payout/status'); }

  /**
   * Registers where a creator gets paid.
   *
   * Cashfree has no hosted onboarding page — the details are collected in the
   * app and registered as a beneficiary. Supply either a bank account with
   * IFSC, or a UPI id. Nothing is stored on the device or on our server; only
   * the provider's beneficiary id comes back.
   */
  registerPayoutAccount(details: {
    phone: string;
    name?: string;
    email?: string;
    bankAccount?: string;
    ifsc?: string;
    vpa?: string;
    /**
     * Required. This route decides where every future payout lands, so a
     * stolen access token alone must not be able to move it — the server
     * refuses without a fresh proof bound to CHANGE_PAYOUT_ACCOUNT.
     */
    stepUpToken: string;
  }) {
    return this.request('/wallet/payout/account', { method: 'POST', body: details });
  }

  /**
   * Withdraw to the registered payout account.
   *
   * `transferId` is the provider's reference for the transfer. The screen shows
   * it instead of inventing one — a made-up "TXN12345678" is worse than no
   * reference, because it looks like something support could trace.
   */
  requestPayout(amount: number): Promise<{ transferId: string; amount: string }> {
    return this.request('/wallet/payout', { method: 'POST', body: { amount } });
  }

  // ── Contracts ──
  //
  // The server has had these eight routes since the contracts module landed
  // and the client had no way to call any of them.

  getContracts(status?: string) {
    return this.request(`/contracts${status ? `?status=${status}` : ''}`);
  }
  getContract(id: string) { return this.request(`/contracts/${id}`); }
  getContractHistory(id: string) { return this.request(`/contracts/${id}/history`); }
  createContract(data: {
    creatorId: string;
    title: string;
    content: string;
    /** Paise. */
    totalAmount: number;
    campaignId?: string;
  }) {
    return this.request('/contracts', { method: 'POST', body: data });
  }
  updateContract(id: string, data: any) { return this.request(`/contracts/${id}`, { method: 'PUT', body: data }); }
  sendContract(id: string) { return this.request(`/contracts/${id}/send`, { method: 'POST' }); }
  /**
   * Records that you accept the contract as written.
   *
   * Deliberately not called `sign`: the server records who accepted, when and
   * from where, and does not claim to be a legally binding e-signature.
   */
  acceptContract(id: string) { return this.request(`/contracts/${id}/accept`, { method: 'POST' }); }
  setContractStatus(id: string, status: string) {
    return this.request(`/contracts/${id}/status`, { method: 'POST', body: { status } });
  }

  // ── Disputes ──

  getDisputes(status?: string) {
    return this.request(`/disputes${status ? `?status=${status}` : ''}`);
  }
  getDispute(id: string) { return this.request(`/disputes/${id}`); }
  getDisputeHistory(id: string) { return this.request(`/disputes/${id}/history`); }
  /** Filing holds the escrow shut until the dispute is resolved. */
  fileDispute(escrowId: string, reason: string, evidence?: unknown) {
    return this.request('/disputes', { method: 'POST', body: { escrowId, reason, evidence } });
  }
  setDisputeStatus(id: string, status: string) {
    return this.request(`/disputes/${id}/status`, { method: 'POST', body: { status } });
  }
  /** Staff only. Amounts are paise and must add up to what is still held. */
  resolveDispute(id: string, award: { amountBrand: number; amountCreator: number; resolution: string }) {
    return this.request(`/disputes/${id}/resolve`, { method: 'POST', body: award });
  }

  // ── Notes on a draft ──

  /**
   * A note against a moment in a draft.
   *
   * `at` is what the reviewer typed — "0:14", "1:02:03", or blank. Blank means
   * the note is about the whole piece, which is not the same as second zero.
   * The server refuses "1:75" rather than reading it as 2:15.
   */
  addDeliverableComment(deliverableId: string, body: string, at?: string) {
    return this.request(`/deliverables/${deliverableId}/comments`, {
      method: 'POST',
      body: { body, ...(at ? { at } : {}) },
    });
  }

  /** Ordered for whoever has to act: unresolved first, then forward through the piece. */
  getDeliverableComments(deliverableId: string) {
    return this.request(`/deliverables/${deliverableId}/comments`);
  }

  /** Either party may. A resolved note is kept, never deleted. */
  resolveDeliverableComment(commentId: string, resolved: boolean) {
    return this.request(`/deliverable-comments/${commentId}/resolve`, {
      method: 'POST',
      body: { resolved },
    });
  }

  // ── Content rights ──

  /**
   * Everything produced on a campaign, with its publications, licences and
   * outcomes already included — one request, because a licence means nothing
   * without the publication that started its clock.
   */
  getCampaignContent(campaignId: string) {
    return this.request(`/campaigns/${campaignId}/content`);
  }

  /**
   * Where a piece of content went live.
   *
   * Reported, not verified — and it starts every licence clock on that
   * content, because a thirty-day term is thirty days of the post being up,
   * not thirty days from signing.
   */
  addPublication(contentId: string, platform: string, url: string, publishedAt?: string) {
    return this.request(`/content/${contentId}/publications`, {
      method: 'POST',
      body: { platform, url, ...(publishedAt ? { publishedAt } : {}) },
    });
  }

  /**
   * What the brand may do with this content, and until when.
   *
   * Only the brand may grant this — they are the party acquiring the rights,
   * and a creator writing their own terms after the fact would be rewriting
   * the deal. `durationDays` omitted means no end date.
   */
  grantLicence(
    contentId: string,
    licence: {
      scope: 'ORGANIC' | 'BOOST' | 'WHITELIST' | 'BUYOUT';
      territory?: string;
      durationDays?: number;
      exclusivityDays?: number;
      exclusivityScope?: string;
      renewable?: boolean;
    },
  ) {
    return this.request(`/content/${contentId}/licences`, { method: 'POST', body: licence });
  }

  /** A new licence pointing at the old one. The previous term is left exactly as it was. */
  renewLicence(licenceId: string, durationDays: number) {
    return this.request(`/licences/${licenceId}/renew`, { method: 'POST', body: { durationDays } });
  }

  /** A performance snapshot. Snapshots are never overwritten — a correction is another snapshot. */
  recordOutcome(
    contentId: string,
    publicationId: string,
    metrics: { views?: number; likes?: number; comments?: number; shares?: number; saves?: number; clicks?: number },
    window?: 'DAY_7' | 'DAY_30' | 'MANUAL',
  ) {
    return this.request(`/content/${contentId}/outcomes`, {
      method: 'POST',
      body: { publicationId, metrics, ...(window ? { window } : {}) },
    });
  }

  setContentFeatured(contentId: string, featured: boolean) {
    return this.request(`/content/${contentId}/featured`, { method: 'PUT', body: { featured } });
  }

  // ── Affiliate ──

  /**
   * Basis points on the wire, matching the server.
   *
   * A client that sends 10 meaning 10% against a field that holds 0.1% is a
   * mistake nobody notices until a payout run, so nothing here takes a
   * percentage.
   */
  setAffiliateTerms(
    campaignId: string,
    terms: { commissionBps: number; attributionWindowDays?: number; holdDays?: number; minPayoutMinor?: string },
  ) {
    return this.request(`/affiliate/campaigns/${campaignId}/terms`, { method: 'POST', body: terms });
  }
  getAffiliateTerms(campaignId: string) {
    return this.request(`/affiliate/campaigns/${campaignId}/terms`);
  }
  setAffiliateOverride(campaignId: string, creatorId: string, commissionBps: number, reason: string) {
    return this.request(`/affiliate/campaigns/${campaignId}/overrides`, {
      method: 'POST', body: { creatorId, commissionBps, reason },
    });
  }
  issuePromoCode(
    campaignId: string,
    creatorId: string,
    options: { preferred?: string; discountBps?: number; maxRedemptions?: number; expiresAt?: string } = {},
  ) {
    return this.request(`/affiliate/campaigns/${campaignId}/codes`, {
      method: 'POST', body: { creatorId, ...options },
    });
  }
  setPromoCodeStatus(codeId: string, status: 'ACTIVE' | 'PAUSED' | 'EXPIRED' | 'REVOKED') {
    return this.request(`/affiliate/codes/${codeId}/status`, { method: 'POST', body: { status } });
  }
  /** Safe to repeat: the same externalId returns what exists rather than paying twice. */
  redeemPromoCode(code: string, externalId: string, revenueMinor: string, occurredAt?: string) {
    return this.request(`/affiliate/codes/${code}/redeem`, {
      method: 'POST', body: { externalId, revenueMinor, ...(occurredAt ? { occurredAt } : {}) },
    });
  }
  clawBackSale(code: string, externalId: string, reason: string) {
    return this.request(`/affiliate/codes/${code}/clawback`, {
      method: 'POST', body: { externalId, reason },
    });
  }
  /**
   * Brand: confirmed commissions owed, by creator and campaign.
   *
   * Grouped per campaign as well as per creator, because an escrow is funded
   * against one campaign — a total spanning two is not a figure anybody can
   * pay in one go.
   */
  affiliatePayoutsDue(): Promise<CommissionsOwed[]> {
    return this.request('/affiliate/payouts/due');
  }

  /**
   * Brand: mark commissions paid by an escrow that has already released.
   *
   * Moves no money. The escrow is funded and released the ordinary way; this
   * records which commissions that release paid off — the step
   * `CommissionStatus.RELEASED` was documented for and nothing performed.
   */
  settleAffiliatePayout(escrowId: string, creatorId: string): Promise<{
    settled: number;
    settledMinor: string;
    remainingMinor: string;
    note: string | null;
  }> {
    return this.request('/affiliate/payouts/settle', { method: 'POST', body: { escrowId, creatorId } });
  }

  getMyAffiliateEarnings() { return this.request('/affiliate/me/earnings'); }
  getMyPromoCodes() { return this.request('/affiliate/me/codes'); }
  /**
   * Each commission still to arrive, with the date it clears.
   *
   * `getMyAffiliateEarnings` answers how much. This answers when, which is
   * the question a creator planning their month is actually asking.
   */
  getMyUpcomingCommissions() { return this.request('/affiliate/me/upcoming'); }

  // ── Product seeding ──

  getShippingAddresses() { return this.request('/seeding/addresses'); }
  addShippingAddress(address: {
    name: string; line1: string; line2?: string; city: string;
    state: string; postalCode: string; phone: string; country?: string;
  }) {
    return this.request('/seeding/addresses', { method: 'POST', body: address });
  }
  setDefaultShippingAddress(id: string) {
    return this.request(`/seeding/addresses/${id}/default`, { method: 'POST' });
  }
  /** Soft-deleted: past shipments keep their own copy of where they went. */
  removeShippingAddress(id: string) {
    return this.request(`/seeding/addresses/${id}`, { method: 'DELETE' });
  }

  requestShipment(
    campaignId: string,
    creatorId: string,
    product: { name: string; description?: string; declaredValueMinor?: string; quantity?: number },
  ) {
    return this.request(`/seeding/campaigns/${campaignId}/shipments`, {
      method: 'POST', body: { creatorId, ...product },
    });
  }
  provideShippingAddress(shipmentId: string, addressId: string) {
    return this.request(`/seeding/shipments/${shipmentId}/address`, {
      method: 'POST', body: { addressId },
    });
  }
  markShipped(shipmentId: string, carrier: string, trackingNumber: string, trackingUrl?: string) {
    return this.request(`/seeding/shipments/${shipmentId}/shipped`, {
      method: 'POST', body: { carrier, trackingNumber, trackingUrl },
    });
  }
  confirmShipmentReceived(shipmentId: string, notes?: string) {
    return this.request(`/seeding/shipments/${shipmentId}/confirm`, { method: 'POST', body: { notes } });
  }
  /**
   * Report that a product never arrived. Either party.
   *
   * Moves no money — `declaredValueMinor` is real and who bears it is a
   * dispute, which the response points at rather than settling.
   */
  reportShipmentLost(shipmentId: string, reason: string): Promise<{ status: string; notice: string }> {
    return this.request(`/seeding/shipments/${shipmentId}/lost`, { method: 'POST', body: { reason } });
  }

  /** Mark a product as back with you. The brand only. */
  markShipmentReturned(shipmentId: string, notes?: string): Promise<{ status: string; notice: string }> {
    return this.request(`/seeding/shipments/${shipmentId}/returned`, { method: 'POST', body: { notes } });
  }

  getShipment(id: string) { return this.request(`/seeding/shipments/${id}`); }
  getShipments(as: 'creator' | 'brand' = 'creator') {
    return this.request(`/seeding/shipments?as=${as}`);
  }

  // ── Operations (staff only) ──

  /**
   * The `/ops` surface. Thirteen endpoints that existed with nothing in front
   * of them — the app could not call one of them.
   *
   * Everything here is a read or a retry of something already built to be
   * safely re-run. There is no manual ledger entry and no balance write,
   * because the server deliberately offers none: corrections go through the
   * same services everyone else uses. A client method that implied otherwise
   * would be a promise the server will not keep.
   */

  /** What is stuck, in the only terms that matter. */
  opsOverview() { return this.request('/ops/overview'); }

  /** Platform position by account type, and whether the ledger balances. */
  opsLedger() { return this.request('/ops/ledger'); }

  /**
   * Platform fees, derived from ledger postings.
   *
   * The payload carries `providerFees` and `netPlatformRevenue` as sentences
   * rather than numbers when settlement fees have not been recorded. Show what
   * it says; do not subtract anything yourself.
   */
  opsRevenue(range?: { from?: string; to?: string; currency?: string }) {
    const q = new URLSearchParams(
      Object.entries(range ?? {}).filter(([, v]) => v) as [string, string][],
    ).toString();
    return this.request(`/ops/revenue${q ? `?${q}` : ''}`);
  }

  /** Money invariants beyond double-entry balance. Moves nothing. */
  opsIntegrity() { return this.request('/ops/integrity'); }

  /** Whether the secrets in the database still decrypt. Not a balance check. */
  opsRestoreCheck() { return this.request('/ops/restore-check'); }

  opsStuckRefunds(take?: number) {
    return this.request(`/ops/refunds/stuck${take ? `?take=${take}` : ''}`);
  }
  opsStuckPayouts(take?: number) {
    return this.request(`/ops/payouts/stuck${take ? `?take=${take}` : ''}`);
  }
  opsFailedWebhooks() { return this.request('/ops/webhooks/failed'); }
  /**
   * Jobs that gave up. Each one is work that was supposed to happen and did not.
   *
   * `opsRetryTask` existed with nothing to retry from: the overview counted
   * dead tasks and linked to a queue that did not list them.
   */
  opsDeadTasks(take?: number) {
    return this.request(`/ops/tasks/dead${take ? `?take=${take}` : ''}`);
  }
  opsAgeingEscrows(take?: number) {
    return this.request(`/ops/escrows/ageing${take ? `?take=${take}` : ''}`);
  }

  /**
   * Every action below takes a reason, because the server requires one.
   *
   * The question asked six months later is never "what happened" — the audit
   * row answers that — it is "why did someone do this", and nobody remembers.
   */
  opsRetryRefund(id: string, reason: string) {
    return this.request(`/ops/refunds/${id}/retry`, { method: 'POST', body: { reason } });
  }
  opsRetryTask(id: string, reason: string) {
    return this.request(`/ops/tasks/${id}/retry`, { method: 'POST', body: { reason } });
  }
  opsReplayWebhook(id: string, reason: string) {
    return this.request(`/ops/webhooks/${id}/replay`, { method: 'POST', body: { reason } });
  }

  /**
   * Accounts, for staff.
   *
   * Suspension is enforced in `jwt.strategy.ts` on every request, not recorded
   * as a label — so the call below stops the account now rather than when its
   * token expires.
   */
  opsSearchUsers(params?: { q?: string; role?: string; take?: number }) {
    const q = new URLSearchParams(
      Object.entries(params ?? {}).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]),
    ).toString();
    return this.request(`/ops/users${q ? `?${q}` : ''}`);
  }
  opsSuspendUser(id: string, reason: string) {
    return this.request(`/ops/users/${id}/suspend`, { method: 'POST', body: { reason } });
  }
  opsUnsuspendUser(id: string, reason: string) {
    return this.request(`/ops/users/${id}/unsuspend`, { method: 'POST', body: { reason } });
  }
  opsSetVerified(id: string, verified: boolean, reason: string) {
    return this.request(`/ops/users/${id}/verified`, { method: 'POST', body: { verified, reason } });
  }

  /**
   * An announcement to everyone who can sign in. Written once; there is no
   * way to take it back, which is why the server reserves it for SUPER_ADMIN.
   */
  opsAnnounce(body: { title: string; body: string; role?: string }) {
    return this.request('/ops/announcements', { method: 'POST', body });
  }

  // ── Safety ──────────────────────────────────────────────────────────

  /**
   * Report an account to staff.
   *
   * Neither side needs a prior relationship: the person who most needs to
   * report somebody is often the one who has not agreed to work with them.
   */
  reportUser(userId: string, body: {
    reason: ReportReason;
    detail: string;
    conversationId?: string;
    campaignId?: string;
  }): Promise<{ id: string; status: string; acknowledgement: string }> {
    return this.request(`/safety/report/${userId}`, { method: 'POST', body });
  }

  myReports(): Promise<MyReport[]> { return this.request('/safety/reports/mine'); }

  /** Refused while an escrow between you still holds money. */
  blockUser(userId: string, reason?: string) {
    return this.request(`/safety/block/${userId}`, { method: 'POST', body: { reason } });
  }

  unblockUser(userId: string) {
    return this.request(`/safety/block/${userId}`, { method: 'DELETE' });
  }

  myBlocks(): Promise<BlockedAccount[]> { return this.request('/safety/blocks'); }

  /** Staff: the report queue, most urgent first. */
  opsReports(status?: string, take?: number): Promise<ReportQueueEntry[]> {
    const q = new URLSearchParams();
    if (status) q.set('status', status);
    if (take) q.set('take', String(take));
    return this.request(`/ops/reports${q.toString() ? `?${q}` : ''}`);
  }


  // ── Partnership ads ─────────────────────────────────────────────────

  /** Brand: ask a creator on this campaign for permission to advertise as them. */
  requestAdPermission(campaignId: string, body: {
    creatorId: string;
    platform: AdPermissionPlatform;
    contentId?: string;
    message?: string;
    durationDays?: number;
  }): Promise<AdPermissionWithCode> {
    return this.request(`/partnerships/campaigns/${campaignId}/permissions`, { method: 'POST', body });
  }

  /** Brand: everything asked for or held. Never carries a code. */
  adPermissions(campaignId?: string): Promise<AdPermission[]> {
    return this.request(`/partnerships/permissions${campaignId ? `?campaignId=${campaignId}` : ''}`);
  }

  /** Brand: one permission, with its code while the grant is live. */
  adPermission(id: string): Promise<AdPermissionWithCode> {
    return this.request(`/partnerships/permissions/${id}`);
  }

  /** Creator: brands asking to advertise as you. */
  adPermissionRequests(): Promise<AdPermission[]> {
    return this.request('/partnerships/requests');
  }

  /** Creator: grant it with the code your own account issued. Not checked here. */
  grantAdPermission(id: string, authorizationCode: string): Promise<{
    id: string; status: AdPermissionStatus; expiresAt: string; notice: string;
  }> {
    return this.request(`/partnerships/requests/${id}/grant`, { method: 'POST', body: { authorizationCode } });
  }

  declineAdPermission(id: string) {
    return this.request(`/partnerships/requests/${id}/decline`, { method: 'POST', body: {} });
  }

  /**
   * Creator: withdraw a permission. Recorded here, not enforceable here — the
   * response says where to cancel the code itself.
   */
  revokeAdPermission(id: string, reason?: string): Promise<{
    id: string; status: AdPermissionStatus; notice: string;
  }> {
    return this.request(`/partnerships/requests/${id}/revoke`, { method: 'POST', body: { reason } });
  }

  /**
   * Whether the marketplace is working — staff only.
   *
   * Fill rate, time to first match, activation. Every figure is nullable and
   * carries a reason: "0% fill rate" over a product nobody has used is a lie,
   * and it is the kind that ends up in a deck.
   */
  opsProductMetrics(): Promise<ProductMetrics> {
    return this.request('/analytics/product-metrics');
  }

  opsDecideReport(id: string, status: 'UPHELD' | 'DISMISSED' | 'REVIEWING', resolution: string) {
    return this.request(`/ops/reports/${id}/decide`, { method: 'POST', body: { status, resolution } });
  }

  /** What can be paused, and what currently is. */
  opsSwitches() { return this.request('/ops/switches'); }
  /**
   * Takes effect within about five seconds across instances. This stops new
   * activity; it does not touch money already held, and it is not an
   * authorisation boundary.
   */
  opsSetSwitch(key: string, paused: boolean) {
    return this.request(`/ops/switches/${key}`, { method: 'POST', body: { paused } });
  }

  // ── Milestones ──

  /**
   * Starting points for a brief.
   *
   * Plain text a human wrote, not generated copy — a brief becomes a contract
   * term, and that is the wrong place for invention.
   */
  getBriefTemplates(): Promise<
    {
      id: string;
      label: string;
      description: string;
      brief: string;
      milestones: { title: string; description: string }[];
      usageRightsHint: string;
      revisionsHint: number;
    }[]
  > {
    return this.request('/campaigns/brief-templates');
  }

  /**
   * A brand approaches a creator with an opening offer.
   *
   * Creates the application and the first offer together; the existing
   * negotiation flow continues from there, so there is no second deal system
   * to keep in step.
   */
  inviteCreator(campaignId: string, body: { creatorId: string; message: string; amount: number }) {
    return this.request(`/campaigns/${campaignId}/invite`, { method: 'POST', body });
  }

  /** The caller's own applications and invitations, newest activity first. */
  myApplications(cursor?: string) {
    return this.request(`/campaigns/applications/mine${cursor ? `?cursor=${cursor}` : ''}`);
  }

  /**
   * Everything this creator has been asked to make, soonest first.
   *
   * Each row carries the escrow behind it, because "is the money actually
   * held" is the question a creator asks before starting and it used to live
   * on a different screen entirely.
   */
  myWork(): Promise<any[]> {
    return this.request('/milestones/mine');
  }

  /** Milestones on a campaign the caller is party to. */
  getCampaignMilestones(campaignId: string): Promise<Milestone[]> {
    return this.request(`/campaigns/${campaignId}/milestones`);
  }

  addMilestone(campaignId: string, data: { title: string; amount: number; dueDate?: string }) {
    return this.request(`/campaigns/${campaignId}/milestones`, { method: 'POST', body: data });
  }

  // ── Invoices ──

  getInvoices(status?: string) {
    return this.request(`/invoices${status ? `?status=${status}` : ''}`);
  }
  getInvoice(id: string) { return this.request(`/invoices/${id}`); }
  createInvoice(data: {
    toUserId: string;
    campaignId?: string;
    lineItems: { description: string; qty: number; rate: number }[];
    taxRate?: number;
    discount?: number;
    dueDate?: string;
    notes?: string;
  }) {
    return this.request('/invoices', { method: 'POST', body: data });
  }
  updateInvoiceStatus(id: string, status: string) {
    return this.request(`/invoices/${id}/status`, { method: 'PUT', body: { status } });
  }

  // ── Account (GDPR) ──
  //
  // Both endpoints have worked since they were written and neither had a
  // client method, so the screens offering them could only say notReady.

  /**
   * Everything held about the caller, as JSON.
   *
   * POST, and step-up proofed: this is the whole of someone's personal data in
   * one response, so it is not something an access token alone should reach.
   */
  exportAccount(stepUpToken: string) {
    return this.request('/account/export', { method: 'POST', body: { stepUpToken } });
  }

  /**
   * Deletes the account.
   *
   * Irreversible, and the server refuses while money is still held — which is
   * the right answer, not an obstacle: leaving with an unreleased escrow would
   * strand a creator's payment.
   */
  deleteAccount(stepUpToken: string) {
    return this.request('/account', { method: 'DELETE', body: { stepUpToken } });
  }

  /**
   * The privacy switches, each of which the server actually enforces.
   *
   * There were six on the screen and two of them controlled nothing, so they
   * are gone rather than stored: search-engine indexing has no public web
   * profile page to index, and "anonymous data sharing" named no pipeline it
   * could gate.
   */
  getPrivacy(): Promise<PrivacySettings> {
    return this.request('/account/privacy');
  }

  updatePrivacy(patch: Partial<PrivacySettings>): Promise<PrivacySettings> {
    return this.request('/account/privacy', { method: 'PATCH', body: patch });
  }

  getConsents() {
    return this.request('/account/consents');
  }

  // ── Notifications ──

  getNotifications(type?: string, page?: number) {
    const params = new URLSearchParams();
    if (type) params.set('type', type);
    if (page) params.set('page', String(page));
    const qs = params.toString();
    return this.request(`/notifications${qs ? `?${qs}` : ''}`);
  }
  getUnreadCount() { return this.request('/notifications/unread-count'); }
  markNotificationRead(id: string) { return this.request(`/notifications/${id}/read`, { method: 'PUT' }); }
  markAllNotificationsRead() { return this.request('/notifications/read-all', { method: 'PUT' }); }

  /**
   * Which categories may send a push.
   *
   * Push only — the in-app record is always written. Payment and escrow are
   * absent from the response because they cannot be turned off, so the screen
   * has nothing to draw a switch from.
   */
  getPushPreferences(): Promise<PushPreferences> {
    return this.request('/notifications/preferences');
  }

  /** Send only the keys being changed. */
  updatePushPreferences(patch: Partial<PushPreferences>): Promise<PushPreferences> {
    return this.request('/notifications/preferences', { method: 'PUT', body: patch });
  }

  // ── Discover ──

  /** Creator search. Every filter is applied by the server, not after. */
  searchCreators(params?: {
    q?: string;
    niche?: string;
    category?: string;
    /** Paise. */
    maxRate?: number;
    minFollowers?: number;
    verified?: boolean;
    /** `ContentPlatform` values. Repeatable. */
    platforms?: string[];
    page?: number;
  }) {
    // `URLSearchParams` turns an array into "a,b", which is what the server's
    // pipe parses back — building it by hand would send "platforms=a&b".
    const qs = new URLSearchParams(
      Object.entries(params ?? {})
        .filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0))
        .map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v)]),
    ).toString();
    return this.request(`/discover/creators${qs ? `?${qs}` : ''}`);
  }
  aiMatch(brief: string, niche?: string) {
    return this.request('/discover/ai-match', { method: 'POST', body: { brief, niche } });
  }

  // ── Analytics ──

  getDashboard() { return this.request('/analytics/dashboard'); }
  getCreatorDashboard() { return this.request('/analytics/creator-dashboard'); }
  getMonthlyRevenue(months?: number) { return this.request(`/analytics/revenue${months ? `?months=${months}` : ''}`); }
  getCampaignAnalytics(id: string) { return this.request(`/analytics/campaigns/${id}`); }
  getAIInsights() { return this.request('/analytics/insights'); }
  refreshAIInsights() { return this.request('/analytics/insights/refresh', { method: 'POST' }); }
  getCompetitors() { return this.request('/analytics/competitors'); }

  // ── Uploads ──

  /**
   * Uploads a file and returns it with a signed URL.
   *
   * `type` is only a hint for the multipart part — the server reads the real
   * type from the file's own bytes, so a wrong guess here is harmless.
   */
  async uploadFile(uri: string, type: string = 'image/jpeg'): Promise<UploadedFile> {
    const formData = new FormData();
    formData.append('file', { uri, type, name: uri.split('/').pop() || 'upload' } as any);

    const res = await fetch(`${API_BASE}/uploads`, {
      method: 'POST',
      // Content-Type is left unset on purpose: fetch has to add the multipart
      // boundary itself, and setting it by hand produces a body the server
      // cannot parse.
      headers: { Authorization: `Bearer ${this.accessToken}` },
      body: formData,
    });

    if (!res.ok) {
      // The server explains *why* — file too large, type not allowed. Throwing
      // a flat 'Upload failed' would hide the one detail the user can act on.
      const message = await res
        .json()
        .then((b: any) => b?.message ?? 'Upload failed')
        .catch(() => 'Upload failed');
      throw new ApiError(res.status, Array.isArray(message) ? message[0] : message);
    }
    return res.json();
  }

  listFiles(folder?: string): Promise<UploadedFile[]> {
    return this.request(`/uploads${folder ? `?folder=${encodeURIComponent(folder)}` : ''}`);
  }

  /**
   * A fresh link for a file already uploaded.
   *
   * Signed URLs expire, so a stored one eventually stops loading. Call this
   * instead of caching the URL.
   */
  refreshFileUrl(id: string): Promise<UploadedFile> {
    return this.request(`/uploads/${id}/url`);
  }

  deleteFile(id: string) {
    return this.request(`/uploads/${id}`, { method: 'DELETE' });
  }

  // ── Negotiation ──
  //
  // Amounts are paise, like everywhere else. The accepted offer is what the
  // escrow is funded from, so these are commercial commitments rather than
  // chat messages.

  /** The negotiation history, newest first. Both parties only. */
  getOffers(applicationId: string): Promise<Offer[]> {
    return this.request(`/applications/${applicationId}/offers`);
  }

  /** Opens an offer, or counters the live one — the same call either way. */
  proposeOffer(
    applicationId: string,
    terms: {
      amount: number;
      message?: string;
      deliverables?: string;
      deadline?: string;
      revisionLimit?: number;
      usageRights?: string;
      exclusivityDays?: number;
      expiresAt?: string;
    },
  ): Promise<Offer> {
    return this.request(`/applications/${applicationId}/offers`, { method: 'POST', body: terms });
  }

  /** Only the party who did *not* make it may accept. */
  acceptOffer(offerId: string) {
    return this.request(`/offers/${offerId}/accept`, { method: 'POST' });
  }

  rejectOffer(offerId: string) {
    return this.request(`/offers/${offerId}/reject`, { method: 'POST' });
  }

  withdrawOffer(offerId: string) {
    return this.request(`/offers/${offerId}/withdraw`, { method: 'POST' });
  }

  /** Reading this as the brand marks the application VIEWED. */
  getApplication(applicationId: string) {
    return this.request(`/campaigns/applications/${applicationId}`);
  }

  // ── Deliverables ──

  /** Every submission of a milestone, newest first. */
  getDeliverables(milestoneId: string): Promise<DeliverableVersion[]> {
    return this.request(`/milestones/${milestoneId}/deliverables`);
  }

  submitMilestone(milestoneId: string, deliverableUrl?: string) {
    return this.request(`/milestones/${milestoneId}/submit`, {
      method: 'POST',
      body: deliverableUrl ? { deliverableUrl } : {},
    });
  }

  startMilestone(milestoneId: string) {
    return this.request(`/milestones/${milestoneId}/start`, { method: 'POST' });
  }

  approveMilestone(milestoneId: string) {
    return this.request(`/milestones/${milestoneId}/approve`, { method: 'POST' });
  }

  requestRevision(milestoneId: string, notes: string) {
    return this.request(`/milestones/${milestoneId}/request-revision`, {
      method: 'POST',
      body: { notes },
    });
  }

  assignMilestone(milestoneId: string, creatorId: string) {
    return this.request(`/milestones/${milestoneId}/assign`, {
      method: 'POST',
      body: { creatorId },
    });
  }

  // ── Reviews & reputation ──

  /** Whether this campaign can be reviewed by the caller, and why not. */
  reviewEligibility(campaignId: string): Promise<{ canReview: boolean; reason?: string; revieweeId?: string }> {
    return this.request(`/campaigns/${campaignId}/review-eligibility`);
  }

  createReview(
    campaignId: string,
    review: {
      rating: number;
      title?: string;
      comment?: string;
      communication?: number;
      quality?: number;
      timeliness?: number;
      professionalism?: number;
    },
  ) {
    return this.request(`/campaigns/${campaignId}/reviews`, { method: 'POST', body: review });
  }

  getReviewsForUser(userId: string) {
    return this.request(`/users/${userId}/reviews`);
  }

  respondToReview(reviewId: string, response: string) {
    return this.request(`/reviews/${reviewId}/respond`, { method: 'POST', body: { response } });
  }

  /** The score with every input that produced it. */
  getReputation(userId: string): Promise<Reputation> {
    return this.request(`/users/${userId}/reputation`);
  }

  /** What a creator has been like to work with, from settled records. */
  getReliability(userId: string): Promise<Reliability> {
    return this.request(`/analytics/reliability/${userId}`);
  }

  myReputation(): Promise<Reputation> {
    return this.request('/me/reputation');
  }

  // ── Cancellation & resolution ──

  /**
   * Cancellation proposals on one deal, newest first.
   *
   * Party-scoped on the server: `forEscrow` loads the escrow through the same
   * ownership gate every other cancellation route uses, and a non-party is told
   * the deal does not exist rather than that they may not see it.
   *
   * Note what this does **not** return. `Refund` — the record that knows
   * whether a refund is processing, refused or unconfirmed — is read by four
   * services and none of them is party-facing. `escrow.refundedAt` is the only
   * settlement signal a party can see.
   */
  escrowCancellations(escrowId: string): Promise<{ cancellations: Cancellation[]; refunds: RefundView[] }> {
    return this.request(`/escrows/${escrowId}/cancellations`);
  }

  respondToCancellation(id: string, decision: 'accept' | 'reject' | 'withdraw'): Promise<unknown> {
    return this.request(`/cancellations/${id}/${decision}`, { method: 'POST' });
  }

  // ── Trust ──

  /**
   * What a creator can find out about a brand before agreeing to work.
   *
   * Every field is derived from records the platform wrote itself while money
   * moved — nothing self-reported. The response carries its own `basis`, which
   * names the thresholds behind each figure, so the screen can show the working
   * rather than asking anyone to trust a number.
   */
  brandTrust(brandId: string): Promise<BrandTrust> {
    return this.request(`/brands/${brandId}/trust`);
  }

  // ── Verified record ──

  /**
   * The creator's own earnings proofs.
   *
   * These already existed on the server, signed and publicly verifiable, and
   * nothing in the app had ever asked for them — so a creator could not see,
   * issue or share the one document Instilify can produce that nobody else can.
   */
  myEarningsProofs(): Promise<EarningsProof[]> {
    return this.request('/earnings/proofs');
  }

  /**
   * Issues a proof for a closed period.
   *
   * The server counts money released from escrow against approved work, and
   * nothing else — no payouts, no dispute awards, nothing unsettled. Re-issuing
   * the same period returns the existing document rather than a second one.
   */
  issueEarningsProof(periodStart: string, periodEnd: string): Promise<EarningsProof> {
    return this.request('/earnings/proofs', {
      method: 'POST',
      body: JSON.stringify({ periodStart, periodEnd }),
    });
  }

  /** Withdraws a proof. The row is kept, so anyone holding the link gets an answer. */
  revokeEarningsProof(id: string): Promise<EarningsProof> {
    return this.request(`/earnings/proofs/${id}/revoke`, { method: 'POST' });
  }

  /**
   * The absolute URL for something the server renders publicly.
   *
   * `sharePath` comes back from the API already carrying its signature; this
   * only puts the host in front of it, so the app never constructs a proof
   * link itself.
   */
  publicUrl(sharePath: string): string {
    return `${API_BASE}${sharePath}`;
  }

  // ── Saved creators & rebooking ──

  getSavedCreators(tag?: string) {
    return this.request(`/saved-creators${tag ? `?tag=${encodeURIComponent(tag)}` : ''}`);
  }

  saveCreator(creatorId: string, body: { note?: string; tags?: string[] } = {}) {
    return this.request(`/saved-creators/${creatorId}`, { method: 'POST', body });
  }

  unsaveCreator(creatorId: string) {
    return this.request(`/saved-creators/${creatorId}`, { method: 'DELETE' });
  }

  /** Previous terms, for reference. Nothing is reapplied automatically. */
  getRebookContext(creatorId: string) {
    return this.request(`/saved-creators/${creatorId}/rebook`);
  }

  // ── Timeline & money ──

  /** Everything that happened on a deal, in order. */
  getTimeline(campaignId: string): Promise<{ campaignId: string; title: string; scope: string; events: TimelineEvent[] }> {
    return this.request(`/campaigns/${campaignId}/timeline`);
  }

  /** One place where the money is. Shape depends on the caller's role. */
  getFinancialOverview() {
    return this.request('/financial');
  }

  // ── Social accounts (verified audience) ───────────────────────────

  /** The creator's connected social platform accounts. */
  getSocialAccounts() {
    return this.request('/social-accounts');
  }

  /** Get the OAuth URL to connect a platform. */
  connectSocial(platform: string, redirectUri: string) {
    return this.request<{ url: string }>(
      `/social-accounts/connect/${platform}`,
      { method: 'POST', body: { redirectUri } }
    );
  }

  simulateConnectSocial(platform: string) {
    return this.request(`/social-accounts/connect/${platform}/simulate`, { method: 'POST' });
  }

  /** Disconnect a social account (clears tokens, keeps history). */
  disconnectSocial(accountId: string) {
    return this.request(`/social-accounts/${accountId}`, { method: 'DELETE' });
  }

  /** Manually trigger a re-sync of audience metrics. */
  syncSocialAccount(accountId: string) {
    return this.request(`/social-accounts/${accountId}/sync`, { method: 'POST' });
  }

  // ── AI ──

  chatWithAI(messages: { role: string; content: string }[]) {
    return this.request('/ai/chat', { method: 'POST', body: { messages } });
  }

  // ── CRM (Phase 1) ──
  getContacts() { return this.request('/crm/contacts'); }
  getContactDetail(id: string) { return this.request(`/crm/contacts/${id}`); }
  /* The CRM has had full contact and deal writes the whole time; only the
     reads were ever wired, so every edit control said "coming soon". */
  createContact(data: { name: string; email?: string; phone?: string; company?: string; title?: string; stage?: string; notes?: string }) {
    return this.request('/crm/contacts', { method: 'POST', body: data });
  }
  updateContact(id: string, data: Record<string, unknown>) {
    return this.request(`/crm/contacts/${id}`, { method: 'PUT', body: data });
  }
  deleteContact(id: string) {
    return this.request(`/crm/contacts/${id}`, { method: 'DELETE' });
  }
  getDeals() { return this.request('/crm/deals'); }
  createDeal(data: Record<string, unknown>) {
    return this.request('/crm/deals', { method: 'POST', body: data });
  }
  updateDeal(id: string, data: Record<string, unknown>) {
    return this.request(`/crm/deals/${id}`, { method: 'PUT', body: data });
  }
  getTagsAndSegments() { return this.request('/crm/tags'); }
  getFollowUps() { return this.request('/crm/follow-ups'); }
  getTemplates() { return this.request('/crm/templates'); }

  // ── Content (Phase 2) ──
  getContentLibrary() { return this.request('/content/library'); }
  getContentPerformance() { return this.request('/content/performance'); }
  getContentReviews() { return this.request('/content/reviews'); }
  getContentSchedule() { return this.request('/content/schedule'); }
  getDocuments() { return this.request('/content/documents'); }
  uploadDocument(name: string, type: string) { return this.request('/content/documents', { method: 'POST', body: { name, type } }); }
  getFiles() { return this.request('/content/files'); }

  // ── Misc (Phase 8) ──
  getMediaKit() { return this.request('/profile/media-kit'); }
  saveMediaKit(blocks: any[]) { return this.request('/profile/media-kit', { method: 'PUT', body: { blocks } }); }
  getRateCard() { return this.request('/profile/rate-card'); }
  getPortfolio() { return this.request('/profile/portfolio'); }
  getAuditLogs() { return this.request('/audit-logs'); }
  getSaved() { return this.request('/saved'); }
  getProposals() { return this.request('/proposals'); }
  getReviews(creatorId?: string) {
    // `/content/reviews`, not `/reviews` — the latter is not a route and
    // returned a 404 that read as a missing feature.
    return this.request(creatorId ? `/content/reviews?creatorId=${creatorId}` : '/content/reviews');
  }

  generateAICaptions(data: { topic: string; tone: string; platforms: string[] }) {
    return this.request('/ai/captions', { method: 'POST', body: data });
  }

  // ── Missing Phase 8 & Analytics ──
  getGrowthTrackerData() { return this.request('/analytics/growth'); }
  getPaymentMethods() { return this.request('/wallet/payment-methods'); }
  getRevenueAnalytics(range?: string) { return this.request(`/analytics/revenue${range ? `?range=${range}` : ''}`); }
  getCreatorDetail(id: string) { return this.request(`/users/${id}`); }

  // ── Tracking ──

  createTrackingLink(campaignId: string, creatorId: string, destinationUrl: string, utmCampaign?: string) {
    return this.request('/tracking/links', {
      method: 'POST',
      body: { campaignId, creatorId, destinationUrl, utmCampaign },
    });
  }

  getCampaignAttribution(campaignId: string) {
    return this.request(`/tracking/campaigns/${campaignId}`);
  }

  getMyTrackingLinks() {
    return this.request('/tracking/my-links');
  }

  deactivateTrackingLink(linkId: string) {
    return this.request(`/tracking/links/${linkId}`, { method: 'DELETE' });
  }

  // ── Tax ──
  getTaxInfo() { return this.request('/tax'); }
  updateTaxInfo(data: any) { return this.request('/tax', { method: 'PUT', body: data }); }
  /** Omit the year and the server answers for the financial year in progress. */
  getTaxSummary(year?: number) {
    return this.request(year === undefined ? '/tax/summary' : `/tax/summary?year=${year}`);
  }
  /**
   * What has actually been deducted from this creator — their side of Form 26AS.
   *
   * The server has written a `TdsRecord` for every deduction since the tax
   * spine landed, and nothing in the app asked for one: `serverReach` listed
   * `GET /tax/tds` as a route no screen could reach, which for a creator means
   * money taken from them that they had no way to see or to claim.
   */
  getTdsStatement(financialYear?: string) {
    return this.request(
      financialYear ? `/tax/tds?financialYear=${encodeURIComponent(financialYear)}` : '/tax/tds',
    );
  }

  // ── Gamification ──
  getCreatorScore() { return this.request('/gamification/score'); }
  checkAndAwardBadges() { return this.request('/gamification/badges/check', { method: 'POST' }); }
  getBadgeProgress() { return this.request('/gamification/badges/progress'); }
  getCreatorWrapped(year?: number) { return this.request(year ? `/gamification/wrapped?year=${year}` : `/gamification/wrapped`); }
  getGrowthMetrics() { return this.request('/gamification/growth'); }

  // ── Calendar ──
  getCalendarEvents(start: string, end: string) {
    // `/calendar`, not `/calendar/events`. The latter is not a route, and
    // would have been matched as `/calendar/:id` with an id of "events".
    return this.request(`/calendar?start=${start}&end=${end}`);
  }
  createCalendarEvent(data: any) { return this.request('/calendar', { method: 'POST', body: data }); }
  updateCalendarEvent(id: string, data: any) { return this.request(`/calendar/${id}`, { method: 'PUT', body: data }); }
  deleteCalendarEvent(id: string) { return this.request(`/calendar/${id}`, { method: 'DELETE' }); }
  getUpcomingEvents() { return this.request('/calendar/upcoming'); }

  // ── Teams ──
  getTeamMembers(): Promise<OrgMember[]> { return this.request('/teams'); }
  getTeamMember(id: string) { return this.request(`/teams/${id}`); }
  inviteTeamMember(data: { email: string; role: string }) { return this.request('/teams/invite', { method: 'POST', body: data }); }
  updateTeamRole(memberId: string, role: string) { return this.request(`/teams/${memberId}/role`, { method: 'PUT', body: { role } }); }
  removeTeamMember(memberId: string) { return this.request(`/teams/${memberId}`, { method: 'DELETE' }); }

  // ── Referrals ──
  getMyReferralCode() { return this.request('/referrals/code'); }
  /* The controller lists on `@Get()` — `/referrals/list` was a 404, proven in
     referrals.e2e-spec.ts, as was posting the code as a body field. */
  getMyReferrals(status?: string) { return this.request(status ? `/referrals?status=${encodeURIComponent(status)}` : '/referrals'); }
  getReferralStats() { return this.request('/referrals/stats'); }
  applyReferralCode(code: string) { return this.request(`/referrals/apply/${encodeURIComponent(code)}`, { method: 'POST' }); }

  // ── Agency (Phase 9) ──
  // All four refuse with 400 when the caller belongs to no organisation, which
  // the screens surface as an invitation to create one rather than an error.
  getAgencyDashboard(): Promise<AgencyDashboard> { return this.request('/agency/dashboard'); }
  getAgencyClients(): Promise<AgencyClient[]> { return this.request('/agency/clients'); }
  getAgencyRoster(): Promise<AgencyRosterEntry[]> { return this.request('/agency/roster'); }
  getAgencyBilling(): Promise<AgencyBilling> { return this.request('/agency/billing'); }

  createOrganization(data: { name: string; industry?: string; website?: string }): Promise<Organization> {
    return this.request('/organizations', { method: 'POST', body: data });
  }

  getOrganization(): Promise<Organization> { return this.request('/organizations/current'); }

  updateOrganization(patch: { name?: string; industry?: string; website?: string; size?: string }): Promise<Organization> {
    return this.request('/organizations/current', { method: 'PATCH', body: patch });
  }
}

export const api = new ApiClient();
