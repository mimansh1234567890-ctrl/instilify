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
const WS_BASE = HOST;

const TOKEN_KEY = 'instilify.accessToken';
const REFRESH_KEY = 'instilify.refreshToken';

/**
 * Carries the HTTP status so callers can tell an expired session (401) from a
 * dead network (status 0). Treating those the same is what silently signed
 * users out whenever the app opened offline.
 */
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

  async login(email: string, password: string) {
    const data = await this.request('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    await this.setTokens(data.accessToken, data.refreshToken);
    return data;
  }

  async googleAuth(idToken: string) {
    const data = await this.request('/auth/google', {
      method: 'POST',
      body: { idToken },
    });
    await this.setTokens(data.accessToken, data.refreshToken);
    return data;
  }

  // ── Password reset ──

  forgotPassword(email: string) {
    return this.request('/auth/forgot-password', { method: 'POST', body: { email } });
  }
  /** OTP is exactly 6 characters server-side. */
  verifyOtp(email: string, otp: string) {
    return this.request<{ valid: boolean }>('/auth/verify-otp', { method: 'POST', body: { email, otp } });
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
  updateCreatorProfile(data: any) { return this.request('/users/me/creator-profile', { method: 'PUT', body: data }); }
  updatePushToken(pushToken: string) { return this.request('/users/me/push-token', { method: 'PUT', body: { pushToken } }); }

  // ── Campaigns ──

  getCampaigns(params?: { status?: string; niche?: string; page?: number }) {
    const qs = new URLSearchParams(params as any).toString();
    return this.request(`/campaigns${qs ? `?${qs}` : ''}`);
  }
  getMyCampaigns(page?: number) { return this.request(`/campaigns/mine${page ? `?page=${page}` : ''}`); }
  getCampaign(id: string) { return this.request(`/campaigns/${id}`); }
  createCampaign(data: any) { return this.request('/campaigns', { method: 'POST', body: data }); }
  updateCampaign(id: string, data: any) { return this.request(`/campaigns/${id}`, { method: 'PUT', body: data }); }
  applyCampaign(id: string, pitch: string, rate?: number) {
    return this.request(`/campaigns/${id}/apply`, { method: 'POST', body: { pitch, proposedRate: rate } });
  }
  updateApplication(appId: string, status: string) {
    return this.request(`/campaigns/applications/${appId}`, { method: 'PUT', body: { status } });
  }

  // ── Chat ──

  getConversations() { return this.request('/chat/conversations'); }
  createConversation(userId: string) { return this.request('/chat/conversations', { method: 'POST', body: { userId } }); }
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
  releaseEscrow(escrowId: string, creatorUserId: string, amount: number) {
    return this.request('/wallet/escrow/release', {
      method: 'POST',
      body: { escrowId, creatorUserId, amount },
    });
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
  }) {
    return this.request('/wallet/payout/account', { method: 'POST', body: details });
  }

  requestPayout(amount: number) {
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

  // ── Milestones ──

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

  // ── Discover ──

  searchCreators(params?: { q?: string; niche?: string; category?: string; verified?: boolean; page?: number }) {
    const qs = new URLSearchParams(params as any).toString();
    return this.request(`/discover/creators${qs ? `?${qs}` : ''}`);
  }
  aiMatch(brief: string, niche?: string) {
    return this.request('/discover/ai-match', { method: 'POST', body: { brief, niche } });
  }

  // ── Analytics ──

  getDashboard() { return this.request('/analytics/dashboard'); }
  getMonthlyRevenue(months?: number) { return this.request(`/analytics/revenue${months ? `?months=${months}` : ''}`); }
  getCampaignAnalytics(id: string) { return this.request(`/analytics/campaigns/${id}`); }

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
}

export const api = new ApiClient();
