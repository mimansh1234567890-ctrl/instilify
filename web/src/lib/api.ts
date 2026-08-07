// ═══════════════════════════════════════════
// Instilify API Client
// ═══════════════════════════════════════════

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api";

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("accessToken");
}

function setTokens(access: string, refresh: string) {
  localStorage.setItem("accessToken", access);
  localStorage.setItem("refreshToken", refresh);
}

function clearTokens() {
  localStorage.removeItem("accessToken");
  localStorage.removeItem("refreshToken");
}

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = localStorage.getItem("refreshToken");
  if (!refreshToken) return null;

  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      clearTokens();
      return null;
    }
    const data = await res.json();
    setTokens(data.accessToken, data.refreshToken);
    return data.accessToken;
  } catch {
    clearTokens();
    return null;
  }
}

async function request<T = unknown>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const { method = "GET", body, headers = {}, signal } = options;
  const token = getToken();

  const config: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    signal,
  };

  if (body) {
    config.body = JSON.stringify(body);
  }

  let res = await fetch(`${API_URL}${endpoint}`, config);

  // Auto-refresh on 401
  if (res.status === 401 && token) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      config.headers = {
        ...config.headers,
        Authorization: `Bearer ${newToken}`,
      } as Record<string, string>;
      res = await fetch(`${API_URL}${endpoint}`, config);
    }
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.message || res.statusText, res.status, data);
  }

  // Handle 204 No Content
  if (res.status === 204) return {} as T;

  return res.json();
}

// ── Auth ──
export const auth = {
  register: (data: { name: string; email: string; password: string; role: string }) =>
    request<{ accessToken: string; refreshToken: string; expiresIn: number }>("/auth/register", { method: "POST", body: data }),
  login: (data: { email: string; password: string }) =>
    request<{ accessToken: string; refreshToken: string; expiresIn: number }>("/auth/login", { method: "POST", body: data }),
  google: (data: { idToken: string }) =>
    request<{ accessToken: string; refreshToken: string }>("/auth/google", { method: "POST", body: data }),
  logout: () => request("/auth/logout", { method: "POST" }),
  forgotPassword: (email: string) =>
    request("/auth/forgot-password", { method: "POST", body: { email } }),
  verifyOtp: (data: { email: string; otp: string }) =>
    request("/auth/verify-otp", { method: "POST", body: data }),
  resetPassword: (data: { email: string; otp: string; newPassword: string }) =>
    request("/auth/reset-password", { method: "POST", body: data }),
  refresh: (refreshToken: string) =>
    request<{ accessToken: string; refreshToken: string }>("/auth/refresh", { method: "POST", body: { refreshToken } }),
};

// ── Users ──
export const users = {
  me: () => request<any>("/users/me"),
  update: (data: any) => request("/users/me", { method: "PUT", body: data }),
  updateCreatorProfile: (data: any) =>
    request("/users/me/creator-profile", { method: "PUT", body: data }),
  getById: (id: string) => request<any>(`/users/${id}`),
};

// ── Campaigns ──
export const campaigns = {
  list: (params?: Record<string, string>) => {
    const query = params ? "?" + new URLSearchParams(params).toString() : "";
    return request<any[]>(`/campaigns${query}`);
  },
  mine: () => request<any[]>("/campaigns/mine"),
  get: (id: string) => request<any>(`/campaigns/${id}`),
  create: (data: any) => request<any>("/campaigns", { method: "POST", body: data }),
  update: (id: string, data: any) => request(`/campaigns/${id}`, { method: "PUT", body: data }),
  apply: (id: string, data: any) => request(`/campaigns/${id}/apply`, { method: "POST", body: data }),
  updateApplication: (appId: string, data: any) =>
    request(`/campaigns/applications/${appId}`, { method: "PUT", body: data }),
};

// ── Chat ──
export const chat = {
  conversations: () => request<any[]>("/chat/conversations"),
  createConversation: (data: any) => request<any>("/chat/conversations", { method: "POST", body: data }),
  messages: (conversationId: string, cursor?: string) => {
    const query = cursor ? `?cursor=${cursor}` : "";
    return request<any>(`/chat/conversations/${conversationId}/messages${query}`);
  },
};

// ── Wallet ──
export const wallet = {
  balance: () => request<any>("/wallet/balance"),
  transactions: () => request<any[]>("/wallet/transactions"),
  fundEscrow: (data: any) => request("/wallet/escrow/fund", { method: "POST", body: data }),
  releaseEscrow: (data: any) => request("/wallet/escrow/release", { method: "POST", body: data }),
  payout: (data: any) => request("/wallet/payout", { method: "POST", body: data }),
};

// ── Notifications ──
export const notifications = {
  list: () => request<any[]>("/notifications"),
  unreadCount: () => request<{ count: number }>("/notifications/unread-count"),
  markRead: (id: string) => request(`/notifications/${id}/read`, { method: "PUT" }),
  markAllRead: () => request("/notifications/read-all", { method: "PUT" }),
};

// ── Discover ──
export const discover = {
  creators: (params?: Record<string, string>) => {
    const query = params ? "?" + new URLSearchParams(params).toString() : "";
    return request<any[]>(`/discover/creators${query}`);
  },
  aiMatch: (data: { brief: string }) =>
    request<any[]>("/discover/ai-match", { method: "POST", body: data }),
};

// ── Analytics ──
export const analytics = {
  dashboard: () => request<any>("/analytics/dashboard"),
  revenue: () => request<any>("/analytics/revenue"),
  campaign: (id: string) => request<any>(`/analytics/campaigns/${id}`),
};

export const api = {
  auth,
  users,
  campaigns,
  chat,
  wallet,
  notifications,
  discover,
  analytics,
  setTokens,
  clearTokens,
  getToken,
};

export { ApiError };
export default api;
