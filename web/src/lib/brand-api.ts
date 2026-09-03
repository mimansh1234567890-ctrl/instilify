/**
 * The brand's side of the marketplace, on a desktop.
 *
 * ── Why this exists ────────────────────────────────────────────────────
 *
 * Instilify has 251 mobile screens and, on the web, eight marketing pages with
 * no login among them. The entire brand side of a two-sided marketplace was a
 * phone app. A marketing manager will not write a brief, shortlist twenty
 * creators, read an agreement and release ₹2,00,000 from a phone — and the
 * person holding the budget is the one the product cannot currently serve.
 *
 * The server already exposes everything this needs, so none of this is new
 * backend work. It is the same API the mobile client calls.
 *
 * ── Separate from `adminApi` on purpose ───────────────────────────────
 *
 * Different token key, so a staff session and a brand session cannot overwrite
 * each other in one browser — somebody running operations and testing as a
 * brand would otherwise be silently signed out of one by using the other.
 */

const API_HOST = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/+$/, '');
const API_URL = `${API_HOST}/api`;

const TOKEN_KEY = 'instilify.brand.token';

export class BrandApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const brandToken = {
  get: () => (typeof window === 'undefined' ? null : localStorage.getItem(TOKEN_KEY)),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = brandToken.get();
  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(`${API_URL}${endpoint}`, { ...options, headers });
  } catch {
    /**
     * A dead network is not an expired session.
     *
     * Status 0 rather than 401, because treating them the same is what signs
     * people out whenever they open the page offline — the exact bug the
     * mobile client documents having had.
     */
    throw new BrandApiError('Could not reach Instilify. Check your connection.', 0);
  }

  if (!response.ok) {
    /**
     * An expired session sends you back to the door — unless you are at it.
     *
     * A wrong password is also a 401, and redirecting to the login page from
     * the login page reloads it, which wipes the error the person needs to
     * read. They tap sign in, the screen blinks, and nothing tells them why.
     */
    const atTheDoor =
      typeof window !== 'undefined' && window.location.pathname.startsWith('/brand/login');
    if (response.status === 401 && typeof window !== 'undefined' && !atTheDoor) {
      brandToken.clear();
      // A full navigation on purpose: this runs outside React, so there is no
      // router here — and an expired session should drop every cached page
      // rather than soft-navigating with stale data still mounted.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = '/brand/login';
    }
    const body = await response.json().catch(() => ({}));
    throw new BrandApiError(
      (body as { message?: string | string[] }).message
        ? String(
            Array.isArray((body as { message?: string[] }).message)
              ? (body as { message: string[] }).message[0]
              : (body as { message: string }).message,
          )
        : 'Request failed',
      response.status,
    );
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : {}) as T;
}

// ── Types, as the server actually sends them ──────────────────────────
//
// Money is a string of paise throughout, matching the server. Amounts in an
// agency's range overflow the precision a JavaScript number keeps for integers,
// and the server has no business deciding how a page formats currency.

export type Me = {
  id: string;
  name: string;
  email: string;
  role: 'CREATOR' | 'BRAND' | 'AGENCY' | 'ADMIN' | 'SUPER_ADMIN';
  avatarUrl: string | null;
};

export type BrandCampaign = {
  id: string;
  title: string;
  description: string;
  status: string;
  budgetTotal: string;
  budgetSpent: string;
  currency: string;
  maxCreators: number;
  acceptedCount: number;
  applicationCount: number;
  applicationDeadline: string | null;
  createdAt: string;
};

export type Applicant = {
  id: string;
  status: string;
  pitch: string;
  proposedRate: string | null;
  agreedAmount: string | null;
  appliedAt: string;
  brandNotes: string;
  creator: { id: string; name: string; handle: string | null; avatarUrl: string | null };
};

export type CampaignMilestone = {
  id: string;
  title: string;
  description: string;
  amount: string;
  status: string;
  dueDate: string | null;
  creatorId: string | null;
};

export type CampaignEscrow = {
  id: string;
  creatorId: string;
  amount: string;
  creatorAmount: string;
  releasedAmount: string;
  status: string;
};

export type CampaignDetail = BrandCampaign & {
  brief: string;
  requirements: string;
  dos: string[];
  donts: string[];
  applications: Applicant[];
  milestones: CampaignMilestone[];
  escrows: CampaignEscrow[];
};

export type Releasable = {
  escrowId: string;
  /** Paise still held for the creator. */
  remaining: string;
  /** Why nothing can be released, if that is the case. */
  blocked: string | null;
  usesMilestones: boolean;
  items: { milestoneId: string | null; title: string; payable: string }[];
};

export const brandApi = {
  /**
   * A correct password does not always end in a session.
   *
   * `/auth/login` answers `{ twoFactorRequired: true, pendingToken }` for an
   * account with a second factor, and that is a 200 with no `accessToken`.
   * Reading it as a generic failure would tell somebody their password was
   * wrong when it was right — so it is named, and the dashboard says where to
   * finish. Exchanging the pending token is not built here yet, and pretending
   * otherwise would be worse than saying so.
   */
  async login(email: string, password: string) {
    const data = await request<{ accessToken?: string; twoFactorRequired?: boolean }>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
    );
    if (data.twoFactorRequired) {
      throw new BrandApiError(
        'This account uses two-factor sign-in, which the dashboard cannot complete yet. Sign in through the Instilify app.',
        401,
      );
    }
    if (!data.accessToken) throw new BrandApiError('No session was returned', 500);
    brandToken.set(data.accessToken);
    return data;
  },

  logout() {
    brandToken.clear();
    // Full navigation, so nothing signed-in survives in a client cache.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = '/brand/login';
  },

  me: () => request<Me>('/users/me'),

  /**
   * `/campaigns/mine` is `findAll({ brandId })`, so it is already scoped to the
   * caller. The dashboard never sends a brand id — a client that could choose
   * whose campaigns to list is a client that can be asked to list somebody
   * else's.
   */
  campaigns: () => request<{ campaigns: BrandCampaign[]; total?: number } | BrandCampaign[]>('/campaigns/mine'),

  campaign: (id: string) => request<CampaignDetail>(`/campaigns/${id}`),

  /** Milestones for the whole campaign, which `/campaigns/:id` deliberately does not return. */
  milestones: (id: string) => request<CampaignMilestone[]>(`/campaigns/${id}/milestones`),

  /**
   * `reason` travels with a rejection because a creator turned down silently
   * learns nothing and remembers the platform as the place that ignored them.
   */
  decide: (applicationId: string, status: 'ACCEPTED' | 'REJECTED' | 'SHORTLISTED', reason?: string) =>
    request(`/campaigns/applications/${applicationId}`, {
      method: 'PUT',
      body: JSON.stringify({ status, ...(reason ? { reason } : {}) }),
    }),

  releasable: (escrowId: string) => request<Releasable>(`/wallet/escrow/${escrowId}/releasable`),

  /**
   * The amount is the server's figure, passed back unchanged.
   *
   * Never recomputed here: it is net of the platform fee and the withholdings
   * taken at funding, and doing that arithmetic in a second place is how two
   * parts of a system come to disagree about what somebody is owed.
   */
  release: (escrowId: string, creatorUserId: string, amount: number, milestoneId?: string) =>
    request('/wallet/escrow/release', {
      method: 'POST',
      body: JSON.stringify({ escrowId, creatorUserId, amount, ...(milestoneId && { milestoneId }) }),
    }),

  receiptLink: (escrowId: string) =>
    request<{ url: string; expiresAt: string }>(`/wallet/escrow/${escrowId}/receipt`),
};

/** Paise to rupees, for display only. */
export function rupees(minor: string | number | null | undefined): string {
  if (minor === null || minor === undefined) return '—';
  const n = Number(minor) / 100;
  if (!Number.isFinite(n)) return '—';
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
